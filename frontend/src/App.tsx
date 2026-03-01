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