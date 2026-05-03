# Design Notes

## Table of Contents

- [1. Chunking Choice](#1-chunking-choice)
- [2. How Hybrid Merge Works](#2-how-hybrid-merge-works)
- [3. BM25 Scoring — How Keyword Search Ranks Results](#3-bm25-scoring--how-keyword-search-ranks-results)
- [4. What I Would Improve Next](#4-what-i-would-improve-next)
- [5. How I Feel About the Adoption of AI in the Work Environment](#5-how-i-feel-about-the-adoption-of-ai-in-the-work-environment)
- [6. Motivation to Join MAS](#6-motivation-to-join-mas)
- [7. Thoughts on One Year Contract Role](#7-thoughts-on-one-year-contract-role)

---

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

### Other Chunking Strategies

**Fixed-Size Chunking** — Split by character/token count regardless of content boundaries (e.g., every 500 characters). Simple and predictable, but cuts mid-sentence/mid-paragraph which breaks meaning.

**Sentence-Based Chunking** — Split on sentence boundaries, then group N sentences per chunk. Never cuts mid-sentence, but sentence lengths vary so chunk sizes are uneven.

**Semantic Chunking** — Use an embedding model to detect topic shifts. Compare consecutive sentences' embeddings — when similarity drops below a threshold, start a new chunk. Chunks are semantically coherent, but slow (needs embedding model at chunking time).

**Recursive Character Splitting (LangChain's approach)** — Try splitting by the most meaningful separator first, then fall back: double newline → single newline → sentence → space → character. Respects document structure hierarchically, still content-agnostic but smarter about where to cut.

**Document Structure-Based** — Use the document's own structure: PDF split by page, HTML by `<section>` tags, Markdown by headings. Aligns with how the author organized content, but not all documents have clear structure.

**Agentic/Proposition-Based Chunking** — Use an LLM to decompose text into standalone propositions (self-contained facts). E.g., "MAS imposed a $2.5M fine on SAFS for AML breaches in 2024" becomes three separate propositions. Highest retrieval precision, but expensive and slow (LLM call per chunk).

| Strategy | Quality | Speed | Complexity |
|---|---|---|---|
| Fixed-size | Low | Fast | Simple |
| Sentence-based | Medium | Fast | Simple |
| Paragraph-based (ours) | Good | Fast | Simple |
| Recursive character | Good | Fast | Medium |
| Semantic | High | Slow | Medium |
| Document structure | High | Fast | Medium |
| Proposition/Agentic | Highest | Very slow | High |

Our paragraph-based approach is a solid middle ground — good quality without the complexity or latency of semantic/agentic methods.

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

## 3. BM25 Scoring — How Keyword Search Ranks Results

Elasticsearch uses BM25 (Best Matching 25) to score how relevant a document is to a search query. It's built on two concepts: **TF** and **IDF**.

### Term Frequency (TF)

How many times a word appears in **this specific document**. The more it appears, the more likely this document is about that word.

```
Document: "The cat sat on the cat bed"

TF("cat") = 2  (appears twice)
TF("sat") = 1  (appears once)
TF("the") = 2  (appears twice)
```

### Inverse Document Frequency (IDF)

How rare a word is across **all documents**. If a word appears in many documents, it's common and less useful for ranking (low IDF). If it appears in few documents, it's rare and more useful (high IDF).

```
1000 documents total

"the"   appears in 990 docs → IDF = low   (common, not useful for ranking)
"cat"   appears in 50 docs  → IDF = medium
"cyber" appears in 10 docs  → IDF = high  (rare, very useful for ranking)
```

The word "inverse" literally means: **the more documents contain the word, the less it's worth.**

IDF formula: `IDF(term) = ln(1 + (N - n + 0.5) / (n + 0.5))`
- N = total documents
- n = documents containing the term

### Why Combine TF and IDF?

TF alone is bad — "the" appears many times in every document but tells you nothing. IDF alone is bad — "cyber" might be rare but only appears once in a document that's not really about cyber. Together:

```
TF × IDF = how important this word is to THIS document

"the":   TF=2 × IDF=low   = low score   (common word, ignore it)
"cyber": TF=3 × IDF=high  = high score  (rare word, appears a lot → this doc is about cyber)
```

### BM25 Formula

```
score(term, doc) = IDF(term) × (TF × (k1 + 1)) / (TF + k1 × (1 - b + b × (docLength / avgDocLength)))
```

Where:
- `TF` = how many times the term appears in this document
- `IDF` = how rare the term is across all documents
- `docLength` = length of this document
- `avgDocLength` = average length across all documents
- `k1` (default 1.2) = controls TF saturation (how quickly extra occurrences stop mattering)
- `b` (default 0.75) = controls how much document length affects the score

BM25 improves on simple TF × IDF in two ways:

1. **TF saturation** — the 10th occurrence of a word doesn't help as much as the 1st. The formula has diminishing returns so TF doesn't grow linearly.

2. **Document length normalization** — a match in a short document (more focused) scores higher than the same match in a long document (likely a passing mention). This comes from `docLength / avgDocLength` in the denominator — longer documents get a larger denominator, which lowers the score.

For multiple search terms, the final score = sum of each term's BM25 score.

---

## 4. What I Would Improve Next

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

---

## 5. How I Feel About the Adoption of AI in the Work Environment

I'm generally positive about AI adoption in the workplace. I see it as a tool that augments human capabilities rather than replaces them.

### Benefits

- **Automates repetitive tasks** so we can focus on higher-value work
- **Speeds up research, code review, and documentation** — for example, in this project I used AI to help understand the codebase, generate documentation, and debug issues
- **Improves accessibility** — enables people without deep specialization to explore and understand complex domains more quickly

### Concerns

- **Data privacy and security** — sensitive data (especially in financial/regulatory contexts) must be handled carefully when using AI tools
- **Over-reliance without understanding** — it's important to understand the underlying logic rather than blindly trusting AI outputs
- **Need for human oversight** — AI can hallucinate or produce incorrect results, so validation is essential
- **Impact on certain job roles** — some roles may be displaced, requiring reskilling and adaptation

### My Takeaway

The key is using AI as a **co-pilot, not auto-pilot**. We still need to validate outputs, understand the fundamentals, and apply critical thinking. People who learn to work effectively with AI will have a significant advantage.

In the context of MAS and regulatory work, AI can be particularly useful for document analysis, fraud detection, and compliance monitoring — but the final decisions and accountability must remain with humans

---

## 6. Motivation to Join MAS

I've been looking for roles where I can apply AI to real problems. When I saw this role at MAS, it stood out because the work involves things like document search, large-scale data analysis, and NLP — not just AI for the sake of AI. The take-home assignment also gave me a good sense of what the team actually works on, and I enjoyed building it.

---

## 7. Thoughts on One Year Contract Role

"I'm open to it. One year is enough time to contribute meaningfully and deliver real results. And if the work is good and the fit is right, I'd hope there's opportunity to continue beyond that."

If pressed ("would you leave if a permanent role came along?"):

"My focus is on finding the right work and team. If I'm doing meaningful work here, that matters more to me than the label on the contract."
