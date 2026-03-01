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
  top_k: number = 10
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
  top_k: number = 6
) {
  const r = await fetch(`${API_BASE}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, mode, top_k }),
  });
  if (!r.ok) throw new Error(await r.text());
  return r.json() as Promise<AskResponse>;
}