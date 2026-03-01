# Assignment Completion Plan

## Already Done

- [x] All 4 backend API endpoints (`/documents`, `/ingest`, `/search`, `/ask`)
- [x] Elasticsearch BM25 keyword retrieval
- [x] Redis Vector semantic retrieval (KNN with COSINE distance)
- [x] Hybrid RRF fusion
- [x] Chunking with overlap (`chunk_text`)
- [x] Deterministic hash-based embeddings (`embed_hash`)
- [x] Prompt injection guardrail (`_sanitize_context`)
- [x] Docker Compose orchestration
- [x] SQLite storage layer
- [x] Upload/Ingest page (frontend)
- [x] Seed script

---

## Steps To Complete

### Step 1: Fix PDF Text Extraction (Critical Bug)

- [ ] Add `PyPDF2` or `pdfplumber` to `backend/pyproject.toml`
- [ ] Update `POST /api/documents` in `backend/app/api/documents.py` to detect `.pdf` files and extract text instead of raw UTF-8 decode
- [ ] Test with `dataset/5th_enf_report_2023_2024.pdf`

**Why:** The dataset is a PDF. The current upload endpoint decodes raw bytes as UTF-8, producing garbled binary text. Without this fix, chunking and retrieval are useless — the entire Q&A pipeline depends on clean text extraction.

**Files:** `backend/pyproject.toml`, `backend/app/api/documents.py`

---

### Step 2: Add Search & Ask API Functions to Frontend

- [ ] Add `searchDocuments(query, mode, top_k)` to `frontend/src/api.ts` — POST to `/api/search`
- [ ] Add `askQuestion(question, mode, top_k)` to `frontend/src/api.ts` — POST to `/api/ask`

**Why:** The frontend only has API functions for document upload/ingest. The Search and Ask pages need these client functions to call the existing backend endpoints.

**Files:** `frontend/src/api.ts`

---

### Step 3: Build the Search Page

- [ ] Create `frontend/src/pages/SearchPage.tsx`
- [ ] Add text input for query
- [ ] Add dropdown for mode (`keyword` / `semantic` / `hybrid`)
- [ ] Add `top_k` input (or sensible default)
- [ ] Display results list showing `doc_id`, `chunk_id`, `score`, and `snippet`

**Why:** The assignment explicitly requires a "Search page." This exercises the `/api/search` endpoint and lets users compare keyword vs. semantic vs. hybrid retrieval.

**Files:** `frontend/src/pages/SearchPage.tsx`

---

### Step 4: Build the Ask Page

- [ ] Create `frontend/src/pages/AskPage.tsx`
- [ ] Add text input for question
- [ ] Add mode and top_k controls
- [ ] Display answer text
- [ ] Display clickable citations — each showing `doc_id`, `chunk_id`, and `snippet` (expandable or linking to snippet)

**Why:** The assignment explicitly requires an "Ask page (answer + clickable citations)." Citations must match retrieved snippets (no invented citations). This demonstrates the full RAG pipeline end-to-end.

**Files:** `frontend/src/pages/AskPage.tsx`

---

### Step 5: Add Routing to App

- [ ] Add navigation (tabs or nav bar) to `frontend/src/App.tsx`
- [ ] Wire up Upload, Search, and Ask pages so all three are accessible

**Why:** Currently `App.tsx` only renders `<UploadPage />`. All three pages need to be accessible. A simple tab-based approach keeps dependencies minimal and matches the existing inline-styling convention.

**Files:** `frontend/src/App.tsx`

---

### Step 6: Write Deliverable Notes

- [ ] Explain chunking choice — paragraph-based splitting at ~900 chars with 120-char overlap
- [ ] Explain how hybrid merge works — RRF with k=60, dual-fetch, score fusion
- [ ] Explain what you would improve next — real embeddings, LLM for answers, PDF table extraction, evaluation against `eval_questions.jsonl`, caching, etc.

**Why:** This is an explicit deliverable in `ASSIGNMENT.md`. Evaluators want to see you understand the tradeoffs and can articulate what's happening under the hood.

**Files:** `README.md` or `docs/NOTES.md`

---

## Priority Order

| Priority | Step                    | Effort | Impact                                    |
| -------- | ----------------------- | ------ | ----------------------------------------- |
| 1        | Step 1 — PDF extraction | Medium | Critical — dataset is unusable without it |
| 2        | Step 2 — API functions  | Low    | Prerequisite for Steps 3-4                |
| 3        | Step 3 — Search page    | Medium | Core requirement                          |
| 4        | Step 4 — Ask page       | Medium | Core requirement                          |
| 5        | Step 5 — Routing        | Low    | Ties the UI together                      |
| 6        | Step 6 — Notes          | Low    | Required deliverable                      |

