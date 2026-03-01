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
