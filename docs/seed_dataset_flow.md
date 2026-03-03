# Seed Dataset Flow

## Command
```bash
python tools/seed_dataset.py
```

## What Happens

### 1. Discover Files
- Scans `dataset/` folder for all files using `glob`
- Skips `eval_questions.json` (used for evaluation, not ingestion)
- Remaining files (e.g., `5th_enf_report_2023_2024.pdf`) are processed

### 2. Upload Document — `POST /api/documents`
- Sends each file as a multipart upload to the backend
- Backend handler: `upload_document()` in `backend/app/api/documents.py`
- Backend processing:
  - Reads file data and rejects if > 5MB
  - Detects file type by **filename extension** (not MIME type):
    - `.pdf` → extracts text from all pages using `PyPDF2`, then joins each page's text with `\n\n` (double newline) as a page separator
    - Other → decodes as UTF-8 text
  - Saves document via `create_document()` (in `backend/app/services/ingest.py`):
    - Generates a `doc_id` by hashing the filename + current timestamp using SHA-1, truncated to 16 characters
    - Inserts a row into the `documents` SQLite table with `doc_id`, `filename`, `content`, and `created_at`
    - Database connection is managed via `get_conn()` (in `backend/app/services/store.py`), a context manager:
      ```python
      @contextmanager
      def get_conn():
          conn = sqlite3.connect(DB_PATH)   # 1. setup: open connection
          try:
              yield conn                     # 2. hands conn to the `with` block
              conn.commit()                  # 3. auto-commit after block finishes
          finally:
              conn.close()                   # 4. always close, even if error occurs
      ```
      Used in `create_document()`:
      ```python
      with get_conn() as conn:              # conn = the yielded connection
          conn.execute(
              "INSERT INTO documents(...) VALUES (?, ?, ?, ?)",
              (doc_id, filename, content, _now_iso()),
          )
      # conn.commit() and conn.close() run automatically here
      ```
    - Returns the `doc_id`

### 3. Ingest Document — `POST /api/documents/{doc_id}/ingest`
- Triggers chunking and indexing of the uploaded document
- Backend handler: `ingest()` in `backend/app/api/documents.py`
- Calls `ingest_document(doc_id)` (in `backend/app/services/ingest.py`) which does the following:

  **3a. Fetch document content**
  - Retrieves the text content from the `documents` SQLite table using `doc_id`
  - Raises `KeyError` if not found
  - Deletes any existing chunks for this document (allows re-ingestion)

  **3b. Chunk the text**
  - Calls `chunk_text()` (in `backend/app/services/rag.py`) which:
    - Splits text by double newlines (`\n\n`) into paragraphs
    - Groups paragraphs into chunks of max **900 characters**
    - Adds **120 character overlap** between chunks (so context isn't lost at chunk boundaries)

  **3c. Clean up old data from stores**
  - Deletes any previous chunks for this `doc_id` from:
    - **Elasticsearch** — for keyword/full-text search
    - **Redis** — for embedding-based vector search
  - Best-effort: silently ignores errors

  **3d. Index each chunk into 3 stores**
  - For each chunk:
    - Generates a `chunk_id` — SHA-1 hash of `{doc_id}:{index}`, truncated to 20 chars
    - Creates an embedding via `embed_hash()` (in `backend/app/services/rag.py`) — a lightweight **feature hashing** technique (not a neural model):
      1. Tokenizes the text into lowercase words (letters, digits, underscores only)
      2. Starts with a 384-dimension zero vector
      3. For each token:
         - Hashes it with MD5 → converts to integer
         - `h % 384` → picks a position in the vector
         - Checks bit 8 of the hash → decides `+1.0` or `-1.0`
         - Adds the sign at that position (accumulates if multiple tokens map to the same index)
      4. Normalizes the vector to unit length (L2 norm) so cosine similarity works correctly
      - Similar texts produce similar vectors because they share tokens that hash to the same positions
    - **SQLite** — inserts `chunk_id`, `doc_id`, order, text, and embedding blob into `chunks` table
    - **Elasticsearch** — batches the chunk for bulk indexing (for keyword search)
    - **Redis** — queues a hash set with text + embedding (for vector search)

  **3e. Flush and return**
  - Bulk inserts all chunks into Elasticsearch
  - Executes the Redis pipeline
  - Returns the total number of chunks

- Returns `doc_id` and `chunks_indexed` count to the caller

### 4. Output
- Prints each file processed with its `doc_id` and number of chunks indexed
- Example: `- 5th_enf_report_2023_2024.pdf doc_id=abc123 chunks=42`

## Configuration
- Default API: `http://localhost:8000/api`
- Override with env var: `DOCQA_API=http://custom-host:port/api`
