"""Shared settings for the MCP servers, plus deterministic demo data."""

import os
import random
from datetime import date, timedelta
from pathlib import Path

from mcp.types import ToolAnnotations
from sqlalchemy import Column, Date, Float, Integer, MetaData, String, Table, create_engine, inspect

READ = ToolAnnotations(read_only_hint=True)
WRITE = ToolAnnotations(read_only_hint=False)

PRODUCTS = {"Analytics Pro": 1200.0, "Data Sync": 450.0, "Insight API": 800.0, "Support Plan": 300.0}
REGIONS = ["North America", "Europe", "Asia Pacific", "Latin America"]
CUSTOMERS = [
    "Acme Corp", "Globex", "Initech", "Umbrella Health", "Stark Logistics", "Wayne Retail",
    "Hooli", "Vandelay Imports", "Soylent Foods", "Wonka Labs", "Cyberdyne", "Tyrell Systems",
]


def data_dir() -> Path:
    path = Path(os.getenv("DATA_DIR") or Path(__file__).resolve().parents[1] / "data")
    path.mkdir(parents=True, exist_ok=True)
    return path


def database_url() -> str:
    return os.getenv("DATABASE_URL") or f"sqlite:///{(data_dir() / 'company.db').as_posix()}"


metadata = MetaData()
sales = Table(
    "sales", metadata,
    Column("id", Integer, primary_key=True),
    Column("sale_date", Date, nullable=False),
    Column("customer", String(80), nullable=False),
    Column("product", String(80), nullable=False),
    Column("region", String(40), nullable=False),
    Column("quantity", Integer, nullable=False),
    Column("revenue", Float, nullable=False),
)


def seed_demo_sales(today: date | None = None) -> None:
    """Create roughly 14 months of sales ending today. Does nothing for a real database."""
    if os.getenv("DATABASE_URL"):
        return
    engine = create_engine(database_url())
    if inspect(engine).has_table("sales"):
        return
    metadata.create_all(engine)
    today = today or date.today()
    rng = random.Random(42)
    rows = []
    for offset in range(430, -1, -1):
        day = today - timedelta(days=offset)
        growth = 1 + (430 - offset) / 900
        for _ in range(rng.randint(1, 5)):
            product = rng.choice(list(PRODUCTS))
            quantity = rng.randint(1, 6)
            rows.append({
                "sale_date": day,
                "customer": rng.choice(CUSTOMERS),
                "product": product,
                "region": rng.choices(REGIONS, weights=[4, 3, 2, 1])[0],
                "quantity": quantity,
                "revenue": round(PRODUCTS[product] * quantity * growth * rng.uniform(0.85, 1.15), 2),
            })
    with engine.begin() as conn:
        conn.execute(sales.insert(), rows)
