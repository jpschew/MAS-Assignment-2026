# Assignment Completion Plan

## Already Done

- [x] All 4 backend API endpoints (`/documents`, `/ingest`, `/search`, `/ask`)
- [x] Elasticsearch BM25 keyword retrieval
- [x] Redis Vector semantic retrieval (KNN with COSINE distance)
- [x] Hybrid Reciprocal Rank Fusion (RRF) fusion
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
- [ ] Explain how hybrid merge works — Reciprocal Rank Fusion (RRF) with k=60, dual-fetch, score fusion
- [ ] Explain what you would improve next — real embeddings, LLM for answers, PDF table extraction, evaluation against `eval_questions.jsonl`, caching, etc.

**Why:** This is an explicit deliverable in `ASSIGNMENT.md`. Evaluators want to see you understand the tradeoffs and can articulate what's happening under the hood.

**Files:** `README.md` or `docs/NOTES.md`

---

### Step 7: Add Kibana to Docker Compose

- [ ] Add Kibana service to `docker-compose.yml` with matching ES version (8.12.2)
- [ ] Configure it to connect to the Elasticsearch container

**Why:** Elasticsearch does not come with a built-in UI — it only exposes a REST API (the JSON response at `localhost:9200`). Adding Kibana provides a visual interface for browsing indexed data, running queries via **Dev Tools**, and debugging search results. This is useful during development and testing but is not required for the assignment.

**Files:** `docker-compose.yml`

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
| 7        | Step 7 — Kibana         | Low    | Dev tool — ES has no built-in UI          |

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

### Step 3: Build the Search Page

**Created: `frontend/src/pages/SearchPage.tsx`**

This file did not exist before. Full content:

```typescript
import React, { useState } from "react";
import { searchDocuments, Mode, SearchResult } from "../api";

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Mode>("hybrid");
  const [topK, setTopK] = useState(10);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function onSearch() {
    if (!query.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const data = await searchDocuments(query, mode, topK);
      setResults(data.results);
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 900, margin: "24px auto", fontFamily: "system-ui, sans-serif" }}>
      <h2>Search</h2>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input
          type="text"
          placeholder="Enter search query..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onSearch()}
          style={{ flex: 1, minWidth: 200, padding: "6px 8px" }}
        />
        <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
          <option value="hybrid">Hybrid</option>
          <option value="keyword">Keyword</option>
          <option value="semantic">Semantic</option>
        </select>
        <label style={{ fontSize: 13 }}>
          Top K:
          <input
            type="number"
            min={1}
            max={50}
            value={topK}
            onChange={(e) => setTopK(Number(e.target.value))}
            style={{ width: 50, marginLeft: 4, padding: "4px 6px" }}
          />
        </label>
        <button onClick={onSearch} disabled={!query.trim() || busy}>
          Search
        </button>
      </div>

      {err && (
        <pre style={{ background: "#fee", padding: 10, whiteSpace: "pre-wrap", marginTop: 12 }}>
          {err}
        </pre>
      )}

      <h3 style={{ marginTop: 18 }}>Results ({results.length})</h3>
      {results.length === 0 ? (
        <p style={{ opacity: 0.7 }}>No results yet. Enter a query and click Search.</p>
      ) : (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th align="left">#</th>
              <th align="left">Doc ID</th>
              <th align="left">Chunk ID</th>
              <th align="left">Score</th>
              <th align="left">Snippet</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r, i) => (
              <tr key={r.chunk_id} style={{ borderTop: "1px solid #ddd", verticalAlign: "top" }}>
                <td style={{ padding: "6px 4px" }}>{i + 1}</td>
                <td style={{ padding: "6px 4px" }}>
                  <code style={{ fontSize: 12 }}>{r.doc_id}</code>
                </td>
                <td style={{ padding: "6px 4px" }}>
                  <code style={{ fontSize: 12 }}>{r.chunk_id}</code>
                </td>
                <td style={{ padding: "6px 4px" }}>{r.score.toFixed(4)}</td>
                <td style={{ padding: "6px 4px", fontSize: 13 }}>{r.snippet}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
```

