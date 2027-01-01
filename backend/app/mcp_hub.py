"""Connects to every configured MCP server, discovers its tools and routes calls to them."""

import json
import logging
import os
import sys
from contextlib import AsyncExitStack
from dataclasses import dataclass
from pathlib import Path

from dotenv import dotenv_values
from mcp import Client, StdioServerParameters

log = logging.getLogger(__name__)
BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent


@dataclass
class ToolInfo:
    server: str
    name: str
    description: str
    schema: dict
    read_only: bool

    @property
    def full_name(self) -> str:
        return f"{self.server}__{self.name}"


def server_parameters(spec: dict) -> StdioServerParameters:
    """A spec is either {"module": ...} for a bundled server or {"command", "args"} for any other."""
    env = {k: v for k, v in dotenv_values(ROOT / ".env").items() if v}
    env.update(os.environ)
    for key in ("OPENAI_API_KEY", "GROQ_API_KEY"):  # tool servers never need the LLM keys
        env.pop(key, None)
    env.update(spec.get("env", {}))
    if "module" in spec:
        return StdioServerParameters(command=sys.executable, args=["-m", spec["module"]], env=env, cwd=str(BACKEND))
    return StdioServerParameters(command=spec["command"], args=spec.get("args", []), env=env, cwd=str(ROOT))


class MCPHub:
    def __init__(self, config_path: Path = ROOT / "mcp_servers.json"):
        self.config_path = config_path
        self.tools: dict[str, ToolInfo] = {}
        self.servers: dict[str, str] = {}  # name -> "connected" or an error message
        self._clients: dict[str, Client] = {}
        self._stack = AsyncExitStack()

    async def __aenter__(self):
        config = json.loads(self.config_path.read_text(encoding="utf-8"))
        for name, spec in config.items():
            try:
                client = await self._stack.enter_async_context(Client(server_parameters(spec)))
                cursor = None
                while True:
                    page = await client.list_tools(cursor=cursor)
                    for tool in page.tools:
                        info = ToolInfo(
                            server=name,
                            name=tool.name,
                            description=tool.description or "",
                            schema=tool.input_schema,
                            read_only=bool(tool.annotations and tool.annotations.read_only_hint),
                        )
                        self.tools[info.full_name] = info
                    if not (cursor := page.next_cursor):
                        break
                self._clients[name] = client
                self.servers[name] = "connected"
            except Exception as exc:  # one broken server must not take down the others
                log.exception("Could not connect to MCP server %s", name)
                self.servers[name] = f"error: {exc}"
        return self

    async def __aexit__(self, *exc):
        await self._stack.aclose()

    async def call(self, full_name: str, arguments: dict) -> tuple[bool, object]:
        """Run a tool. Returns (ok, result); failures are returned so the model can recover."""
        tool = self.tools.get(full_name)
        if tool is None:
            return False, f"Unknown tool: {full_name}"
        try:
            result = await self._clients[tool.server].call_tool(tool.name, arguments, read_timeout_seconds=60)
        except Exception as exc:
            return False, str(exc)
        text = "\n".join(getattr(block, "text", "") for block in result.content)
        if result.is_error:
            return False, text
        data = result.structured_content
        if data is None:
            try:
                return True, json.loads(text)
            except json.JSONDecodeError:
                return True, text
        # The SDK wraps non-object return values as {"result": ...}.
        return True, data["result"] if set(data) == {"result"} else data
