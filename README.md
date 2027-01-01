# MCP-Powered AI Assistant

An AI assistant that answers business questions by discovering and chaining tools exposed over the
[Model Context Protocol](https://modelcontextprotocol.io). Ask it to *"analyze last month's sales and create a
report"* and it queries the database, runs the numbers, draws a chart and saves a downloadable report.

**New here?** Read the [full project guide](docs/PROJECT_GUIDE.md).

## Features

- **Dynamic tool discovery**: 22 tools from 5 MCP servers, found at startup. Add a server in `mcp_servers.json`.
- **Agent loop**: multi-step tool calling with streaming answers, conversation memory and error recovery.
- **Human in the loop**: sending Slack messages and editing sheets waits for your approval.
- **Transparent UI**: every tool call with its input and output, inline charts, report downloads.
- **Runs without accounts**: built-in demo data. Only a Groq or OpenAI API key is needed.

## Architecture

```mermaid
flowchart LR
  UI[React + TypeScript] -- SSE --> API[FastAPI]
  API --> Agent[Agent loop]
  Agent <--> LLM[Groq or OpenAI]
  Agent --> Hub[MCP client hub]
  Hub -- stdio --> DB[database] --> PG[(SQLite / PostgreSQL)]
  Hub -- stdio --> CRM[crm] --> Demo[(Demo data)]
  Hub -- stdio --> Sheets[sheets] --> G[(CSV / Google Sheets)]
  Hub -- stdio --> Slack[slack] --> S[(Demo / Slack API)]
  Hub -- stdio --> An[analytics] --> Rep[(Charts, reports)]
```

## Quick start

Needs Python 3.12+ and Node.js 22+.

```powershell
python -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements-dev.txt
copy .env.example .env          # then put your GROQ_API_KEY or OPENAI_API_KEY in .env

cd frontend
npm install
npm run build

cd ../backend
python -m uvicorn app.main:app
```

Open http://localhost:8000.

For frontend development, keep the backend running and run `npm run dev` in `frontend/`.

## Integrations

| Server | Default | Real service |
|---|---|---|
| database | generated SQLite sales data | PostgreSQL via `DATABASE_URL` (table `sales`, see `mcp_servers/common.py`) |
| sheets | local CSV files | Google Sheets via service account |
| slack | local JSON workspace | Slack API via `SLACK_BOT_TOKEN` |
| crm | demo data | not implemented; replace the functions in `mcp_servers/crm.py` |

Settings are listed in [.env.example](.env.example).

## Adding a tool

Add a function with `@server.tool()` to any server in `backend/mcp_servers/`, or register another MCP server:

```json
{ "my-server": { "command": "python", "args": ["path/to/server.py"] } }
```

Tools not marked `read_only_hint=True` require approval (the built-in `save_report` is the one exception).

## Tests

```powershell
cd backend
python -m pytest
```

Tests run the real MCP servers with a scripted model, so they need no API key and cost nothing.

## Security notes

- There is **no authentication**. Run it on your own machine; add login before deploying.
- SQL is limited to a single read-only statement. With PostgreSQL, also connect as a read-only role.
- Tool output is untrusted input to the model, which is why write actions need approval.
- Conversations are kept in memory and are lost on restart.
