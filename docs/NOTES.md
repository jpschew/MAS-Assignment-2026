# Design Notes

## 1. Chunking Choice

### What it does

The `chunk_text()` function in `backend/app/services/rag.py` splits document text into chunks
using a **paragraph-based** strategy:

1. **Split on paragraph boundaries** — uses `\n{2,}` (double newlines) to detect paragraph breaks
2. **Greedily merge** consecutive paragraphs until the combined length exceeds `max_chars=900`
3. **Overlap** — when starting a new chunk, prepend the last `overlap=120` characters from the
   previous chunk to maintain context continuity across chunk boundaries

### Why this approach

- **Paragraph boundaries preserve semantic coherence.** Splitting mid-sentence or mid-paragraph
  can break the meaning of a passage. By respecting paragraph breaks, each chunk is more likely
  to contain a complete thought, which improves retrieval relevance.

- **~900 characters is a practical sweet spot.** Too small (e.g. 200 chars) creates noisy chunks
  that lack enough context for meaningful matching. Too large (e.g. 3000 chars) dilutes the
  relevance signal — a long chunk may match a query due to one sentence while the rest is
  unrelated. 900 chars (~150-200 words) balances retrieval precision with sufficient context.

- **120-character overlap prevents information loss at boundaries.** When a concept spans two
  paragraphs, the overlap ensures the connecting context appears in both chunks. This is
  especially important for questions whose answer sits right at a chunk boundary.

### References

- [Chunking Strategies for LLM Applications (Pinecone)](https://www.pinecone.io/learn/chunking-strategies/)
  — Covers fixed-size, paragraph-based, and semantic chunking with tradeoffs
- [LangChain Text Splitters documentation](https://python.langchain.com/docs/how_to/#text-splitters)
  — Examples of RecursiveCharacterTextSplitter which uses a similar paragraph-first approach
- [Building RAG-based LLM Applications (Chip Huyen)](https://huyenchip.com/2024/04/15/rag.html)
  — Section on chunking discusses how chunk size affects retrieval quality

---

## 2. How Hybrid Merge Works

### What it does

The `search()` function in `backend/app/services/retrieval.py` supports three modes: `keyword`,
`semantic`, and `hybrid`. In hybrid mode, it uses **Reciprocal Rank Fusion (RRF)** to merge
results from both retrieval systems.

### What is RRF?

RRF (Reciprocal Rank Fusion) is a technique for combining ranked results from multiple search
systems into a single merged list. The core problem it solves: different search systems return
scores on completely different scales. For example, Elasticsearch BM25 might score results as
12.5, 8.3, 5.1 while Redis cosine similarity scores them as 0.92, 0.87, 0.71. You can't
compare these numbers directly — they mean different things.

RRF sidesteps this by **ignoring raw scores entirely** and only looking at rank position (1st
place, 2nd place, etc.). It then assigns a new score based purely on where each result was
ranked, making results from any system directly comparable.

**Simple example:** Imagine a chunk is ranked #0 (best) in keyword search and #2 in semantic
search. With k=60:
- Keyword RRF score: `1/(60 + 0 + 1) = 1/61 = 0.01639`
- Semantic RRF score: `1/(60 + 2 + 1) = 1/63 = 0.01587`
- **Combined score: 0.01639 + 0.01587 = 0.03226**

A chunk that only appears in one list would score around 0.016, while this chunk scores 0.032
because both systems agreed it was relevant — it naturally gets boosted to the top.

### Step-by-step (how our implementation works)

1. **Fetch from both sources** — retrieves `max(top_k * 3, 30)` results from Elasticsearch
   (BM25 keyword search) and Redis (vector cosine similarity search). Over-fetching ensures
   enough candidates for fusion.

2. **Score by rank position** — each result is scored using the RRF formula:
   ```
   rrf_score = 1 / (k + rank + 1)
   ```
   where `k=60` (a smoothing constant) and `rank` is the 0-based position in that source's
   ranked list. This converts raw scores (which have different scales in ES vs Redis) into
   comparable rank-based scores.

3. **Fuse scores** — results are merged into a single dictionary keyed by `chunk_id`. If a
   chunk appears in both keyword and semantic results, its RRF scores are **summed**. Chunks
   appearing in both lists get a natural boost because they score well in both retrieval
   paradigms.

4. **Sort and truncate** — the fused results are sorted by total RRF score (descending) and
   the top `top_k` are returned.

### Why RRF

- **Score-agnostic** — Elasticsearch BM25 scores and Redis cosine similarity scores are on
  completely different scales. RRF only uses rank positions, making the two sources directly
  comparable without normalization.

- **Simple and effective** — RRF consistently performs well in information retrieval benchmarks
  without needing tuned weights between sources.

- **Rewards agreement** — chunks ranked highly by both keyword and semantic search get the
  highest fused scores, combining the strengths of exact term matching (BM25) with meaning-based
  similarity (vector search).

### Why k=60

The constant `k=60` controls how much rank position matters. A higher `k` flattens the score
differences between ranks (rank 1 vs rank 10 are closer in score). `k=60` is the value
proposed in the original RRF paper and is widely used as a sensible default.

### References

- [Reciprocal Rank Fusion outperforms Condorcet and Individual Rank Learning Methods (Cormack et al., 2009)](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf)
  — The original RRF paper that proposes k=60
- [Hybrid Search Explained (Weaviate)](https://weaviate.io/blog/hybrid-search-explained)
  — Practical guide on combining keyword and vector search with RRF
- [Elasticsearch RRF documentation](https://www.elastic.co/guide/en/elasticsearch/reference/current/rrf.html)
  — Elasticsearch's own implementation of RRF for hybrid search

---

## 3. What I Would Improve Next

### Replace hash embeddings with a real model

The current `embed_hash()` uses MD5 hashes to create pseudo-embeddings. While deterministic and
dependency-free, it only captures **exact token overlap** — it cannot understand synonyms,
paraphrasing, or semantic similarity. Replacing it with a real embedding model like
`sentence-transformers/all-MiniLM-L6-v2` would dramatically improve semantic search quality.

### Add LLM-powered answer generation

The current `_summarize_heuristic()` picks the best-matching chunk using simple keyword overlap.
Integrating an LLM (e.g. Claude or GPT) to generate answers based on retrieved context would
produce coherent, synthesized answers that combine information from multiple chunks, rather than
returning a raw snippet.

### Improve PDF extraction

`PyPDF2` handles basic text extraction but struggles with tables, multi-column layouts, and
scanned documents. Using `pdfplumber` (for tables) or an OCR pipeline (for scans) would improve
text quality for complex PDFs.

### Add evaluation using eval_questions.jsonl

The dataset includes 12 evaluation question-answer pairs. Building an automated evaluation
script that measures retrieval accuracy (e.g. Recall@K, MRR) and answer quality against these
ground truth pairs would enable data-driven tuning of chunk size, overlap, top_k, and fusion
parameters.

### Other improvements

- **Caching** — cache embeddings and frequent queries to reduce latency
- **Chunk metadata** — store page numbers from PDF extraction to enable page-level citations
- **Better prompt injection guardrails** — the current regex-based filter only catches one
  pattern; a more robust approach would sanitize or sandbox all retrieved context
- **Authentication** — add API key or session-based auth for production use