**Key decisions:**
- Follows the same patterns as `UploadPage.tsx` — inline styles, `busy`/`err` state, `try/catch/finally`
- Imports `Mode` and `SearchResult` from `api.ts` (this is why we exported them in Step 2)
- Supports Enter key to trigger search for convenience
- Displays rank number, doc_id, chunk_id, score (4 decimal places), and snippet in a table
- Mode defaults to `hybrid`, top_k defaults to 10 (matching backend defaults)

### Step 4: Build the Ask Page

**Created: `frontend/src/pages/AskPage.tsx`**

This file did not exist before. Full content:

```typescript
import React, { useState } from "react";
import { askQuestion, Mode, Citation } from "../api";

export default function AskPage() {
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<Mode>("hybrid");
  const [topK, setTopK] = useState(6);
  const [answer, setAnswer] = useState<string | null>(null);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function onAsk() {
    if (!question.trim()) return;
    setBusy(true);
    setErr(null);
    setExpanded(new Set());
    try {
      const data = await askQuestion(question, mode, topK);
      setAnswer(data.answer);
      setCitations(data.citations);
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  function toggleCitation(index: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  }

  return (
    <div style={{ maxWidth: 900, margin: "24px auto", fontFamily: "system-ui, sans-serif" }}>
      <h2>Ask</h2>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input
          type="text"
          placeholder="Enter your question..."
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onAsk()}
          style={{ flex: 1, minWidth: 200, padding: "6px 8px" }}
        />
        <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
          <option value="hybrid">Hybrid</option>
          <option value="keyword">Keyword</option>
          <option value="semantic">Semantic</option>
        </select>
        <label style={{ fontSize: 13 }}>
          Top K:
          <input
            type="number"
            min={1}
            max={20}
            value={topK}
            onChange={(e) => setTopK(Number(e.target.value))}
            style={{ width: 50, marginLeft: 4, padding: "4px 6px" }}
          />
        </label>
        <button onClick={onAsk} disabled={!question.trim() || busy}>
          Ask
        </button>
      </div>

      {err && (
        <pre style={{ background: "#fee", padding: 10, whiteSpace: "pre-wrap", marginTop: 12 }}>
          {err}
        </pre>
      )}

      {answer !== null && (
        <div style={{ marginTop: 18, padding: 16, background: "#f0f7ff", borderRadius: 6 }}>
          <h3 style={{ marginTop: 0 }}>Answer</h3>
          <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{answer}</p>
        </div>
      )}

      {citations.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <h3>Citations ({citations.length})</h3>
          <p style={{ fontSize: 13, opacity: 0.7 }}>Click a citation to expand its snippet.</p>
          {citations.map((c, i) => (
            <div
              key={`${c.chunk_id}-${i}`}
              style={{
                border: "1px solid #ddd",
                borderRadius: 4,
                marginBottom: 8,
              }}
            >
              <div
                onClick={() => toggleCitation(i)}
                style={{
                  padding: "8px 12px",
                  cursor: "pointer",
                  background: expanded.has(i) ? "#eef4ff" : "#fafafa",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span>
                  <strong>[{i + 1}]</strong>{" "}
                  <code style={{ fontSize: 12 }}>{c.doc_id}</code>{" "}
                  <code style={{ fontSize: 12 }}>{c.chunk_id}</code>
                </span>
                <span style={{ fontSize: 12 }}>{expanded.has(i) ? "▲" : "▼"}</span>
              </div>
              {expanded.has(i) && (
                <div style={{ padding: "8px 12px", fontSize: 13, lineHeight: 1.5, borderTop: "1px solid #ddd" }}>
                  {c.snippet}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

**Key decisions:**
- Follows the same patterns as `UploadPage.tsx` and `SearchPage.tsx` — inline styles, `busy`/`err` state, `try/catch/finally`
- Imports `Mode` and `Citation` from `api.ts` (exported in Step 2)
- **Clickable citations** implemented using an `expanded` Set state — clicking a citation header toggles its snippet visibility (accordion pattern)
- Citations show `[index]`, `doc_id`, `chunk_id` in the header, with a `▲`/`▼` indicator
- Answer displayed in a blue-tinted box to visually separate it from citations
- top_k defaults to 6, max 20 (matching backend `AskRequest` schema limits)

### Step 5: Add Routing to App

**Modified: `frontend/src/App.tsx`**

Before:

```typescript
import React from "react";
import UploadPage from "./pages/UploadPage";

