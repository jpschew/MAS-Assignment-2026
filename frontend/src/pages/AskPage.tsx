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
      setAnswer(data.answer.replace(/\\n/g, "\n"));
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
