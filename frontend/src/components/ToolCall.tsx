import { useState } from "react";
import { reportUrl, sendApproval } from "../api";
import { ToolPart } from "../useChat";
import Chart, { ChartSpec } from "./Chart";
import Icon from "./Icon";

const TITLES: Record<string, string> = {
  list_tables: "Listing database tables",
  describe_table: "Inspecting table schema",
  run_sql_query: "Querying sales database",
  get_sales_summary: "Fetching sales summary",
  search_customers: "Searching CRM customers",
  get_customer: "Opening customer profile",
  list_deals: "Listing pipeline deals",
  get_pipeline_summary: "Analyzing deal pipeline",
  list_sheets: "Listing spreadsheets",
  read_sheet: "Reading spreadsheet",
  write_sheet: "Writing spreadsheet",
  append_rows: "Appending spreadsheet rows",
  list_channels: "Listing Slack channels",
  read_messages: "Reading Slack messages",
  send_message: "Posting Slack message",
  compare_values: "Comparing figures",
  describe_series: "Computing statistics",
  detect_anomalies: "Detecting anomalies",
  forecast_trend: "Forecasting trend",
  create_chart: "Generating chart",
  save_report: "Saving Markdown report",
  list_reports: "Listing saved reports",
};

const STATES = {
  running: { label: "Running", cls: "accent" },
  waiting: { label: "Approval needed", cls: "warn" },
  done: { label: "Done", cls: "good" },
  failed: { label: "Failed", cls: "bad" },
  stopped: { label: "Stopped", cls: "" },
};

/** Readable preview for write actions awaiting human approval. */
function ActionPreview({ tool, args }: { tool: string; args: Record<string, unknown> }) {
  if (tool === "send_message" && typeof args?.text === "string") {
    return (
      <div className="preview">
        <div className="preview-slack-head">
          <Icon name="slack" size={14} />
          <strong>#{String(args.channel ?? "general").replace("#", "")}</strong>
          <span className="pill">Slack message</span>
        </div>
        <p>{args.text}</p>
      </div>
    );
  }
  if ((tool === "write_sheet" || tool === "append_rows") && Array.isArray(args?.rows)) {
    const rows = args.rows as unknown[][];
    return (
      <div className="preview">
        <div className="preview-slack-head">
          <Icon name="sheets" size={14} />
          <strong>{String(args.sheet ?? "sheet")}</strong>
          <span className="pill">
            {tool === "write_sheet" ? "Replace sheet" : "Append rows"} · {rows.length} rows
          </span>
        </div>
        <div className="preview-table-wrap">
          <table className="preview-table">
            <tbody>
              {rows.slice(0, 6).map((row, ri) => (
                <tr key={ri}>
                  {(Array.isArray(row) ? row : [row]).map((cell, ci) =>
                    ri === 0 && tool === "write_sheet" ? <th key={ci}>{String(cell)}</th> : <td key={ci}>{String(cell)}</td>,
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 6 && (
            <p className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>
              + {rows.length - 6} more rows
            </p>
          )}
        </div>
      </div>
    );
  }
  return <pre>{JSON.stringify(args, null, 2)}</pre>;
}

export default function ToolCall({ part }: { part: ToolPart }) {
  const [answered, setAnswered] = useState(false);
  const [error, setError] = useState("");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [server, tool] = part.name.split("__");
  const result = part.result as
    | { chart?: { title: string; type: ChartSpec["type"]; data: ChartSpec["data"] }; report?: string }
    | undefined;
  const st = STATES[part.state];

  async function answer(approved: boolean) {
    setAnswered(true);
    setError("");
    try {
      await sendApproval(part.approvalId!, approved);
    } catch (e) {
      setError((e as Error).message);
      setAnswered(false);
    }
  }

  function copyJson(key: string, value: unknown) {
    navigator.clipboard.writeText(JSON.stringify(value, null, 2)).then(() => {
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 1600);
    });
  }

  return (
    <>
      <div className={`step ${part.state} srv-${server}`}>
        <details>
          <summary>
            <span className="step-icon">
              <Icon name={server} size={15} />
            </span>
            <span className="step-title">
              <span>{TITLES[tool] ?? tool}</span>
              <code>
                {server}.{tool}
              </code>
            </span>
            <span className="step-meta">
              {part.durationMs !== undefined && <span className="step-time">{part.durationMs}ms</span>}
              <span className={`pill ${st.cls}`}>{st.label}</span>
            </span>
          </summary>
          <div className="step-body">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <small style={{ margin: 0 }}>Input arguments</small>
              <button type="button" className="link" onClick={() => copyJson("in", part.args)}>
                <Icon name={copiedField === "in" ? "check" : "copy"} size={12} /> {copiedField === "in" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre>{JSON.stringify(part.args, null, 2)}</pre>
            {part.result !== undefined && (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                  <small style={{ margin: 0 }}>Tool output</small>
                  <button type="button" className="link" onClick={() => copyJson("out", part.result)}>
                    <Icon name={copiedField === "out" ? "check" : "copy"} size={12} />{" "}
                    {copiedField === "out" ? "Copied" : "Copy"}
                  </button>
                </div>
                <pre>{JSON.stringify(part.result, null, 2)}</pre>
              </>
            )}
          </div>
        </details>

        {part.state === "waiting" && (
          <div className="approval">
            <div className="approval-head">
              <Icon name="shield" size={16} />
              <span>Human approval required before executing this write action</span>
            </div>
            <ActionPreview tool={tool} args={(part.args as Record<string, unknown>) ?? {}} />
            <div className="approval-actions">
              <button className="primary sm" disabled={answered && !error} onClick={() => answer(true)}>
                <Icon name="check" size={14} /> Approve &amp; execute
              </button>
              <button className="danger sm" disabled={answered && !error} onClick={() => answer(false)}>
                <Icon name="cross" size={14} /> Decline
              </button>
              {error && <span className="error" style={{ fontSize: 12.5 }}>{error}</span>}
            </div>
          </div>
        )}
      </div>

      {result?.chart && (
        <Chart
          title={result.chart.title}
          subtitle="Generated by analytics.create_chart"
          type={result.chart.type}
          data={result.chart.data}
          currency={/revenue|sales|\$|usd|amount|pipeline/i.test(result.chart.title)}
        />
      )}

      {result?.report && (
        <div className="card report-card">
          <span className="report-card-icon">
            <Icon name="reports" size={20} />
          </span>
          <div className="report-card-body">
            <strong>Report saved</strong>
            <span>{result.report}</span>
          </div>
          <a className="button sm" href="#reports">
            <Icon name="external" size={14} /> Open library
          </a>
          <a className="button primary sm" href={reportUrl(result.report)} download>
            <Icon name="download" size={14} /> Download
          </a>
        </div>
      )}
    </>
  );
}
