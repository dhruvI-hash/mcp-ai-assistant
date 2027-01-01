import { useEffect, useState } from "react";
import { Dashboard, getDashboard } from "../api";
import Chart, { compact, full, money } from "../components/Chart";
import Icon from "../components/Icon";

const RANGES = [
  { months: 1, label: "1M" },
  { months: 3, label: "3M" },
  { months: 6, label: "6M" },
  { months: 12, label: "12M" },
];

function Kpi({
  label,
  value,
  previous,
  money: isMoney,
  icon,
  subText,
  tone,
}: {
  label: string;
  value: number;
  previous?: number;
  money?: boolean;
  icon: string;
  subText?: string;
  tone?: "warn" | "accent";
}) {
  const change = previous ? ((value - previous) / previous) * 100 : null;
  const format = (n: number) => (isMoney ? "$" + compact.format(n) : full.format(n));
  return (
    <div className="card kpi">
      <div className="kpi-top">
        <span>{label}</span>
        <span className={`step-icon ${tone === "warn" ? "srv-slack" : "srv-analytics"}`} style={{ width: 26, height: 26 }}>
          <Icon name={icon} size={14} />
        </span>
      </div>
      <strong>{format(value)}</strong>
      {change !== null ? (
        <em className={change >= 0 ? "up" : "down"}>
          <Icon name={change >= 0 ? "up" : "down"} size={13} />
          {change >= 0 ? "+" : ""}
          {change.toFixed(1)}% <span className="sub">vs {format(previous!)}</span>
        </em>
      ) : subText ? (
        <em style={{ color: tone === "warn" ? "var(--warn)" : "var(--muted)", fontWeight: 500 }}>
          <span>{subText}</span>
        </em>
      ) : null}
    </div>
  );
}

export default function DashboardView({ ask }: { ask: (prompt: string) => void }) {
  const [months, setMonths] = useState(1);
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  function load(m = months) {
    setLoading(true);
    setError("");
    getDashboard(m)
      .then(setData, (e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load(months);
  }, [months]);

  return (
    <div className="scroll">
      <div className="page">
        <header className="page-header">
          <div>
            <h2>Executive Dashboard</h2>
            <p>
              {data
                ? `${data.period} · Live data pulled across Database, CRM, Sheets & Slack via MCP`
                : "Querying live MCP servers…"}
            </p>
          </div>
          <div className="actions">
            <div className="segmented" role="group" aria-label="Timeframe">
              {RANGES.map((r) => (
                <button
                  key={r.months}
                  type="button"
                  className={months === r.months ? "active" : ""}
                  onClick={() => setMonths(r.months)}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => load(months)} disabled={loading}>
              <Icon name="refresh" size={15} /> Refresh
            </button>
            <button
              type="button"
              className="primary"
              onClick={() =>
                ask(
                  months === 1
                    ? "Analyze last month's sales and create a report"
                    : `Analyze the last ${months} months of sales, compare with targets, and create a report`,
                )
              }
            >
              <Icon name="spark" size={15} /> Ask AI report
            </button>
          </div>
        </header>

        {error && (
          <p className="alert">
            <Icon name="alert" size={16} /> <span>{error}</span>
          </p>
        )}
        {data?.errors.map((e) => (
          <p key={e} className="alert warn">
            <Icon name="alert" size={16} /> <span>{e}</span>
          </p>
        ))}

        {!data && loading && (
          <div className="kpis six">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="card skeleton" />
            ))}
          </div>
        )}

        {data && (
          <>
            <div className="kpis six">
              <Kpi label="Revenue" value={data.current.revenue} previous={data.previous.revenue} money icon="analytics" />
              <Kpi label="Orders" value={data.current.orders} previous={data.previous.orders} icon="bar" />
              <Kpi label="Units sold" value={data.current.units} previous={data.previous.units} icon="layers" />
              <Kpi
                label="Avg order value"
                value={data.current.average_order}
                previous={data.previous.average_order}
                money
                icon="bolt"
              />
              {data.crm_summary && (
                <>
                  <Kpi
                    label="Open pipeline"
                    value={data.crm_summary.open_pipeline_value}
                    money
                    icon="crm"
                    subText={`${data.crm_summary.open_deals} active deals`}
                  />
                  <Kpi
                    label="At-risk deal value"
                    value={data.crm_summary.at_risk_deal_value}
                    money
                    icon="alert"
                    tone="warn"
                    subText={`${data.crm_summary.at_risk_deal_count} deals · ${data.crm_summary.at_risk_customers} accounts`}
                  />
                </>
              )}
            </div>

            <Chart title="Revenue trend" subtitle="Last 12 full months (USD)" type="line" data={data.trend} currency />

            {data.targets && data.targets.length > 0 && (
              <section className="card" style={{ marginTop: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <strong style={{ fontSize: 14.5, fontFamily: "var(--font-display)", display: "flex", alignItems: "center", gap: 7 }}>
                      <Icon name="target" size={16} /> Regional Target Attainment
                    </strong>
                    <span className="muted" style={{ fontSize: 12 }}>
                      Database actuals vs <code style={{ fontSize: 11 }}>sales_targets</code> spreadsheet ({data.months}M scaled)
                    </span>
                  </div>
                  <button
                    type="button"
                    className="sm"
                    onClick={() => ask("How did last month compare with our sales targets by region? Give recommendations.")}
                  >
                    <Icon name="spark" size={13} /> Analyze gaps
                  </button>
                </div>
                <div className="targets-grid">
                  {data.targets.map((t) => {
                    const status = t.attainment >= 100 ? "hit" : t.attainment >= 75 ? "near" : "low";
                    return (
                      <div key={t.label} className="target-row">
                        <div className="target-head">
                          <span style={{ fontWeight: 500 }}>{t.label}</span>
                          <div className="target-vals">
                            <strong>{money.format(t.actual)}</strong>
                            <span>/ {money.format(t.target)}</span>
                            <span className={`pill ${status === "hit" ? "good" : status === "near" ? "accent" : "warn"}`}>
                              {t.attainment.toFixed(1)}%
                            </span>
                          </div>
                        </div>
                        <div className="target-bar">
                          <i className={status} style={{ width: `${Math.min(Math.max(t.attainment, 2), 100)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            <div className="grid-2">
              <Chart title="Revenue by region" subtitle={data.period} type="ranked" data={data.regions} currency />
              <Chart title="Revenue by product" subtitle={data.period} type="ranked" data={data.products} currency />
              <Chart title="Top customers" subtitle={data.period} type="ranked" data={data.customers} currency />
              <Chart title="Deal pipeline by stage" subtitle="CRM total value (USD)" type="bar" data={data.pipeline} currency />
            </div>

            <section className="card" style={{ marginTop: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <strong style={{ fontSize: 14.5, fontFamily: "var(--font-display)", display: "flex", alignItems: "center", gap: 7 }}>
                  <Icon name="slack" size={16} /> Recent Slack activity
                </strong>
                <a className="button sm" href="#workspace">
                  <Icon name="external" size={13} /> Open Workspace
                </a>
              </div>
              <div className="feed-list">
                {data.messages.length === 0 && <p className="muted">No messages found.</p>}
                {data.messages.map((m, i) => (
                  <div key={i} className="feed-item">
                    <div className="feed-avatar">{(m.user || "?")[0].toUpperCase()}</div>
                    <div className="feed-content">
                      <div className="feed-meta">
                        <strong>{m.user}</strong>
                        <span className="pill srv-slack">#{m.channel}</span>
                        {m.time && <time>{new Date(m.time).toLocaleString()}</time>}
                      </div>
                      <p>{m.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
