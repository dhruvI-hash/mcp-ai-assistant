# MCP AI Assistant: Project Guide

This guide explains what the project is, how to use it, and how it works inside.

- [1. What is this project?](#1-what-is-this-project)
- [2. Key ideas in plain words](#2-key-ideas-in-plain-words)
- [3. Technology used](#3-technology-used)
- [4. Installation](#4-installation)
- [5. Using the UI](#5-using-the-ui)
- [6. How it works](#6-how-it-works)
- [7. Tool reference](#7-tool-reference)
- [8. Developer guide](#8-developer-guide)
- [9. Configuration and real integrations](#9-configuration-and-real-integrations)
- [10. Security](#10-security)
- [11. Troubleshooting](#11-troubleshooting)
- [12. Limitations and next steps](#12-limitations-and-next-steps)

---

## 1. What is this project?

It is a chat assistant for business questions. You type a request in normal English, and the assistant works
out which tools it needs, runs them, and answers using the results.

Example: **"Analyze last month's sales and create a report"**

A typical run looks like this (the model chooses the steps, so they can differ each time):

1. Works out the dates for "last month".
2. Gets sales totals from the database.
3. Compares them with the month before.
4. Draws a chart.
5. Saves a report that you can download.

Out of the box it uses **made-up demo data**, so no company systems are needed. You only need a Groq or OpenAI API key.

![Home screen](screenshot.png)

## 2. Key ideas in plain words

| Term | Meaning |
|---|---|
| **LLM** | The AI model (here, served by Groq or OpenAI) that reads your question and decides what to do. |
| **Tool** | A function the model can ask to run, such as "get sales summary". |
| **Tool calling** | The model replies "run this tool with these inputs", the app runs it and sends back the result. |
| **MCP** (Model Context Protocol) | An open standard for offering tools to AI apps. |
| **MCP server** | A small program that offers a group of related tools. This project has five. |
| **Agent** | The loop that lets the model use several tools, one step after another, until it can answer. |
| **Human in the loop** | The app asks you before doing something that changes data. |

**Why MCP?** The assistant does not have a fixed list of tools written into it. At startup it asks each server
what it offers. To add an ability, you add a server or a function, and the agent code stays the same.

## 3. Technology used

| Part | Technology | Job |
|---|---|---|
| AI model | Groq (`openai/gpt-oss-120b`) or OpenAI (`gpt-6.1-terra`) | Understands requests and picks tools |
| Tool protocol | MCP Python SDK 2.x, over stdio | Connects the app to the tool servers |
| Backend | Python 3.12, FastAPI, Uvicorn | Web API and agent loop |
| Streaming | Server-sent events | Sends the answer to the browser as it is produced |
| Database | SQLite (demo) or PostgreSQL, via SQLAlchemy | Sales data |
| Frontend | React 19, TypeScript, Vite | Chat interface |
| Charts | Recharts | Bar and line charts |
| Text formatting | react-markdown, remark-gfm | Tables and headings in answers |
| Tests | pytest | Automated checks |
| CI | GitHub Actions | Runs tests and the UI build on each push |

## 4. Installation

**You need:** Python 3.12+, Node.js 22+, and a [Groq API key](https://console.groq.com/keys) or an
[OpenAI API key](https://platform.openai.com/api-keys). Each provider has its own limits and billing.

Run these from the project folder (Windows PowerShell):

```powershell
python -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements-dev.txt
copy .env.example .env          # macOS/Linux: cp .env.example .env
```

Open `.env` and set your key:

```
GROQ_API_KEY=your-key-here
GROQ_LLM_MODEL=openai/gpt-oss-120b
```

Build the UI, then start the app:

```powershell
cd frontend
npm install
npm run build

cd ../backend
python -m uvicorn app.main:app
```

Open **http://localhost:8000**. Press `Ctrl+C` in the terminal to stop.

Next time, you only need to activate the environment and run the last two commands (`cd backend`, then `uvicorn`).

## 5. Using the UI

### The screen

| Area | What it shows |
|---|---|
| **Left sidebar** | Number of tools found, the model in use, and each server. A green dot means connected. Click a server to list its tools; hover a tool to read its description. |
| **New chat** | Clears the conversation and starts fresh. |
| **Chat area** | Your messages on the right, the assistant's work and answers below them. |
| **Input box** | Type a question and press Enter or **Send**. |

On the first screen there are example questions you can click.

### What you see while it works

- **Tool cards** such as `database › get_sales_summary`. Click one to see exactly what was sent and what came
  back. This lets you check where a number came from.
- **Status** on each card: `running`, `needs approval`, `done` or `failed`.
- **Charts** appear inside the conversation.
- **Download report** links save a Markdown file.

### Approving actions

Before sending a Slack message or changing a sheet, the card opens and asks **"This action changes data.
Allow it?"**

- Check the **Input** section, which shows the exact message or rows.
- Click **Approve** to do it, or **Decline** to cancel.
- If you do not answer within 5 minutes, it counts as declined.

Tools tagged `writes` in the sidebar change something. All of them ask first, except `save_report`,
which only creates a new file on your machine.

### Questions to try

- Analyze last month's sales and create a report
- Compare revenue by region for last month against the month before, with a chart
- Which open deals belong to at-risk customers?
- Were there any unusual sales days last month?
- Forecast revenue for the next 3 months
- How did last month compare with our sales targets?
- Summarize last month's sales and post it to the #leadership Slack channel

Follow-up questions work too, for example "now only for Europe".

## 6. How it works

### Architecture

```mermaid
flowchart LR
  UI[Browser: React] -- "question / events" --> API[FastAPI]
  API --> Agent[Agent loop]
  Agent <--> LLM[Groq or OpenAI]
  Agent --> Hub[MCP hub]
  Hub --> DB[database server]
  Hub --> CRM[crm server]
  Hub --> SH[sheets server]
  Hub --> SL[slack server]
  Hub --> AN[analytics server]
```

### Startup

1. FastAPI starts and reads `.env`.
2. The **MCP hub** reads `mcp_servers.json` and starts each server as a separate process.
3. It asks every server for its tools and stores their names, descriptions and input formats.
4. If one server fails to start, the others keep working and the sidebar shows the error.

Tools are named `server__tool`, for example `database__run_sql_query`, so two servers can never clash.

### One request, step by step

```mermaid
sequenceDiagram
  participant U as You
  participant A as Agent
  participant M as Model
  participant T as MCP tool
  U->>A: Question
  loop until the model has an answer
    A->>M: Conversation + list of tools
    M-->>A: "Run this tool"
    opt tool changes data
      A->>U: Approve?
      U-->>A: Yes or no
    end
    A->>T: Run tool
    T-->>A: Result
  end
  M-->>U: Final answer (streamed)
```

### Safeguards in the agent loop

| Rule | Value | Why |
|---|---|---|
| Maximum model steps per question | 15 | Stops endless loops |
| Conversation memory | last 3 exchanges on Groq, 10 on OpenAI | Controls cost and size |
| Maximum tool result sent to the model | 5,000 characters on Groq, 20,000 on OpenAI | Controls cost and size |
| Tool timeout | 60 seconds | A stuck tool cannot hang the app |
| A tool fails | The error goes back to the model | It can correct itself and retry |
| One conversation at a time | A second message is rejected until the first ends | Keeps history consistent |

### Web API

| Method and path | Purpose |
|---|---|
| `GET /api/status` | Model name, whether a key is set, servers and tools |
| `POST /api/chat` | Body `{"message": "...", "session_id": null}`. Returns a stream of events. |
| `POST /api/approvals/{id}` | Body `{"approved": true}` or `false` |
| `GET /api/reports/{name}` | Download a saved report |

Events in the chat stream: `session`, `text`, `tool_start`, `approval`, `tool_end`, `error`, `done`.

## 7. Tool reference

22 tools in 5 servers. **Asks** means you must approve it.

### database (read-only)

| Tool | What it does |
|---|---|
| `list_tables` | Lists database tables |
| `describe_table` | Shows a table's columns and types |
| `run_sql_query` | Runs one `SELECT` query, up to 200 rows |
| `get_sales_summary` | Revenue, units and orders between two dates, grouped by product, region, customer or day |

### crm (demo data)

| Tool | What it does |
|---|---|
| `search_customers` | Finds customers by name, industry, region or tier |
| `get_customer` | One customer's details and deals |
| `list_deals` | Deals, optionally filtered by stage |
| `get_pipeline_summary` | Deal count and value per stage |

### sheets

| Tool | What it does | Asks |
|---|---|---|
| `list_sheets` | Lists sheets | |
| `read_sheet` | Reads a sheet | |
| `write_sheet` | Creates or replaces a sheet | Yes |
| `append_rows` | Adds rows to a sheet | Yes |

### slack

| Tool | What it does | Asks |
|---|---|---|
| `list_channels` | Lists channels | |
| `read_messages` | Reads recent messages | |
| `send_message` | Posts a message | Yes |

### analytics

| Tool | What it does |
|---|---|
| `compare_values` | Change and percentage change between two numbers |
| `describe_series` | Total, mean, median, min, max, standard deviation |
| `detect_anomalies` | Finds unusual values |
| `forecast_trend` | Projects a straight-line trend forward |
| `create_chart` | Shows a bar or line chart |
| `save_report` | Saves a Markdown report |
| `list_reports` | Lists saved reports |

The forecast is a simple straight-line estimate. It does not account for seasons.

### The demo data

- **Sales:** about 14 months ending on the day it is first created, with 4 products, 4 regions and 12 customers.
- **CRM:** 12 customers and 30 deals.
- **Sheets:** one sheet, `sales_targets`.
- **Slack:** channels `sales`, `leadership` and `general`.

Generated files are stored in `backend/data/`. Delete that folder while the app is stopped to start over,
for example when the demo sales have become old. This also deletes saved reports.

## 8. Developer guide

### Folder structure

```
├── mcp_servers.json        Which MCP servers to start
├── .env.example            Settings template
├── backend/
│   ├── app/
│   │   ├── main.py         Web API
│   │   ├── agent.py        Agent loop, approvals, memory, system instructions
│   │   ├── mcp_hub.py      Starts servers, discovers and calls tools
│   │   ├── llm.py          The only code that talks to Groq or OpenAI
│   │   └── config.py       Settings
│   ├── mcp_servers/
│   │   ├── common.py       Shared settings and demo sales data
│   │   ├── database.py  crm.py  sheets.py  slack.py  analytics.py
│   └── tests/
├── frontend/src/
│   ├── App.tsx             Chat screen and event handling
│   ├── api.ts              Calls to the backend
│   ├── styles.css          Look, including dark mode
│   └── components/         Sidebar, Message, ToolCall, Chart
├── docs/                   This guide and the screenshot
└── .github/workflows/      CI
```

### Where to make common changes

| I want to... | Edit |
|---|---|
| Change how the assistant behaves | `INSTRUCTIONS` in `backend/app/agent.py` |
| Change the model | `GROQ_LLM_MODEL` or `OPENAI_MODEL` in `.env` |
| Add or change a tool | a file in `backend/mcp_servers/` |
| Change example questions | `EXAMPLES` in `frontend/src/App.tsx` |
| Change colours | `frontend/src/styles.css` |
| Add another AI provider | add a class in `backend/app/llm.py` and select it in `main.py` |

### Adding a tool

Add a function to a server file:

```python
@server.tool(annotations=READ)
def count_customers(region: str) -> int:
    """Count CRM customers in one region."""
    return sum(c["region"] == region for c in _customers())
```

The function name, type hints and docstring are what the model sees, so make them clear. Use
`annotations=WRITE` for anything that changes data. Restart the app and the tool appears.

### Adding a server

Add an entry to `mcp_servers.json`. For a Python file in `backend/mcp_servers/`:

```json
"weather": { "module": "mcp_servers.weather" }
```

For any other MCP server that runs over stdio:

```json
"my-server": { "command": "python", "args": ["path/to/server.py"] }
```

Only add servers you trust: they run as programs on your computer and receive your settings, except the
AI provider keys.

### Frontend development

Keep the backend running, then in a second terminal:

```powershell
cd frontend
npm run dev
```

Open the address it prints (usually http://localhost:5173). Changes appear immediately. Run `npm run build`
again before using port 8000.

### Tests

```powershell
cd backend
python -m pytest
```

The tests start the real MCP servers but replace the AI model with a scripted stand-in, so they are free and need
no key. They cover tool discovery, read-only SQL, safe sheet names, approvals, and the chat stream with
memory and report download. They do **not** test the model's answers or the external services.

## 9. Configuration and real integrations

Settings go in `.env`. Restart the app after changing them.

| Setting | Default | Meaning |
|---|---|---|
| `GROQ_API_KEY` | none | Uses Groq. Takes priority if both keys are set. |
| `GROQ_LLM_MODEL` | `openai/gpt-oss-120b` | Groq model name |
| `OPENAI_API_KEY` | none | Uses OpenAI if there is no Groq key |
| `OPENAI_MODEL` | `gpt-6.1-terra` | Model name |
| `REQUIRE_APPROVAL` | `true` | Ask before changes. Keep it on. |
| `MAX_STEPS` | `15` | Model steps per question |
| `APPROVAL_TIMEOUT` | `300` | Seconds to wait for approval |
| `DATABASE_URL` | demo SQLite | PostgreSQL address |
| `SLACK_BOT_TOKEN` | demo | Real Slack |
| `GOOGLE_SERVICE_ACCOUNT_FILE`, `GOOGLE_SHEET_ID` | local CSV | Real Google Sheets (set both) |

The three real integrations below are written but **have not yet been tested against the live services**.

### PostgreSQL

1. `pip install "psycopg[binary]"`
2. Provide a table named `sales` with columns `id`, `sale_date`, `customer`, `product`, `region`,
   `quantity`, `revenue`.
3. Create a database user that can only read.
4. Set `DATABASE_URL=postgresql+psycopg://user:password@host:5432/dbname`

### Slack

1. Create a Slack app with bot scopes `chat:write`, `channels:read`, `channels:history`.
2. Install it to your workspace and invite the bot to the channels it should use.
3. Set `SLACK_BOT_TOKEN`.

### Google Sheets

1. `pip install gspread`
2. Create a Google Cloud service account, enable the Sheets API and download its key file.
3. Share your spreadsheet with the service account's email address.
4. Set both Google settings, using the full path to the key file. Never commit that file.

### CRM

There is no real CRM connection. To add one, replace the functions in `backend/mcp_servers/crm.py` with calls
to your CRM's API.

## 10. Security

**What is in place**

- Database queries are limited to a single read-only statement.
- Writing to Slack or sheets needs your approval.
- Sheet names and report downloads cannot reach outside their folders.
- AI provider keys are not passed to tool servers.
- The app only answers requests addressed to `localhost`.
- Images in answers are blocked, so they cannot be used to leak data.
- With OpenAI, responses are not stored (`store=false`). Each provider's own data policy still applies.

**What is missing**

- **No login.** Run it only on your own computer.
- Text read from tools (such as a Slack message) could try to trick the model. Approval protects writes, so
  read the input before approving.
- With real data, questions and tool results are sent to your AI provider. Check that this is allowed for your data.

## 11. Troubleshooting

| Problem | Fix |
|---|---|
| "Add GROQ_API_KEY" message | Set the key in `.env` in the project root, then restart |
| Authentication or quota error in chat | Check the key and limits on your provider account |
| Model not found | Set the model setting to one your account can use |
| Page at port 8000 shows "Not Found" | Run `npm run build` in `frontend/`, then restart |
| `npm` is not recognised | Install Node.js and open a new terminal |
| `No module named ...` | Activate `.venv` and reinstall the requirements |
| `No module named app` | Start Uvicorn from inside `backend/` |
| Slow answers or "rate limit" on Groq | The free plan allows few tokens per minute. Wait a minute, start a new chat, or ask a narrower question. |
| Port already in use | Add `--port 8001` to the Uvicorn command |
| Red dot next to a server | Open it in the sidebar to read the error; check the terminal |
| "Approval request has expired" | Ask again |

## 12. Limitations and next steps

**Current limitations:** no user accounts, conversations are lost on restart or page reload, CRM is demo only,
real integrations are untested, forecasting is basic, and Groq's free-plan limits restrict long conversations.

**Ideas for next steps:** connect and test one real service, add login, save chat history in a database,
export reports as PDF, and add evaluations that check answer accuracy.
