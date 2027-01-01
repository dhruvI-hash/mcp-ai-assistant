"""Data for the dashboard page. It goes through the same MCP tools as the assistant, without using the LLM."""

import asyncio
from datetime import date, timedelta


def month_start(day: date, months_back: int = 0) -> date:
    index = day.year * 12 + day.month - 1 - months_back
    return date(index // 12, index % 12 + 1, 1)


def _period_label(start: date, end: date, months: int) -> str:
    if months == 1:
        return f"{start:%B %Y}"
    return f"{start:%b %Y} – {end:%b %Y}"


async def build_dashboard(hub, today: date | None = None, months: int = 1) -> dict:
    today = today or date.today()
    months = max(1, min(int(months or 1), 12))
    start = month_start(today, months)
    end = month_start(today) - timedelta(days=1)
    prev_start = month_start(today, months * 2)
    prev_end = start - timedelta(days=1)
    errors: list[str] = []

    async def call(tool: str, **arguments):
        ok, result = await hub.call(tool, arguments)
        if not ok:
            errors.append(f"{tool.replace('__', ' / ')}: {result}")
            return None
        return result

    def sales(first: date, last: date, group_by: str):
        return call("database__get_sales_summary", start_date=str(first), end_date=str(last), group_by=group_by)

    # Run one query first: on a fresh install it creates the demo data, which must not happen twice at once.
    regions = await sales(start, end, "region")
    previous, products, customers, daily, pipeline, crm_customers, crm_deals, targets_sheet, *channels = await asyncio.gather(
        sales(prev_start, prev_end, "region"),
        sales(start, end, "product"),
        sales(start, end, "customer"),
        sales(month_start(today, 12), end, "day"),
        call("crm__get_pipeline_summary"),
        call("crm__search_customers", query=""),
        call("crm__list_deals", stage="all"),
        call("sheets__read_sheet", sheet="sales_targets"),
        *(call("slack__read_messages", channel=name, limit=5) for name in ("leadership", "sales", "general")),
    )

    def breakdown(summary, key, limit=None):
        rows = summary["breakdown"] if summary else []
        return [{"label": r[key], "value": r["revenue"]} for r in rows[:limit]]

    def kpis(summary):
        totals = summary["totals"] if summary else {"revenue": 0, "orders": 0, "units": 0}
        orders = totals["orders"]
        return {**totals, "average_order": round(totals["revenue"] / orders, 2) if orders else 0}

    month_buckets: dict[str, float] = {}
    for row in daily["breakdown"] if daily else []:
        month_buckets[row["day"][:7]] = month_buckets.get(row["day"][:7], 0) + row["revenue"]

    # Map actual regional revenue against sales_targets sheet (scaled by selected month count).
    actual_by_region = {r["region"]: r["revenue"] for r in (regions["breakdown"] if regions else [])}
    targets = []
    if targets_sheet and len(targets_sheet) > 1:
        for row in targets_sheet[1:]:
            if len(row) >= 2:
                try:
                    label = str(row[0]).strip()
                    target = float(row[1]) * months
                    actual = float(actual_by_region.get(label, 0))
                    attainment = round((actual / target) * 100, 1) if target > 0 else 0
                    targets.append({
                        "label": label,
                        "actual": round(actual, 2),
                        "target": round(target, 2),
                        "attainment": attainment,
                    })
                except (ValueError, TypeError):
                    continue

    open_stages = {"prospecting", "proposal", "negotiation"}
    at_risk_names = {c["name"] for c in (crm_customers or []) if c.get("health") == "at_risk"}
    open_deals = [d for d in (crm_deals or []) if d.get("stage") in open_stages]
    at_risk_deals = [d for d in open_deals if d.get("customer") in at_risk_names]

    return {
        "period": _period_label(start, end, months),
        "months": months,
        "current": kpis(regions),
        "previous": kpis(previous),
        "trend": [
            {"label": f"{date.fromisoformat(month + '-01'):%b %y}", "value": round(value, 2)}
            for month, value in sorted(month_buckets.items())
        ],
        "regions": breakdown(regions, "region"),
        "products": breakdown(products, "product"),
        "customers": breakdown(customers, "customer", 6),
        "targets": targets,
        "pipeline": [
            {"label": row["stage"].title(), "value": row["amount"], "deals": row["deals"]}
            for row in pipeline or []
        ],
        "crm_summary": {
            "total_customers": len(crm_customers or []),
            "at_risk_customers": len(at_risk_names),
            "open_deals": len(open_deals),
            "open_pipeline_value": sum(d.get("amount", 0) for d in open_deals),
            "at_risk_deal_value": sum(d.get("amount", 0) for d in at_risk_deals),
            "at_risk_deal_count": len(at_risk_deals),
        },
        "messages": [
            {
                "channel": name,
                "user": message.get("user"),
                "text": message.get("text"),
                "time": message.get("time", ""),
            }
            for name, messages in zip(("leadership", "sales", "general"), channels)
            for message in reversed(messages or [])
        ],
        "errors": errors,
    }
