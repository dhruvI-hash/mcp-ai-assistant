import asyncio
import json

from fastapi.testclient import TestClient

from app.agent import Agent
from app.llm import GroqLLM, to_chat_messages
from app.main import create_app
from app.mcp_hub import MCPHub

from .conftest import FakeLLM


def with_hub(test):
    async def run():
        async with MCPHub() as hub:
            await test(hub)

    asyncio.run(run())


def test_discovers_tools_from_every_server():
    async def check(hub):
        assert set(hub.servers.values()) == {"connected"}
        assert len(hub.tools) >= 15
        assert hub.tools["database__run_sql_query"].read_only
        assert not hub.tools["slack__send_message"].read_only

    with_hub(check)


def test_sales_summary_and_read_only_sql():
    async def check(hub):
        ok, summary = await hub.call("database__get_sales_summary",
                                     {"start_date": "2000-01-01", "end_date": "2100-01-01"})
        assert ok and summary["totals"]["orders"] > 500
        assert round(sum(r["revenue"] for r in summary["breakdown"])) == round(summary["totals"]["revenue"])
        for query in ("DELETE FROM sales", "SELECT 1; DROP TABLE sales",
                      "WITH x AS (SELECT 1) DELETE FROM sales"):
            ok, _ = await hub.call("database__run_sql_query", {"query": query})
            assert not ok, query
        ok, rows = await hub.call("database__run_sql_query", {"query": "SELECT COUNT(*) AS n FROM sales"})
        assert ok and rows["rows"][0]["n"] == summary["totals"]["orders"]

    with_hub(check)


def test_sheet_names_cannot_escape_the_folder():
    async def check(hub):
        ok, _ = await hub.call("sheets__write_sheet", {"sheet": "../evil", "rows": [["a"]]})
        assert not ok

    with_hub(check)


def test_write_tools_wait_for_approval():
    async def check(hub):
        send = [("slack__send_message", {"channel": "general", "text": "hello"})]
        for approved in (False, True):
            agent = Agent(FakeLLM(send, "Done."), hub)
            events = []
            async for event in agent.run("s", "post hello"):
                events.append(event)
                if event["type"] == "approval":
                    assert agent.resolve_approval(event["approval_id"], approved)
            assert next(e for e in events if e["type"] == "tool_end")["ok"] is approved
            _, messages = await hub.call("slack__read_messages", {"channel": "general"})
            assert any(m["text"] == "hello" for m in messages) is approved

    with_hub(check)


def test_chat_endpoint_streams_events_and_keeps_history():
    llm = FakeLLM(
        [("analytics__create_chart", {"title": "T", "chart_type": "bar", "labels": ["a"], "values": [1]}),
         ("analytics__save_report", {"title": "Monthly sales", "markdown": "Good."}),
         ("nope__missing", {})],
        "Report ready.",
        "You asked before.",
    )
    with TestClient(create_app(llm=llm)) as client:
        def chat(message, session_id=None):
            response = client.post("/api/chat", json={"message": message, "session_id": session_id})
            return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]

        events = chat("make a report")
        results = [e for e in events if e["type"] == "tool_end"]
        assert [r["ok"] for r in results] == [True, True, False]
        assert results[0]["result"]["chart"]["data"] == [{"label": "a", "value": 1.0}]
        assert events[-1] == {"type": "done"}
        report = client.get(f"/api/reports/{results[1]['result']['report']}")
        assert report.text.startswith("# Monthly sales")
        assert client.get("/api/reports/..%2F..%2Fcompany.db").status_code == 404

        chat("what did I ask?", events[0]["session_id"])
        assert llm.inputs[-1][0] == {"role": "user", "content": "make a report"}

        assert len(client.get("/api/status").json()["servers"]) == 5


def test_history_is_translated_for_groq():
    call = {"type": "function_call", "call_id": "c1", "name": "a__b", "arguments": "{}"}
    messages = to_chat_messages("sys", [
        {"role": "user", "content": "old"}, call,
        {"type": "function_call_output", "call_id": "c1", "output": "x" * 2000},
        {"role": "user", "content": "new"},
    ])
    assert [m["role"] for m in messages] == ["system", "user", "assistant", "tool", "user"]
    assert messages[2]["tool_calls"][0]["id"] == "c1"
    assert len(messages[3]["content"]) < 500
    assert GroqLLM("k", "gpt-oss-120b").model == "openai/gpt-oss-120b"


def test_dashboard_and_report_list():
    with TestClient(create_app(llm=FakeLLM())) as client:
        data = client.get("/api/dashboard").json()
        assert data["errors"] == []
        assert len(data["trend"]) == 12 and len(data["regions"]) == 4 and len(data["pipeline"]) == 5
        assert round(sum(r["value"] for r in data["regions"])) == round(data["current"]["revenue"])
        assert data["trend"][-1]["value"] == data["current"]["revenue"]
        assert len(data["targets"]) == 4
        assert data["crm_summary"]["total_customers"] == 12
        q_data = client.get("/api/dashboard?months=3").json()
        assert q_data["months"] == 3 and q_data["errors"] == []
        assert isinstance(client.get("/api/reports").json(), list)
        assert len(client.get("/api/status").json()["integrations"]) == 4


def test_new_api_endpoints_sessions_playground_workspace_and_settings():
    llm = FakeLLM("Hello back!")
    with TestClient(create_app(llm=llm)) as client:
        # Settings toggle
        st = client.post("/api/settings", json={"require_approval": False}).json()
        assert st["require_approval"] is False
        st = client.post("/api/settings", json={"require_approval": True}).json()
        assert st["require_approval"] is True

        # Tool playground
        res = client.post("/api/tools/crm__get_pipeline_summary/call", json={"arguments": {}}).json()
        assert res["ok"] is True and len(res["result"]) == 5 and res["duration_ms"] >= 0
        assert client.post("/api/tools/nope__missing/call", json={"arguments": {}}).status_code == 404

        # Workspace endpoints
        assert len(client.get("/api/workspace/crm").json()["customers"]) == 12
        assert len(client.get("/api/workspace/sheets").json()["sheets"]) >= 1
        assert len(client.get("/api/workspace/slack").json()["channels"]) >= 2
        assert len(client.get("/api/workspace/database").json()["tables"]) >= 1

        # Session persistence, rename, delete
        response = client.post("/api/chat", json={"message": "Persist this chat"})
        events = [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]
        sid = events[0]["session_id"]
        sessions = client.get("/api/sessions").json()
        assert any(s["id"] == sid for s in sessions)
        assert client.patch(f"/api/sessions/{sid}", json={"title": "Renamed demo"}).status_code == 200
        assert client.get(f"/api/sessions/{sid}").json()["title"] == "Renamed demo"
        assert client.delete(f"/api/sessions/{sid}").status_code == 200
        assert client.get(f"/api/sessions/{sid}").status_code == 404

        # Report delete guard (traversal blocked by router/static mount, missing file returns 404)
        assert client.delete("/api/reports/..%2F..%2Fcompany.db").status_code in (404, 405)
        assert client.delete("/api/reports/does-not-exist.md").status_code == 404
        ok, saved = client.post(
            "/api/tools/analytics__save_report/call",
            json={"arguments": {"title": "Temp Delete Test", "markdown": "Disposable."}},
        ).json()["result"], True
        report_name = ok["report"]
        assert client.get(f"/api/reports/{report_name}").status_code == 200
        assert client.delete(f"/api/reports/{report_name}").status_code == 200
        assert client.get(f"/api/reports/{report_name}").status_code == 404

