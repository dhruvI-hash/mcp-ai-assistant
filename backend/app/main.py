import asyncio
import json
import logging
import os
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any

from dotenv import dotenv_values
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from mcp_servers.common import data_dir

from . import store
from .agent import Agent
from .config import ROOT, Settings
from .dashboard import build_dashboard
from .llm import GroqLLM, OpenAILLM
from .mcp_hub import MCPHub

log = logging.getLogger(__name__)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    session_id: str | None = None


class ApprovalRequest(BaseModel):
    approved: bool


class SettingsRequest(BaseModel):
    provider: str | None = None
    require_approval: bool | None = None


class RenameSessionRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class ToolCallRequest(BaseModel):
    arguments: dict[str, Any] = Field(default_factory=dict)


class SlackPostRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


def integrations() -> list[dict]:
    """Which data sources are real and which are built-in demo data."""
    env = {**dotenv_values(ROOT / ".env"), **os.environ}
    sheets = env.get("GOOGLE_SERVICE_ACCOUNT_FILE") and env.get("GOOGLE_SHEET_ID")
    return [
        {"name": "Database", "live": bool(env.get("DATABASE_URL")),
         "detail": "PostgreSQL" if env.get("DATABASE_URL") else "Demo SQLite"},
        {"name": "CRM", "live": False, "detail": "Demo data"},
        {"name": "Sheets", "live": bool(sheets), "detail": "Google Sheets" if sheets else "Local CSV"},
        {"name": "Slack", "live": bool(env.get("SLACK_BOT_TOKEN")),
         "detail": "Slack API" if env.get("SLACK_BOT_TOKEN") else "Demo workspace"},
    ]


def _build_providers(settings: Settings) -> dict[str, dict[str, Any]]:
    providers: dict[str, dict[str, Any]] = {}
    if settings.groq_api_key:
        model = GroqLLM(settings.groq_api_key, settings.groq_llm_model)
        providers["groq"] = {
            "id": "groq",
            "label": "Groq",
            "model": model.model,
            "llm": model,
            "limits": {"max_result_chars": 5000, "history_turns": 3},
        }
    if settings.openai_api_key:
        model = OpenAILLM(settings.openai_api_key, settings.openai_model)
        providers["openai"] = {
            "id": "openai",
            "label": "OpenAI",
            "model": model.model,
            "llm": model,
            "limits": {},
        }
    return providers


def _apply_event_to_parts(parts: list[dict[str, Any]], event: dict[str, Any]) -> None:
    """Fold an agent SSE event into a persisted UI message parts list."""
    etype = event.get("type")
    if etype == "text":
        if parts and parts[-1].get("kind") == "text":
            parts[-1]["text"] += event.get("delta", "")
        else:
            parts.append({"kind": "text", "text": event.get("delta", "")})
    elif etype == "tool_start":
        parts.append({
            "kind": "tool",
            "id": event["id"],
            "name": event["tool"],
            "server": event.get("server", event["tool"].split("__")[0]),
            "read_only": event.get("read_only", True),
            "args": event.get("arguments"),
            "state": "running",
        })
    elif etype == "approval":
        for p in parts:
            if p.get("kind") == "tool" and p.get("id") == event.get("id"):
                p["state"] = "waiting"
                p["approvalId"] = event.get("approval_id")
                break
    elif etype == "tool_end":
        for p in parts:
            if p.get("kind") == "tool" and p.get("id") == event.get("id"):
                p["state"] = "done" if event.get("ok") else "failed"
                p["result"] = event.get("result")
                p["durationMs"] = event.get("duration_ms")
                break
    elif etype == "error":
        parts.append({"kind": "error", "text": event.get("message", "Unknown error")})