export default function App() {
  return <UploadPage />;
}
```

After:

```typescript
import React, { useState } from "react";
import UploadPage from "./pages/UploadPage";
import SearchPage from "./pages/SearchPage";
import AskPage from "./pages/AskPage";

type Tab = "upload" | "search" | "ask";

const tabs: { key: Tab; label: string }[] = [
  { key: "upload", label: "Upload & Ingest" },
  { key: "search", label: "Search" },
  { key: "ask", label: "Ask" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>("upload");

  return (
    <div>
      <nav style={{ display: "flex", gap: 0, borderBottom: "2px solid #ddd", fontFamily: "system-ui, sans-serif" }}>
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            style={{
              padding: "10px 20px",
              border: "none",
              borderBottom: activeTab === t.key ? "2px solid #0066cc" : "2px solid transparent",
              background: activeTab === t.key ? "#f0f7ff" : "transparent",
              fontWeight: activeTab === t.key ? 600 : 400,
              cursor: "pointer",
              fontSize: 14,
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {activeTab === "upload" && <UploadPage />}
      {activeTab === "search" && <SearchPage />}
      {activeTab === "ask" && <AskPage />}
    </div>
  );
}
```

**Key decisions:**
- Used simple tab-based navigation with `useState` instead of adding `react-router-dom` — keeps dependencies minimal and matches the existing inline-styling convention
- Tabs defined as a typed array for easy iteration — adding a new tab is just one entry
- Active tab highlighted with blue bottom border and light blue background
- Each page component is conditionally rendered (unmounted when not active), keeping state isolated per tab

### Step 6: Write Deliverable Notes

**Created: `docs/NOTES.md`**

This file did not exist before. Contains three sections as required by `ASSIGNMENT.md`:

1. **Chunking Choice** — explains paragraph-based splitting at ~900 chars with 120-char overlap,
   why paragraph boundaries preserve semantic coherence, and why this chunk size balances precision
   with context
2. **How Hybrid Merge Works** — step-by-step walkthrough of Reciprocal Rank Fusion (RRF) fusion: over-fetch from both
   sources, score by rank with `1/(k + rank + 1)`, sum scores for overlapping chunks, sort and
   truncate. Explains why k=60 and why Reciprocal Rank Fusion (RRF) is score-agnostic
3. **What I Would Improve Next** — real embeddings, LLM answers, better PDF extraction,
   automated evaluation against `eval_questions.jsonl`, caching, chunk metadata, better
   prompt injection guards, authentication

Each section includes references for further reading.

### Step 7: Add Kibana to Docker Compose

**Modified: `docker-compose.yml`**

Elasticsearch only exposes a REST API and does not have a built-in UI. To browse indexed data
visually and run queries interactively, we add Kibana as a dev tool.

Before (no Kibana service):

```yaml
services:
  elasticsearch:
    platform: linux/amd64
    image: docker.elastic.co/elasticsearch/elasticsearch:8.12.2
    # ...

  redis:
    image: redis/redis-stack:7.2.0-v13
    # ...
```

After (Kibana added between elasticsearch and redis):

```yaml
services:
  elasticsearch:
    platform: linux/amd64
    image: docker.elastic.co/elasticsearch/elasticsearch:8.12.2
    # ...

  kibana:
    platform: linux/amd64
    image: docker.elastic.co/kibana/kibana:8.12.2
    ports:
      - "5601:5601"
    environment:
      - ELASTICSEARCH_HOSTS=http://elasticsearch:9200
    depends_on:
      elasticsearch:
        condition: service_healthy

  redis:
    image: redis/redis-stack:7.2.0-v13
    # ...
```

**Key decisions:**
- Version pinned to `8.12.2` to match the Elasticsearch container version
- `platform: linux/amd64` added for Apple Silicon compatibility (same as Elasticsearch)
- `depends_on` with `service_healthy` ensures Kibana only starts after ES is ready
- Accessible at `http://localhost:5601` — use **Dev Tools** to run queries against ES
