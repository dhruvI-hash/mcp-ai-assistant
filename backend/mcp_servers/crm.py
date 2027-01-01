"""MCP server: CRM customers and deals (demo data). Swap these functions for HubSpot or Salesforce calls."""

import random
from datetime import date, timedelta
from typing import Literal

from mcp.server.mcpserver import MCPServer

from .common import CUSTOMERS, PRODUCTS, READ, REGIONS

server = MCPServer("crm")
STAGES = ["prospecting", "proposal", "negotiation", "won", "lost"]


def _customers() -> list[dict]:
    rng = random.Random(7)
    return [
        {
            "name": name,
            "industry": rng.choice(["SaaS", "Retail", "Healthcare", "Logistics", "Manufacturing"]),
            "region": rng.choice(REGIONS),
            "tier": rng.choice(["Enterprise", "Mid-market", "SMB"]),
            "owner": rng.choice(["Priya", "Marcus", "Lena", "Diego"]),
            "health": rng.choice(["healthy", "healthy", "at_risk"]),
        }
        for name in CUSTOMERS
    ]


def _deals() -> list[dict]:
    rng = random.Random(11)
    return [
        {
            "id": f"D-{100 + i}",
            "customer": rng.choice(CUSTOMERS),
            "product": rng.choice(list(PRODUCTS)),
            "stage": rng.choice(STAGES),
            "amount": rng.randrange(5_000, 90_000, 500),
            "expected_close": str(date.today() + timedelta(days=rng.randint(-60, 90))),
        }
        for i in range(30)
    ]


@server.tool(annotations=READ)
def search_customers(query: str = "") -> list[dict]:
    """Find CRM customers by name, industry, region or tier. An empty query lists all of them."""
    q = query.lower()
    return [c for c in _customers() if not q or any(q in str(v).lower() for v in c.values())]


@server.tool(annotations=READ)
def get_customer(name: str) -> dict:
    """Full CRM record for one customer, including its deals."""
    for customer in _customers():
        if customer["name"].lower() == name.lower():
            return {**customer, "deals": [d for d in _deals() if d["customer"] == customer["name"]]}
    raise ValueError(f"No customer named {name!r}.")


@server.tool(annotations=READ)
def list_deals(stage: Literal["all", "prospecting", "proposal", "negotiation", "won", "lost"] = "all") -> list[dict]:
    """List sales deals, optionally filtered by pipeline stage."""
    return [d for d in _deals() if stage in ("all", d["stage"])]


@server.tool(annotations=READ)
def get_pipeline_summary() -> list[dict]:
    """Deal count and total value for each pipeline stage."""
    return [
        {
            "stage": stage,
            "deals": sum(d["stage"] == stage for d in _deals()),
            "amount": sum(d["amount"] for d in _deals() if d["stage"] == stage),
        }
        for stage in STAGES
    ]


if __name__ == "__main__":
    server.run()