def _settle_parts(parts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    for p in parts:
        if p.get("kind") == "tool" and p.get("state") in ("running", "waiting"):
            p["state"] = "stopped"
    return parts


def _report_meta(path) -> dict[str, Any]:
    text = path.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    title = lines[0].lstrip("# ").strip() if lines else path.stem
    body_lines = [line.strip() for line in lines[1:] if line.strip() and not line.strip().startswith("#")]
    excerpt = " ".join(body_lines)[:160]
    if len(" ".join(body_lines)) > 160:
        excerpt += "…"
    stat = path.stat()
    return {
        "name": path.name,
        "title": title or path.stem,
        "created": datetime.fromtimestamp(stat.st_mtime).isoformat(timespec="seconds"),
        "size_bytes": stat.st_size,
        "word_count": len(text.split()),
        "excerpt": excerpt,
    }


def create_app(settings: Settings | None = None, llm=None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with MCPHub() as hub:
            providers = {} if llm is not None else _build_providers(settings)
            if llm is not None:
                active_provider = "custom"
                active_model = getattr(llm, "model", "custom")
                active_llm = llm
                limits: dict[str, Any] = {}
            elif "groq" in providers:
                active_provider = "groq"
                active_model = providers["groq"]["model"]
                active_llm = providers["groq"]["llm"]
                limits = providers["groq"]["limits"]
            elif "openai" in providers:
                active_provider = "openai"
                active_model = providers["openai"]["model"]
                active_llm = providers["openai"]["llm"]
                limits = providers["openai"]["limits"]
            else:
                active_provider = "none"
                active_model = "no model"
                active_llm = None
                limits = {}

            app.state.hub = hub
            app.state.providers = providers
            app.state.active_provider = active_provider
            app.state.model_name = active_model
            app.state.agent = Agent(
                active_llm,
                hub,
                settings.require_approval,
                settings.max_steps,
                settings.approval_timeout,
                **limits,
            )
            app.state.busy = set()
            yield

    app = FastAPI(title="MCP AI Assistant", lifespan=lifespan)
    # The API has no login, so refuse requests addressed to any other host name (DNS rebinding).
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])

    @app.get("/api/status")
    def status():
        hub = app.state.hub
        reports_dir = data_dir() / "reports"
        report_count = len(list(reports_dir.glob("*.md"))) if reports_dir.is_dir() else 0
        providers_info = [
            {
                "id": p["id"],
                "label": p["label"],
                "model": p["model"],
                "active": p["id"] == app.state.active_provider,
            }
            for p in app.state.providers.values()
        ]
        return {
            "model": app.state.model_name,
            "active_provider": app.state.active_provider,
            "providers": providers_info,
            "ready": app.state.agent.llm is not None,
            "require_approval": app.state.agent.require_approval,
            "max_steps": app.state.agent.max_steps,
            "tool_count": len(hub.tools),
            "session_count": len(store.list_sessions()),
            "report_count": report_count,
            "integrations": integrations(),
            "servers": [
                {
                    "name": name,
                    "status": state,
                    "tools": [
                        {
                            "name": t.name,
                            "full_name": t.full_name,
                            "description": t.description,
                            "read_only": t.read_only,
                            "schema": t.schema,
                        }
                        for t in hub.tools.values()
                        if t.server == name
                    ],
                }
                for name, state in hub.servers.items()
            ],
        }

    @app.post("/api/settings")
    def update_settings(request: SettingsRequest):
        agent: Agent = app.state.agent
        if request.require_approval is not None:
            agent.require_approval = request.require_approval
        if request.provider is not None:
            spec = app.state.providers.get(request.provider)
            if spec is None:
                raise HTTPException(400, f"Provider '{request.provider}' is not configured.")
            agent.llm = spec["llm"]
            limits = spec["limits"]
            agent.max_result_chars = limits.get("max_result_chars", 20_000)
            agent.history_turns = limits.get("history_turns", 10)
            app.state.active_provider = spec["id"]
            app.state.model_name = spec["model"]
        return status()

    @app.get("/api/sessions")
    def get_sessions():
        return store.list_sessions()

    @app.get("/api/sessions/{session_id}")
    def get_session(session_id: str):
        rec = store.get_session(session_id)
        if not rec:
            raise HTTPException(404, "Conversation not found.")
        return {
            "id": rec["id"],
            "title": rec["title"],
            "created_at": rec["created_at"],
            "updated_at": rec["updated_at"],
            "messages": rec["messages"],
        }

    @app.patch("/api/sessions/{session_id}")
    def rename_session(session_id: str, request: RenameSessionRequest):
        if not store.rename_session(session_id, request.title):
            raise HTTPException(404, "Conversation not found.")
        return {"ok": True}

    @app.delete("/api/sessions/{session_id}")
    def delete_session(session_id: str):
        app.state.agent.sessions.pop(session_id, None)
        if not store.delete_session(session_id):
            raise HTTPException(404, "Conversation not found.")
        return {"ok": True}

    @app.post("/api/chat")
    async def chat(request: ChatRequest):
        agent: Agent = app.state.agent
        if agent.llm is None:
            raise HTTPException(503, "Set GROQ_API_KEY or OPENAI_API_KEY in .env and restart the server.")
        session_id = request.session_id or uuid.uuid4().hex
        if session_id in app.state.busy:
            raise HTTPException(409, "This conversation is still answering the previous message.")
        app.state.busy.add(session_id)

        # Hydrate prior turns from disk if the backend restarted since the session began.
        existing_rec = store.get_session(session_id)
        if session_id not in agent.sessions and existing_rec and existing_rec.get("turns"):
            agent.sessions[session_id] = list(existing_rec["turns"])
        ui_messages: list[dict[str, Any]] = list(existing_rec["messages"]) if existing_rec else []
        user_msg = {"role": "user", "parts": [{"kind": "text", "text": request.message}]}
        assistant_msg: dict[str, Any] = {"role": "assistant", "parts": []}
        ui_messages.extend([user_msg, assistant_msg])

        async def events():
            started = time.perf_counter()

            def sse(event):
                return f"data: {json.dumps(event, default=str)}\n\n"

            try:
                yield sse({"type": "session", "session_id": session_id})
                async for event in agent.run(session_id, request.message):
                    _apply_event_to_parts(assistant_msg["parts"], event)
                    yield sse(event)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log.exception("Chat failed")
                err = {"type": "error", "message": str(exc)}
                _apply_event_to_parts(assistant_msg["parts"], err)
                yield sse(err)
            finally:
                _settle_parts(assistant_msg["parts"])
                assistant_msg["seconds"] = round(time.perf_counter() - started)
                try:
                    store.save_session(
                        session_id,
                        ui_messages,
                        agent.sessions.get(session_id),
                    )
                except Exception:
                    log.exception("Failed to persist session %s", session_id)
                app.state.busy.discard(session_id)

        return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})

    @app.post("/api/approvals/{approval_id}")
    async def approve(approval_id: str, request: ApprovalRequest):
        if not app.state.agent.resolve_approval(approval_id, request.approved):
            raise HTTPException(404, "This approval request has expired.")
        return {"ok": True}

    @app.post("/api/tools/{full_name}/call")
    async def call_tool(full_name: str, request: ToolCallRequest):
        hub: MCPHub = app.state.hub
        if full_name not in hub.tools:
            raise HTTPException(404, f"Unknown tool: {full_name}")
        started = time.perf_counter()
        ok, result = await hub.call(full_name, request.arguments)
        duration_ms = round((time.perf_counter() - started) * 1000)
        return {"ok": ok, "result": result, "duration_ms": duration_ms, "tool": full_name}

    @app.get("/api/dashboard")
    async def dashboard(months: int = Query(default=1, ge=1, le=12)):
        return await build_dashboard(app.state.hub, months=months)

    @app.get("/api/workspace/crm")
    async def workspace_crm():
        hub: MCPHub = app.state.hub
        customers_res, deals_res, pipeline_res = await asyncio.gather(
            hub.call("crm__search_customers", {"query": ""}),
            hub.call("crm__list_deals", {"stage": "all"}),
            hub.call("crm__get_pipeline_summary", {}),
        )
        return {
            "customers": customers_res[1] if customers_res[0] else [],
            "deals": deals_res[1] if deals_res[0] else [],
            "pipeline": pipeline_res[1] if pipeline_res[0] else [],
        }

    @app.get("/api/workspace/sheets")
    async def workspace_sheets():
        hub: MCPHub = app.state.hub
        ok, names = await hub.call("sheets__list_sheets", {})
        if not ok:
            return {"sheets": [], "error": str(names)}
        results = await asyncio.gather(*(hub.call("sheets__read_sheet", {"sheet": n}) for n in names))
        return {
            "sheets": [
                {"name": name, "rows": res[1] if res[0] else [], "error": None if res[0] else str(res[1])}
                for name, res in zip(names, results)
            ]
        }

    @app.get("/api/workspace/slack")
    async def workspace_slack():
        hub: MCPHub = app.state.hub
        ok, channels = await hub.call("slack__list_channels", {})
        if not ok:
            return {"channels": [], "error": str(channels)}
        results = await asyncio.gather(
            *(hub.call("slack__read_messages", {"channel": ch, "limit": 50}) for ch in channels)
        )
        return {
            "channels": [
                {"name": ch, "messages": res[1] if res[0] else [], "error": None if res[0] else str(res[1])}
                for ch, res in zip(channels, results)
            ]
        }

    @app.post("/api/workspace/slack/{channel}")
    async def workspace_slack_post(channel: str, request: SlackPostRequest):
        ok, result = await app.state.hub.call("slack__send_message", {"channel": channel, "text": request.text})
        if not ok:
            raise HTTPException(400, str(result))
        return {"ok": True, "message": result}

    @app.get("/api/workspace/database")
    async def workspace_database():
        hub: MCPHub = app.state.hub
        ok, tables = await hub.call("database__list_tables", {})
        if not ok:
            return {"tables": [], "error": str(tables)}
        out = []
        for table in tables:
            cols_ok, cols = await hub.call("database__describe_table", {"table": table})
            sample_ok, sample = await hub.call(
                "database__run_sql_query", {"query": f'SELECT * FROM "{table}" ORDER BY 1 DESC LIMIT 25'}
            )
            count_ok, count_res = await hub.call(
                "database__run_sql_query", {"query": f'SELECT COUNT(*) AS count FROM "{table}"'}
            )
            row_count = count_res["rows"][0]["count"] if count_ok and count_res.get("rows") else None
            out.append({
                "name": table,
                "columns": cols if cols_ok else [],
                "row_count": row_count,
                "rows": sample.get("rows", []) if sample_ok else [],
            })
        return {"tables": out}

    @app.get("/api/reports")
    def reports():
        folder = data_dir() / "reports"
        if not folder.is_dir():
            return []
        found = [
            _report_meta(path)
            for path in sorted(folder.glob("*.md"), key=lambda p: p.stat().st_mtime, reverse=True)
        ]
        return found

    @app.get("/api/reports/{name}")
    def report(name: str):
        folder = (data_dir() / "reports").resolve()
        path = (folder / name).resolve()
        if path.parent != folder or not path.is_file():
            raise HTTPException(404, "Report not found.")
        return FileResponse(path, media_type="text/markdown", filename=name)

    @app.delete("/api/reports/{name}")
    def delete_report(name: str):
        folder = (data_dir() / "reports").resolve()
        path = (folder / name).resolve()
        if path.parent != folder or not path.is_file():
            raise HTTPException(404, "Report not found.")
        path.unlink()
        return {"ok": True}

    dist = ROOT / "frontend" / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="ui")
    return app


app = create_app()
