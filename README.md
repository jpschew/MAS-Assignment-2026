# Mini Doc Q&A — Elasticsearch + Redis Vector

A full-stack document Q&A application that supports uploading documents, chunking and indexing
them, and querying via keyword, semantic, or hybrid search.

## Architecture

| Service         | Purpose                              | URL                    |
| --------------- | ------------------------------------ | ---------------------- |
| Frontend        | React UI (Upload, Search, Ask pages) | http://localhost:5173   |
| Backend         | FastAPI REST API                     | http://localhost:8000   |
| Elasticsearch   | BM25 keyword retrieval               | http://localhost:9200   |
| Redis Stack     | Vector semantic retrieval (KNN)      | http://localhost:6379   |
| RedisInsight    | Redis data browser                   | http://localhost:8001   |
| Kibana          | Elasticsearch data browser           | http://localhost:5601   |

Kibana was added to the Docker Compose setup as Elasticsearch does not come with a built-in UI.
It provides a visual interface for browsing indexed data and running queries via Dev Tools.

### How it works

1. **Upload** — PDF or text files are uploaded via the frontend
2. **Ingest** — text is extracted (PyPDF2 for PDFs), split into ~900-char paragraph-based chunks with 120-char overlap, embedded using deterministic hash vectors, and indexed into both Elasticsearch and Redis
3. **Search** — supports keyword (BM25), semantic (cosine similarity), and hybrid (Reciprocal Rank Fusion) modes
4. **Ask** — retrieves relevant chunks and returns an answer with clickable citations

## Run everything

```bash
docker compose up --build
```

Then open:
- Frontend: http://localhost:5173
- Backend API docs: http://localhost:8000/docs
- Kibana (ES browser): http://localhost:5601
- RedisInsight: http://localhost:8001

## Seed dataset

With services running:

```bash
cd tools && pip install requests && python seed_dataset.py
```

This uploads and ingests `dataset/5th_enf_report_2023_2024.pdf`.

## API Endpoints

| Method | Endpoint                        | Description              |
| ------ | ------------------------------- | ------------------------ |
| POST   | `/api/documents`                | Upload a document        |
| POST   | `/api/documents/{doc_id}/ingest`| Chunk, embed, and index  |
| POST   | `/api/search`                   | Search (keyword/semantic/hybrid) |
| POST   | `/api/ask`                      | Ask a question with citations    |

## Documentation

- [`docs/NOTES.md`](docs/NOTES.md) — Chunking choice, hybrid merge (RRF) explanation, future improvements
- [`docs/PLAN.md`](docs/PLAN.md) — Implementation plan and changelog
- [`docs/TESTING.md`](docs/TESTING.md) — Testing guide with 12 evaluation questions

## Environment

See `.env.example`.
