"""Lightweight JSON persistence for chat conversations so history survives reloads and restarts."""

import json
import threading
from datetime import datetime
from typing import Any

from mcp_servers.common import data_dir

_lock = threading.Lock()


def _store_path():
    return data_dir() / "conversations.json"


def _load_all() -> dict[str, dict[str, Any]]:
    path = _store_path()
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _save_all(data: dict[str, dict[str, Any]]) -> None:
    path = _store_path()
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, default=str), encoding="utf-8")
    tmp.replace(path)


def make_title(text: str) -> str:
    cleaned = " ".join(text.split())
    return (cleaned[:56] + "…") if len(cleaned) > 56 else (cleaned or "New conversation")


def list_sessions() -> list[dict[str, Any]]:
    with _lock:
        data = _load_all()
    items = [
        {
            "id": sid,
            "title": rec.get("title", "Conversation"),
            "updated_at": rec.get("updated_at", ""),
            "created_at": rec.get("created_at", ""),
            "message_count": len(rec.get("messages", [])),
            "tool_calls": sum(
                sum(1 for p in m.get("parts", []) if p.get("kind") == "tool")
                for m in rec.get("messages", [])
                if m.get("role") == "assistant"
            ),
        }
        for sid, rec in data.items()
    ]
    items.sort(key=lambda r: r.get("updated_at", ""), reverse=True)
    return items


def get_session(session_id: str) -> dict[str, Any] | None:
    with _lock:
        return _load_all().get(session_id)


def save_session(
    session_id: str,
    messages: list[dict[str, Any]],
    turns: list[list[dict[str, Any]]] | None = None,
    title: str | None = None,
) -> dict[str, Any]:
    now = datetime.now().isoformat(timespec="seconds")
    with _lock:
        data = _load_all()
        existing = data.get(session_id, {})
        first_user = next(
            (
                "".join(p.get("text", "") for p in m.get("parts", []) if p.get("kind") == "text")
                for m in messages
                if m.get("role") == "user"
            ),
            "",
        )
        record = {
            "id": session_id,
            "title": title or existing.get("title") or make_title(first_user),
            "created_at": existing.get("created_at") or now,
            "updated_at": now,
            "messages": messages,
            "turns": turns if turns is not None else existing.get("turns", []),
        }
        data[session_id] = record
        _save_all(data)
        return record


def rename_session(session_id: str, title: str) -> bool:
    cleaned = title.strip()[:120]
    if not cleaned:
        return False
    with _lock:
        data = _load_all()
        if session_id not in data:
            return False
        data[session_id]["title"] = cleaned
        data[session_id]["updated_at"] = datetime.now().isoformat(timespec="seconds")
        _save_all(data)
        return True


def delete_session(session_id: str) -> bool:
    with _lock:
        data = _load_all()
        if session_id not in data:
            return False
        del data[session_id]
        _save_all(data)
        return True
