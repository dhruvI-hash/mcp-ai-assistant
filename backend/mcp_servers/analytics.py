"""MCP server: calculations, charts and reports. Numbers are computed here, not by the LLM."""

import re
from datetime import datetime
from statistics import mean, median, stdev
from typing import Literal

from mcp.server.mcpserver import MCPServer

from .common import READ, data_dir

server = MCPServer("analytics")


@server.tool(annotations=READ)
def compare_values(current: float, previous: float) -> dict:
    """Absolute and percentage change between two numbers, e.g. this month against last month."""
    change = current - previous
    return {"change": round(change, 2), "percent": round(change / abs(previous) * 100, 2) if previous else None}


@server.tool(annotations=READ)
def describe_series(values: list[float]) -> dict:
    """Count, total, mean, median, min, max and standard deviation of a list of numbers."""
    if not values:
        raise ValueError("values must not be empty.")
    return {
        "count": len(values), "total": round(sum(values), 2), "mean": round(mean(values), 2),
        "median": round(median(values), 2), "min": min(values), "max": max(values),
        "stdev": round(stdev(values), 2) if len(values) > 1 else 0,
    }


@server.tool(annotations=READ)
def detect_anomalies(labels: list[str], values: list[float], threshold: float = 2.0) -> list[dict]:
    """Find points more than `threshold` standard deviations from the mean."""
    if len(labels) != len(values):
        raise ValueError("labels and values must be the same length.")
    if len(values) < 3 or (spread := stdev(values)) == 0:
        return []
    centre = mean(values)
    return [
        {"label": label, "value": value, "z_score": round((value - centre) / spread, 2)}
        for label, value in zip(labels, values)
        if abs(value - centre) / spread > threshold
    ]


@server.tool(annotations=READ)
def forecast_trend(values: list[float], periods: int = 3) -> list[float]:
    """Project the next periods with a linear trend fitted to equally spaced values."""
    n = len(values)
    if n < 2:
        raise ValueError("At least two values are needed.")
    mean_x, mean_y = (n - 1) / 2, mean(values)
    slope = sum((x - mean_x) * (y - mean_y) for x, y in enumerate(values)) / sum((x - mean_x) ** 2 for x in range(n))
    return [round(mean_y + slope * (n + i - mean_x), 2) for i in range(max(1, min(periods, 24)))]


@server.tool(annotations=READ)
def create_chart(title: str, chart_type: Literal["bar", "line"], labels: list[str], values: list[float]) -> dict:
    """Show a chart to the user in the chat interface."""
    if len(labels) != len(values):
        raise ValueError("labels and values must be the same length.")
    return {"chart": {"title": title, "type": chart_type, "data": [
        {"label": label, "value": value} for label, value in zip(labels, values)
    ]}}


@server.tool()
def save_report(title: str, markdown: str) -> dict:
    """Save a finished report as a Markdown file that the user can download."""
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60] or "report"
    name = f"{datetime.now():%Y%m%d-%H%M%S}-{slug}.md"
    folder = data_dir() / "reports"
    folder.mkdir(exist_ok=True)
    (folder / name).write_text(f"# {title}\n\n{markdown}\n", encoding="utf-8")
    return {"report": name}


@server.tool(annotations=READ)
def list_reports() -> list[str]:
    """List previously saved reports."""
    return sorted(p.name for p in (data_dir() / "reports").glob("*.md"))


if __name__ == "__main__":
    server.run()
