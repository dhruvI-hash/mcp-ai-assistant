import { useEffect, useState } from "react";
import {
  WorkspaceCRM,
  WorkspaceDbTable,
  WorkspaceSheet,
  WorkspaceSlackChannel,
  callTool,
  getWorkspaceCRM,
  getWorkspaceDatabase,
  getWorkspaceSheets,
  getWorkspaceSlack,
  postSlackMessage,
} from "../api";
import { money } from "../components/Chart";
import Icon from "../components/Icon";

type Tab = "database" | "crm" | "sheets" | "slack";

const SQL_PRESETS = [
  { label: "Top 10 customers", sql: "SELECT customer, COUNT(*) AS orders, ROUND(SUM(revenue), 2) AS total_revenue FROM sales GROUP BY customer ORDER BY total_revenue DESC LIMIT 10" },
  { label: "Revenue by region", sql: "SELECT region, SUM(quantity) AS units, ROUND(SUM(revenue), 2) AS revenue FROM sales GROUP BY region ORDER BY revenue DESC" },
  { label: "Product breakdown", sql: "SELECT product, COUNT(*) AS orders, ROUND(AVG(revenue), 2) AS avg_order, ROUND(SUM(revenue), 2) AS revenue FROM sales GROUP BY product ORDER BY revenue DESC" },
  { label: "Recent orders", sql: "SELECT sale_date, customer, product, region, quantity, revenue FROM sales ORDER BY sale_date DESC LIMIT 20" },
];

