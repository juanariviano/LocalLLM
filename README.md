<div align="center">

<img src="docs/assets/logo.svg" alt="LocalLLM logo" width="88" height="88">

# LocalLLM

A local AI assistant for asking questions about your documents, remembering facts you approve, and tracing citations back to their sources. Ollama runs the models on your device, while PostgreSQL and pgvector store chats, memories, and documents.

[How it works](#how-it-works) · [Memory and knowledge](#memory-and-knowledge) · [Get started](#run-locally) · [Sample data](#try-it-with-sample-data) · [RAG evaluation](#rag-evaluation) · [Testing](#testing) · [Repository layout](#repository-layout)

</div>

## How it works

| Task | What you can do |
| --- | --- |
| Ask about documents | Add text to **Knowledge**, then enable **Gunakan konteks** (Use context) in chat. |
| Check an answer | Click a citation such as `[S1]` to see the excerpt sent to the model, or open **Lihat konteks** (View context) to see all sources used. |
| Remember information across chats | Save messages as memories, or review and approve suggestions from the model. |
| Continue a conversation | Search your history, stop or regenerate a reply, and edit the title generated from the first answer. |

```mermaid
flowchart LR
    Browser["Browser"] --> API["Next.js · Chat API"]
    API --> Retrieval["Retrieval · exact cosine or hybrid"]
    Retrieval --> DB[("PostgreSQL + pgvector")]
    Retrieval --> Embedding["Ollama · embedding"]
    Retrieval --> Context["Context with source IDs"]
    Context --> Model["Ollama · Chat model"]
    Model -->|"Streaming NDJSON"| Browser
    API -->|"Store replies and sources"| DB
```

Retrieval uses exact cosine similarity by default. Hybrid mode adds PostgreSQL full-text search and combines the two ranked lists with reciprocal rank fusion. [Architecture and data flow](docs/architecture.md)

## Memory and knowledge

- **Memory** stores facts and preferences you want to reuse across chats. Save a memory directly, or enable suggestions to queue user messages after a reply completes. In the review screen, process a queued message and approve any suggestion you want to keep.
- **Knowledge** stores reference documents you add as text. LocalLLM splits each document into overlapping chunks, generates embeddings with Ollama in a batch, and stores the document and its chunks in PostgreSQL. Embeddings let the app find relevant passages by meaning.

### As conversations grow

PostgreSQL keeps the chat history. The sidebar loads 24 conversations at a time, and opening a conversation loads up to 40 messages. For each reply, LocalLLM considers up to 16 recent messages from that conversation and fits them and any retrieved excerpts into a context budget. Older conversations can be searched using PostgreSQL full-text search.

A larger collection of memories and document chunks can increase retrieval time. Exact cosine search took **21.03 ms at p95** on 5,000 synthetic vectors in a database-only benchmark. End-to-end response time with a large chat history still needs its own benchmark. [Vector search benchmark](docs/evaluation.md#benchmark-pencarian-vektor)

## Run locally

Use Node.js 22 or later, npm, a running Ollama instance, and PostgreSQL with pgvector. For the demo and evaluation, the sandbox starts a temporary database using Postgres.app, a local PostgreSQL installation, or Docker.

```sh
npm ci
ollama pull qwen3.5:9b-q4_K_M
ollama pull qwen3-embedding:0.6b
npm run build
npm run demo
```

To keep your chats between sessions, create a local database and configure `.env.local` using the [example configuration](.env.example). Run `npm run db:migrate` and `npm run dev`, then open [127.0.0.1:3000](http://127.0.0.1:3000). [Local setup guide](docs/local-setup.md)

## Try it with sample data

1. Run `npm run demo` and open the two conversation links printed in the terminal.
2. Compare the answers to the same question about Project Selasih's release label with retrieval off and on.
3. In the conversation with retrieval enabled, open the citation to see the excerpt containing `LENTERA-5729`.
4. Press Enter in the terminal to stop the demo and remove the temporary database.

## RAG evaluation

The benchmark runs 48 synthetic questions in Indonesian and English through the same chat endpoint as the UI. The results below come from one run per mode on an Apple M5 with Qwen3.5 9B Q4 and Qwen3 Embedding 0.6B.

| Mode | Recall@5 | Correct answers | Correct with source citation | Correct abstentions | P95 time to first token |
| --- | ---: | ---: | ---: | ---: | ---: |
| Retrieval off | 0/42 | 0/42 | 0/42 | 5/6 | 0.26 s |
| Exact cosine | 41/42 | 39/42 | 38/42 | 6/6 | 1.03 s |
| Hybrid | 41/42 | 39/42 | 38/42 | 6/6 | 1.04 s |

Exact cosine remains the default because hybrid matched its quality scores on this dataset. Both retrieval modes missed a paraphrased question about an editor preference and included a location from the wrong period in two answers. [Evaluation method and limitations](docs/evaluation.md) · [Case-level results](docs/results/rag-eval-2026-12-12.json)

## Testing

| Command | What it runs |
| --- | --- |
| `npm run typecheck` | Generate Next.js route types and check TypeScript. |
| `npm run build` | Build the app to run locally. |
| `npm test` | Build and run integration tests with PostgreSQL and a mock Ollama server. |
| `npm run eval:rag` | Run the RAG benchmark with the installed Ollama models. Build the app first. |

GitHub Actions runs type checks and tests. [CI configuration](.github/workflows/ci.yml)

## Data access and storage

The server binds to `127.0.0.1`. Local PostgreSQL stores chats, documents, memories, and source excerpts, while the local Ollama instance serves the models. LocalLLM is designed for one user on their own device. [Storage and access details](docs/architecture.md#penyimpanan-dan-akses)

## Repository layout

```text
LocalLLM/
├── .github/workflows/     # GitHub Actions checks
├── app/                   # Pages, chat UI, and route handlers
├── components/ui/         # Shared UI components
├── lib/                   # Ollama integration, retrieval, memory, and data access
├── drizzle/               # PostgreSQL migrations and schema snapshots
├── scripts/
│   ├── benchmarks/        # Inference and vector search benchmarks
│   ├── eval/              # Synthetic dataset, RAG runner, and scoring
│   ├── test/              # Integration tests and mock Ollama server
│   ├── demo.mjs
│   ├── local-sandbox.sh   # Starts a temporary local database and app
│   └── sandbox-http.mjs   # HTTP helpers for demos, tests, and evaluation
├── docs/
│   ├── assets/            # Logo
│   ├── results/           # Synthetic evaluation results
│   ├── architecture.md
│   ├── evaluation.md
│   └── local-setup.md
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

## Documentation

| Guide (in Indonesian) | Contents |
| --- | --- |
| [Architecture](docs/architecture.md) | Chat flow, retrieval, citations, memory review queue, and local endpoints. |
| [Local setup](docs/local-setup.md) | Ollama, persistent storage, sandbox runs, and backups. |
| [Evaluation](docs/evaluation.md) | Reproducible benchmarks, metric definitions, and notes on the results. |
