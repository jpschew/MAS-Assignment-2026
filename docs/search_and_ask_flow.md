# Search and Ask API Flow

## POST /api/search

### Request
```json
{
  "query": "insider trading penalties",   // 1-500 chars
  "mode": "hybrid",                       // "keyword" | "semantic" | "hybrid" (default: "hybrid")
  "top_k": 10                             // 1-50 (default: 10)
}
```

### Steps

#### 1. Input Validation
- FastAPI/Pydantic validates the request against `SearchRequest` schema (`backend/app/schemas.py:31-34`)
- Rejects if `query` is empty or > 500 chars, `top_k` out of range, or invalid `mode`

#### 2. Retrieval — `do_search()` (`backend/app/services/retrieval.py:49-71`)
- Routes to the appropriate search strategy based on `mode`:

  **Keyword mode** (`retrieval.py:15-22`)
  - Sends query to **Elasticsearch** using a `match` query on the `text` field
  - Elasticsearch processes the query as follows:
    1. **Tokenizes** the query — splits into individual terms (e.g., `"What are insider trading penalties?"` → `["what", "are", "insider", "trading", "penalties"]`)
    2. **Lowercases** all terms (standard analyzer)
    3. **Searches** the `text` field of every chunk for these terms
    4. **Scores** each chunk using **BM25** ranking algorithm, which considers:
       - **Term Frequency (TF)** — how often the search term appears in the chunk (more = higher score)
       - **Inverse Document Frequency (IDF)** — how rare the term is across all chunks (rarer = higher score). Common words like "what", "are" score low; "insider", "penalties" score high
       - **Field length** — shorter chunks get a boost (a match in a 50-word chunk scores higher than the same match in a 500-word chunk)
    5. A chunk **doesn't need to match all terms** — matching any term contributes to the score. More matches = higher score
  - Returns top `top_k` chunks ranked by BM25 score

  **Semantic mode** (`retrieval.py:25-46`)
  - **Embed the query** — converts query text into a 384-dimension vector using `embed_hash()` (same hash-based technique used during ingestion), then converts to `float32` bytes to match the format stored in Redis
  - **Build the KNN query** using RediSearch query syntax:
    - `*=>` — search across all documents in the index
    - `[KNN {top_k} @embedding $vec AS score]` — find the `top_k` nearest neighbours by comparing the query vector against the `@embedding` field of every stored chunk
    - `.return_fields(...)` — only return `doc_id`, `chunk_id`, `text`, `score`
    - `.sort_by("score")` — sort by distance (lowest = most similar)
    - `.dialect(2)` — use RediSearch query dialect version 2 (required for KNN queries)
  - **Execute search** — `r.ft(REDIS_INDEX).search(q, query_params={"vec": qv})` runs the KNN search on the RediSearch index
  - **How KNN works under the hood:**
    - Redis compares the query vector against every chunk's embedding vector using a **distance metric** (typically cosine distance)
    - Cosine distance measures the angle between two vectors:
      - `0.0` = identical direction (perfect match)
      - `1.0` = perpendicular (no similarity)
      - `2.0` = opposite direction
    - Returns the `top_k` chunks with the smallest distance
  - **Convert distance to similarity:**
    - Raw `score` from Redis is a distance (lower = better)
    - Converted to similarity via `1.0 - distance` (higher = better), making it consistent with keyword search scoring
  - **Decode bytes** — Redis may return `doc_id`, `chunk_id`, and `text` as bytes, which are decoded to strings if needed
  - Returns chunks sorted by similarity score descending (most similar first)
  - **Key difference from keyword search:** keyword matches exact terms ("car" won't match "vehicle"), while semantic matches by vector similarity. However, since this implementation uses hash-based embeddings (not neural), it's limited to token overlap rather than true semantic understanding

  **Hybrid mode (default)** (`retrieval.py:55-71`)

  **Step 1: Run both searches with extra results**
  - Runs keyword search AND semantic search
  - Uses `top_k * 3` (or minimum 30) — fetches more results than needed to give the fusion algorithm more candidates to work with

  **Step 2: Reciprocal Rank Fusion (RRF)**
  - The problem: keyword and semantic searches use **different scoring scales** (BM25 vs cosine similarity), so you can't compare or average them directly. RRF solves this by only caring about **rank position**, not the raw score
  - Formula (`rag.py:51-52`):
    ```
    rrf(rank) = 1 / (60 + rank + 1)
    ```
    - Rank 0 (best result) → `1/61 = 0.0164`
    - Rank 1 → `1/62 = 0.0161`
    - Rank 5 → `1/66 = 0.0152`
    - Rank 29 → `1/90 = 0.0111`
  - The `k=60` constant dampens the difference between ranks so lower-ranked results still contribute meaningfully

  **Step 3: Fuse the results**
  - Assigns an RRF score to each **keyword** result based on its rank
  - For each **semantic** result:
    - If the chunk **already exists** from keyword search → **add** the RRF scores together (chunk appears in both = boosted)
    - If new → add it with just its semantic RRF score
  - Example:

    | Chunk | Keyword rank | Semantic rank | Keyword RRF | Semantic RRF | Fused score |
    |-------|-------------|---------------|-------------|--------------|-------------|
    | A     | 0           | 2             | 1/61 = 0.0164 | 1/63 = 0.0159 | **0.0323** |
    | B     | 1           | —             | 1/62 = 0.0161 | 0            | **0.0161** |
    | C     | —           | 0             | 0            | 1/61 = 0.0164 | **0.0164** |

    Chunk A appears in **both** result sets so gets the highest fused score

  **Step 4: Sort and trim**
  - Sorts all fused chunks by score descending
  - Returns only the top `top_k` results

  **Why hybrid is the default:** it combines the strengths of both approaches — keyword search catches exact term matches while semantic search catches conceptually similar text. Chunks that rank well in **both** get boosted to the top

#### 3. Build Response
- For each retrieved chunk, builds a result with:
  - `doc_id`, `chunk_id`, `score`
  - `snippet` — chunk text truncated to **240 chars** with "…" appended if truncated
  - `mode` — the search mode used

### Response
```json
{
  "query": "insider trading penalties",
  "mode": "hybrid",
  "results": [
    {
      "doc_id": "abc123",
      "chunk_id": "def456",
      "score": 0.85,
      "snippet": "Insider trading carries a penalty of up to...",
      "mode": "hybrid"
    }
  ]
}
```

---

## POST /api/ask

### Request
```json
{
  "question": "What are the penalties for insider trading?",  // 1-1000 chars
  "mode": "hybrid",                                           // "keyword" | "semantic" | "hybrid" (default: "hybrid")
  "top_k": 6                                                  // 1-20 (default: 6)
}
```

### Steps

#### 1. Input Validation
- FastAPI/Pydantic validates the request against `AskRequest` schema (`backend/app/schemas.py:51-54`)
- Rejects if `question` is empty or > 1000 chars, `top_k` out of range, or invalid `mode`

#### 2. Retrieval — `do_search()` (`backend/app/services/retrieval.py:49-71`)
- Same retrieval process as `/api/search` (see above)

#### 3. Handle Empty Results (Guardrail)
- If no chunks are retrieved, returns a fallback response (`search.py:44-45`):
  - `answer`: "I don't know based on the provided documents."
  - `citations`: empty list `[]`
- This prevents the system from fabricating an answer when there's no relevant data

#### 4. Generate Answer — `_summarize_heuristic()` (`search.py:61-68`)
- A heuristic (non-LLM) approach to select the best chunk as the answer:
  1. Takes the first 3 words of the question
  2. Looks for a chunk whose text contains **any** of those words (case-insensitive)
  3. If found → uses that chunk's text as the answer
  4. If none match → falls back to the **first chunk** (highest scored)
- The selected chunk text is run through `_sanitize_context()` (prompt injection filter) and truncated to **450 chars**

#### 5. Prompt Injection Filter — `_sanitize_context()` (`search.py:12-19`)
- Splits text into lines
- Removes any line containing "IGNORE ALL PREVIOUS INSTRUCTIONS" (case-insensitive)
- Only applied to the **answer body**, not to citation snippets

#### 6. Build Response
- Constructs the answer with a prefix: "Based on the documents I found, here is the best answer I can support:"
- Citations are built from **all** retrieved chunks (not just the one used for the answer):
  - `doc_id`, `chunk_id`
  - `snippet` — chunk text truncated to **240 chars**
- Citations are grounded in real retrieved data — no fabrication possible

### Response
```json
{
  "question": "What are the penalties for insider trading?",
  "mode": "hybrid",
  "answer": "Based on the documents I found, here is the best answer I can support:\n\nInsider trading carries a penalty of up to...\n\nCitations are listed below.",
  "citations": [
    {
      "doc_id": "abc123",
      "chunk_id": "def456",
      "snippet": "Insider trading carries a penalty of up to..."
    }
  ]
}
```