export default function WorkspaceView({
  ask,
  notify,
}: {
  ask: (prompt: string) => void;
  notify: (msg: string, bad?: boolean) => void;
}) {
  const [tab, setTab] = useState<Tab>("database");

  // Database state
  const [tables, setTables] = useState<WorkspaceDbTable[]>([]);
  const [sql, setSql] = useState(SQL_PRESETS[0].sql);
  const [sqlResult, setSqlResult] = useState<{ rows: Record<string, unknown>[]; truncated?: boolean; durationMs: number } | null>(null);
  const [sqlError, setSqlError] = useState("");
  const [sqlBusy, setSqlBusy] = useState(false);

  // CRM state
  const [crm, setCrm] = useState<WorkspaceCRM | null>(null);
  const [crmFilter, setCrmFilter] = useState<"all" | "healthy" | "at_risk">("all");
  const [dealStage, setDealStage] = useState("all");
  const [crmQuery, setCrmQuery] = useState("");

  // Sheets state
  const [sheets, setSheets] = useState<WorkspaceSheet[]>([]);
  const [activeSheet, setActiveSheet] = useState("");

  // Slack state
  const [channels, setChannels] = useState<WorkspaceSlackChannel[]>([]);
  const [activeChannel, setActiveChannel] = useState("leadership");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const [loading, setLoading] = useState(false);

  async function loadTab(t: Tab) {
    setLoading(true);
    try {
      if (t === "database") {
        const res = await getWorkspaceDatabase();
        setTables(res.tables);
      } else if (t === "crm") {
        setCrm(await getWorkspaceCRM());
      } else if (t === "sheets") {
        const res = await getWorkspaceSheets();
        setSheets(res.sheets);
        if (res.sheets.length && !activeSheet) setActiveSheet(res.sheets[0].name);
      } else if (t === "slack") {
        const res = await getWorkspaceSlack();
        setChannels(res.channels);
        if (res.channels.length && !res.channels.some((c) => c.name === activeChannel)) {
          setActiveChannel(res.channels[0].name);
        }
      }
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTab(tab);
  }, [tab]);

  async function runSql(query = sql) {
    setSqlBusy(true);
    setSqlError("");
    try {
      const res = await callTool("database__run_sql_query", { query });
      if (!res.ok) {
        setSqlError(String(res.result));
        setSqlResult(null);
      } else {
        const payload = res.result as { rows: Record<string, unknown>[]; truncated?: boolean };
        setSqlResult({ ...payload, durationMs: res.duration_ms });
      }
    } catch (e) {
      setSqlError((e as Error).message);
    } finally {
      setSqlBusy(false);
    }
  }

  async function sendSlack() {
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      await postSlackMessage(activeChannel, draft.trim());
      setDraft("");
      notify(`Posted message to #${activeChannel}`);
      const res = await getWorkspaceSlack();
      setChannels(res.channels);
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setSending(false);
    }
  }

  const currentSheet = sheets.find((s) => s.name === activeSheet) ?? sheets[0];
  const currentChannel = channels.find((c) => c.name === activeChannel) ?? channels[0];

  const filteredCustomers = (crm?.customers ?? []).filter((c) => {
    if (crmFilter !== "all" && c.health !== crmFilter) return false;
    const q = crmQuery.toLowerCase();
    return !q || `${c.name} ${c.industry} ${c.region} ${c.owner} ${c.tier}`.toLowerCase().includes(q);
  });

  const filteredDeals = (crm?.deals ?? []).filter((d) => dealStage === "all" || d.stage === dealStage);

  return (
    <div className="scroll">
      <div className="page">
        <header className="page-header">
          <div>
            <h2>Live Data Workspace</h2>
            <p>Browse and interact directly with every connected MCP data source.</p>
          </div>
          <div className="actions">
            <button type="button" onClick={() => loadTab(tab)} disabled={loading}>
              <Icon name="refresh" size={15} /> Refresh
            </button>
          </div>
        </header>

        <div className="tabs" role="tablist">
          {(
            [
              { id: "database", label: "Database", icon: "database" },
              { id: "crm", label: "CRM", icon: "crm" },
              { id: "sheets", label: "Sheets", icon: "sheets" },
              { id: "slack", label: "Slack", icon: "slack" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
            >
              <Icon name={item.icon} size={15} /> {item.label}
            </button>
          ))}
        </div>

        {/* DATABASE TAB */}
        {tab === "database" && (
          <div style={{ display: "grid", gap: 16 }}>
            <section className="card sql-editor">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <strong style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 14.5 }}>
                  <Icon name="terminal" size={16} /> Read-only SQL Runner
                </strong>
                <span className="pill good">PRAGMA query_only</span>
              </div>
              <div className="sql-presets">
                {SQL_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="sm"
                    onClick={() => {
                      setSql(p.sql);
                      runSql(p.sql);
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <textarea
                value={sql}
                onChange={(e) => setSql(e.target.value)}
                spellCheck={false}
                aria-label="SQL query"
              />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span className="muted" style={{ fontSize: 12 }}>
                  Executes directly via <code>database.run_sql_query</code> MCP tool (max 200 rows)
                </span>
                <button type="button" className="primary sm" onClick={() => runSql()} disabled={sqlBusy || !sql.trim()}>
                  <Icon name="play" size={13} /> {sqlBusy ? "Running…" : "Run query"}
                </button>
              </div>
              {sqlError && (
                <p className="alert">
                  <Icon name="alert" size={15} /> <span>{sqlError}</span>
                </p>
              )}
              {sqlResult && (
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, fontSize: 12 }}>
                    <span className="pill good">{sqlResult.rows.length} rows</span>
                    <span className="pill">{sqlResult.durationMs}ms</span>
                    {sqlResult.truncated && <span className="pill warn">Truncated at 200</span>}
                  </div>
                  {sqlResult.rows.length > 0 && (
                    <div className="table-wrap" style={{ maxHeight: 340 }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            {Object.keys(sqlResult.rows[0]).map((col) => (
                              <th key={col}>{col}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {sqlResult.rows.map((row, ri) => (
                            <tr key={ri}>
                              {Object.values(row).map((val, ci) => (
                                <td key={ci} className={typeof val === "number" ? "num" : ""}>
                                  {val === null || val === undefined ? "—" : String(val)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>

            {tables.map((t) => (
              <section key={t.name} className="card" style={{ display: "grid", gap: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="step-icon srv-database">
                      <Icon name="database" size={15} />
                    </span>
                    <strong className="mono">{t.name}</strong>
                    {t.row_count !== null && <span className="pill">{t.row_count.toLocaleString()} rows</span>}
                  </div>
                  <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                    {t.columns.map((c) => (
                      <span key={c.column} className="pill" style={{ fontFamily: "var(--font-mono)", fontWeight: 400 }}>
                        {c.column}: {c.type}
                      </span>
                    ))}
                  </div>
                </div>
                {t.rows.length > 0 && (
                  <div className="table-wrap" style={{ maxHeight: 320 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          {Object.keys(t.rows[0]).map((col) => (
                            <th key={col}>{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {t.rows.map((row, ri) => (
                          <tr key={ri}>
                            {Object.values(row).map((val, ci) => (
                              <td key={ci} className={typeof val === "number" ? "num" : ""}>
                                {String(val)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ))}
          </div>
        )}

        {/* CRM TAB */}
        {tab === "crm" && (
          <div style={{ display: "grid", gap: 16 }}>
            <section className="card" style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <strong style={{ fontSize: 15 }}>Customers ({filteredCustomers.length})</strong>
                <div className="actions">
                  <div className="search-box">
                    <Icon name="search" size={14} />
                    <input
                      type="search"
                      placeholder="Filter customers…"
                      value={crmQuery}
                      onChange={(e) => setCrmQuery(e.target.value)}
                    />
                  </div>
                  <div className="segmented">
                    {(["all", "healthy", "at_risk"] as const).map((h) => (
                      <button
                        key={h}
                        type="button"
                        className={crmFilter === h ? "active" : ""}
                        onClick={() => setCrmFilter(h)}
                      >
                        {h === "all" ? "All" : h === "at_risk" ? "At risk" : "Healthy"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Industry</th>
                      <th>Region</th>
                      <th>Tier</th>
                      <th>Owner</th>
                      <th>Health</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCustomers.map((c) => (
                      <tr key={c.name}>
                        <td style={{ fontWeight: 600 }}>{c.name}</td>
                        <td>{c.industry}</td>
                        <td>{c.region}</td>
                        <td>
                          <span className="pill">{c.tier}</span>
                        </td>
                        <td>{c.owner}</td>
                        <td>
                          <span className={`pill ${c.health === "healthy" ? "good" : "warn"}`}>
                            {c.health === "at_risk" ? "At risk" : "Healthy"}
                          </span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            className="sm"
                            onClick={() => ask(`Give me a full briefing on customer ${c.name} including their deals and recent sales.`)}
                          >
                            <Icon name="spark" size={12} /> Ask AI
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card" style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <strong style={{ fontSize: 15 }}>Deals Pipeline ({filteredDeals.length})</strong>
                <div className="segmented">
                  {["all", "prospecting", "proposal", "negotiation", "won", "lost"].map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={dealStage === st ? "active" : ""}
                      onClick={() => setDealStage(st)}
                      style={{ textTransform: "capitalize" }}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
              <div className="table-wrap" style={{ maxHeight: 380 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Deal ID</th>
                      <th>Customer</th>
                      <th>Product</th>
                      <th>Stage</th>
                      <th className="num">Amount</th>
                      <th>Expected close</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDeals.map((d) => (
                      <tr key={d.id}>
                        <td className="mono">{d.id}</td>
                        <td style={{ fontWeight: 500 }}>{d.customer}</td>
                        <td>{d.product}</td>
                        <td>
                          <span
                            className={`pill ${
                              d.stage === "won" ? "good" : d.stage === "lost" ? "bad" : d.stage === "negotiation" ? "accent" : ""
                            }`}
                            style={{ textTransform: "capitalize" }}
                          >
                            {d.stage}
                          </span>
                        </td>
                        <td className="num">{money.format(d.amount)}</td>
                        <td className="mono" style={{ color: "var(--muted)" }}>
                          {d.expected_close}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* SHEETS TAB */}
        {tab === "sheets" && (
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {sheets.map((s) => (
                <button
                  key={s.name}
                  type="button"
                  className={currentSheet?.name === s.name ? "primary sm" : "sm"}
                  onClick={() => setActiveSheet(s.name)}
                >
                  <Icon name="sheets" size={14} /> {s.name}
                </button>
              ))}
            </div>
            {currentSheet ? (
              <section className="card" style={{ display: "grid", gap: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <strong className="mono" style={{ fontSize: 15 }}>
                      {currentSheet.name}
                    </strong>
                    <span className="muted" style={{ marginLeft: 10, fontSize: 12.5 }}>
                      {Math.max(0, currentSheet.rows.length - 1)} data rows
                    </span>
                  </div>
                  <button
                    type="button"
                    className="sm"
                    onClick={() => ask(`Read the ${currentSheet.name} sheet and compare it with our latest sales performance.`)}
                  >
                    <Icon name="spark" size={13} /> Analyze with AI
                  </button>
                </div>
                {currentSheet.error && <p className="alert">{currentSheet.error}</p>}
                {currentSheet.rows.length > 0 && (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          {currentSheet.rows[0].map((cell, ci) => (
                            <th key={ci}>{cell}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {currentSheet.rows.slice(1).map((row, ri) => (
                          <tr key={ri}>
                            {row.map((cell, ci) => (
                              <td key={ci} className={!isNaN(Number(cell)) && cell !== "" ? "num" : ""}>
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ) : (
              <div className="card empty">
                <Icon name="sheets" size={32} />
                <p>No spreadsheets available yet.</p>
              </div>
            )}
          </div>
        )}

        {/* SLACK TAB */}
        {tab === "slack" && (
          <div className="slack-layout">
            <div className="card slack-channels">
              <span className="side-section-label" style={{ paddingLeft: 4 }}>
                Channels
              </span>
              {channels.map((ch) => (
                <button
                  key={ch.name}
                  type="button"
                  className={currentChannel?.name === ch.name ? "active" : ""}
                  onClick={() => setActiveChannel(ch.name)}
                >
                  <Icon name="slack" size={14} /> {ch.name}
                  <span className="pill" style={{ marginLeft: "auto" }}>
                    {ch.messages.length}
                  </span>
                </button>
              ))}
            </div>

            <section className="card" style={{ display: "flex", flexDirection: "column", minHeight: 380 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  paddingBottom: 12,
                  borderBottom: "1px solid var(--border)",
                  marginBottom: 12,
                }}
              >
                <strong style={{ fontSize: 15, display: "flex", alignItems: "center", gap: 6 }}>
                  <Icon name="slack" size={16} /> #{currentChannel?.name ?? "channel"}
                </strong>
                <button
                  type="button"
                  className="sm"
                  onClick={() =>
                    ask(`Summarize last month's sales and draft a post for #${currentChannel?.name ?? "leadership"}`)
                  }
                >
                  <Icon name="spark" size={13} /> Draft AI update
                </button>
              </div>

              <div className="feed-list" style={{ flex: 1, alignContent: "start" }}>
                {currentChannel?.messages.length ? (
                  currentChannel.messages.map((m, i) => (
                    <div key={i} className="feed-item">
                      <div className="feed-avatar">{(m.user || "?")[0].toUpperCase()}</div>
                      <div className="feed-content">
                        <div className="feed-meta">
                          <strong>{m.user}</strong>
                          {m.time && <time>{new Date(m.time).toLocaleString()}</time>}
                        </div>
                        <p>{m.text}</p>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="empty" style={{ padding: "36px 12px" }}>
                    <Icon name="slack" size={28} />
                    <p>No messages in #{currentChannel?.name} yet.</p>
                  </div>
                )}
              </div>

              <form
                className="slack-compose"
                onSubmit={(e) => {
                  e.preventDefault();
                  sendSlack();
                }}
              >
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={`Message #${currentChannel?.name ?? "general"}…`}
                />
                <button type="submit" className="primary" disabled={sending || !draft.trim()}>
                  <Icon name="send" size={15} /> {sending ? "Sending…" : "Send"}
                </button>
              </form>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
