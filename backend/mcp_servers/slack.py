"""MCP server: Slack. A local demo workspace by default, the real Slack API when SLACK_BOT_TOKEN is set."""

import json
import os
from datetime import datetime

import httpx2
from mcp.server.mcpserver import MCPServer

from .common import READ, WRITE, data_dir

server = MCPServer("slack")


def _api(method: str, **params):
    response = httpx2.post(
        f"https://slack.com/api/{method}",
        headers={"Authorization": f"Bearer {os.environ['SLACK_BOT_TOKEN']}"},
        data=params,
        timeout=20,
    )
    body = response.json()
    if not body.get("ok"):
        raise ValueError(f"Slack error: {body.get('error')}")
    return body


def _load() -> dict:
    path = data_dir() / "slack.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return {
        "sales": [{"user": "Priya", "text": "Europe pipeline is looking strong this month.", "time": ""}],
        "leadership": [{"user": "Marcus", "text": "Please share the monthly sales report when ready.", "time": ""}],
        "general": [],
    }


def _channel_id(channel: str) -> str:
    for item in _api("conversations.list", limit=200)["channels"]:
        if item["name"] == channel:
            return item["id"]
    raise ValueError(f"No channel named {channel!r}.")


@server.tool(annotations=READ)
def list_channels() -> list[str]:
    """List Slack channel names."""
    if os.getenv("SLACK_BOT_TOKEN"):
        return [c["name"] for c in _api("conversations.list", limit=200)["channels"]]
    return list(_load())


@server.tool(annotations=READ)
def read_messages(channel: str, limit: int = 20) -> list[dict]:
    """Read the most recent messages in a channel."""
    channel = channel.lstrip("#")
    limit = max(1, min(limit, 100))
    if os.getenv("SLACK_BOT_TOKEN"):
        history = _api("conversations.history", channel=_channel_id(channel), limit=limit)
        return [{"user": m.get("user"), "text": m.get("text")} for m in history["messages"]]
    workspace = _load()
    if channel not in workspace:
        raise ValueError(f"No channel named {channel!r}.")
    return workspace[channel][-limit:]


@server.tool(annotations=WRITE)
def send_message(channel: str, text: str) -> str:
    """Post a message to a Slack channel."""
    channel = channel.lstrip("#")
    if os.getenv("SLACK_BOT_TOKEN"):
        _api("chat.postMessage", channel=channel, text=text)
    else:
        workspace = _load()
        if channel not in workspace:
            raise ValueError(f"No channel named {channel!r}.")
        workspace[channel].append(
            {"user": "AI Assistant", "text": text, "time": datetime.now().isoformat(timespec="seconds")}
        )
        (data_dir() / "slack.json").write_text(json.dumps(workspace, indent=2), encoding="utf-8")
    return f"Message sent to #{channel}."


if __name__ == "__main__":
    server.run()
