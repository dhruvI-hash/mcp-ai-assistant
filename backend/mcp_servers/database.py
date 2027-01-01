"""MCP server: read-only access to the sales database (SQLite demo or PostgreSQL)."""

import re
from datetime import date
from typing import Literal

from mcp.server.mcpserver import MCPServer
from sqlalchemy import create_engine, func, inspect, select, text

from .common import READ, database_url, sales, seed_demo_sales

server = MCPServer("database")
MAX_ROWS = 200


def _engine():
    seed_demo_sales()
    return create_engine(database_url())


def _clean_query(query: str) -> str:
    query = query.strip().rstrip(";").strip()
    if ";" in query:
        raise ValueError("Only a single statement is allowed.")
    if not re.match(r"(?is)^(select|with)\b", query):
        raise ValueError("Only SELECT queries are allowed.")
    return query


@server.tool(annotations=READ)
def list_tables() -> list[str]:
    """List the tables in the company database."""
    return inspect(_engine()).get_table_names()


@server.tool(annotations=READ)
def describe_table(table: str) -> list[dict]:
    """Show the column names and types of one table."""
    return [{"column": c["name"], "type": str(c["type"])} for c in inspect(_engine()).get_columns(table)]


@server.tool(annotations=READ)
def run_sql_query(query: str) -> dict:
    """Run one read-only SELECT query. Returns at most 200 rows."""
    query = _clean_query(query)
    engine = _engine()
    with engine.connect() as conn:
        # Enforced by the database itself, so a write hidden inside a WITH clause also fails.
        if engine.dialect.name == "sqlite":
            conn.exec_driver_sql("PRAGMA query_only = ON")
        elif engine.dialect.name == "postgresql":
            conn.exec_driver_sql("SET TRANSACTION READ ONLY")
        result = conn.execute(text(query))
        rows = [dict(r._mapping) for r in result.fetchmany(MAX_ROWS + 1)]
    return {"rows": rows[:MAX_ROWS], "truncated": len(rows) > MAX_ROWS}


@server.tool(annotations=READ)
def get_sales_summary(
    start_date: date, end_date: date, group_by: Literal["product", "region", "customer", "day"] = "product"
) -> dict:
    """Total revenue, units and order count between two dates (inclusive), broken down by one dimension."""
    column = sales.c.sale_date if group_by == "day" else sales.c[group_by]
    in_range = sales.c.sale_date.between(start_date, end_date)
    measures = (
        func.coalesce(func.sum(sales.c.revenue), 0).label("revenue"),
        func.coalesce(func.sum(sales.c.quantity), 0).label("units"),
        func.count().label("orders"),
    )
    order = column if group_by == "day" else func.sum(sales.c.revenue).desc()
    with _engine().connect() as conn:
        totals = dict(conn.execute(select(*measures).where(in_range)).one()._mapping)
        groups = conn.execute(
            select(column.label(group_by), *measures).where(in_range).group_by(column).order_by(order)
        )
        breakdown = [dict(r._mapping) for r in groups]
    for row in [totals, *breakdown]:
        row["revenue"] = round(float(row["revenue"]), 2)
        if "day" in row:
            row["day"] = str(row["day"])
    return {"start_date": str(start_date), "end_date": str(end_date), "totals": totals, "breakdown": breakdown}


if __name__ == "__main__":
    server.run()