---

## Changelog

### Step 1: Fix PDF Text Extraction

**Modified: `backend/pyproject.toml`**

Before:

```toml
dependencies = [
  "fastapi>=0.110",
  "uvicorn[standard]>=0.27",
  "pydantic>=2.6",
  "python-multipart>=0.0.9",
  "numpy>=1.24",
  "elasticsearch>=8.11.0",
  "redis>=5.0.0",
]
```

After:

```toml
dependencies = [
  "fastapi>=0.110",
  "uvicorn[standard]>=0.27",
  "pydantic>=2.6",
  "python-multipart>=0.0.9",
  "numpy>=1.24",
  "elasticsearch>=8.11.0",
  "redis>=5.0.0",
  "PyPDF2>=3.0.0",
]
```

**Modified: `backend/app/api/documents.py`**

Before (imports):

```python
from __future__ import annotations

from fastapi import APIRouter, File, UploadFile, HTTPException
from pydantic import BaseModel, Field
```

After (imports):

```python
from __future__ import annotations

import io

from fastapi import APIRouter, File, UploadFile, HTTPException
from pydantic import BaseModel, Field
from PyPDF2 import PdfReader
```

Before (file upload handler):

```python
if file is not None:
    data = await file.read()
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File too large (max 5MB).")
    content = data.decode("utf-8", errors="replace")
    doc_id = create_document(filename=file.filename or "upload.txt", content=content)
    return {"doc_id": doc_id}
```

After (file upload handler):

```python
if file is not None:
    data = await file.read()
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File too large (max 5MB).")
    filename = file.filename or "upload.txt"
    if filename.lower().endswith(".pdf"):
        reader = PdfReader(io.BytesIO(data))
        content = "\n\n".join(page.extract_text() or "" for page in reader.pages)
    else:
        content = data.decode("utf-8", errors="replace")
    doc_id = create_document(filename=filename, content=content)
    return {"doc_id": doc_id}
```

### Step 2: Add Search & Ask API Functions to Frontend

**Modified: `frontend/src/api.ts`**

Before (full file):

```typescript
const API_BASE =
  (import.meta as any).env?.VITE_API_BASE ?? "http://localhost:8000/api";

export async function listDocuments() {
  const r = await fetch(`${API_BASE}/documents`);
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

export async function uploadDocument(file: File) {
  const fd = new FormData();
  fd.append("file", file);

  const r = await fetch(`${API_BASE}/documents`, {
    method: "POST",
    body: fd,
  });
  if (!r.ok) throw new Error(await r.text());
  return r.json() as Promise<{ doc_id: string }>;
}

export async function ingestDocument(docId: string) {
  const r = await fetch(`${API_BASE}/documents/${docId}/ingest`, {
    method: "POST",
  });
  if (!r.ok) throw new Error(await r.text());
  return r.json() as Promise<{ doc_id: string; chunks_indexed: number }>;
}
```

After (appended types and functions):

**Why export the interfaces?** The page components (SearchPage, AskPage) for Step 3 and 4 need to import
these types to properly type their component state, e.g. `useState<SearchResult[]>([])`.
Without exporting, the components would have to use `any`, losing TypeScript's type
checking and autocomplete benefits.

```typescript
// ... existing code above unchanged ...

export type Mode = "keyword" | "semantic" | "hybrid";

export interface SearchResult {
  doc_id: string;
  chunk_id: string;
  score: number;
  snippet: string;
  mode: Mode;
}

export interface SearchResponse {
  query: string;
  mode: Mode;
  results: SearchResult[];
}

export interface Citation {
  doc_id: string;
  chunk_id: string;
  snippet: string;
}

export interface AskResponse {
  question: string;
  mode: Mode;
  answer: string;
  citations: Citation[];
}

export async function searchDocuments(
  query: string,
  mode: Mode = "hybrid",
  top_k: number = 10,
) {
  const r = await fetch(`${API_BASE}/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, mode, top_k }),
  });
  if (!r.ok) throw new Error(await r.text());
  return r.json() as Promise<SearchResponse>;
}

export async function askQuestion(
  question: string,
  mode: Mode = "hybrid",
  top_k: number = 6,
) {
  const r = await fetch(`${API_BASE}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, mode, top_k }),
  });
  if (!r.ok) throw new Error(await r.text());
  return r.json() as Promise<AskResponse>;
}
```
