import { useEffect, useState } from "react";
import { Report, deleteReport, getReport, getReports, reportUrl } from "../api";
import Icon from "../components/Icon";
import Markdown from "../components/Markdown";

export default function ReportsView({
  ask,
  notify,
  onCountChanged,
}: {
  ask: (prompt: string) => void;
  notify: (msg: string, bad?: boolean) => void;
  onCountChanged?: () => void;
}) {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [selected, setSelected] = useState<Report | null>(null);
  const [content, setContent] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  function refresh(keepSelected?: string) {
    getReports().then(
      (list) => {
        setReports(list);
        const match = keepSelected ? list.find((r) => r.name === keepSelected) : null;
        setSelected(match ?? list[0] ?? null);
        onCountChanged?.();
      },
      (e: Error) => setError(e.message),
    );
  }

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    if (!selected) {
      setContent("");
      return;
    }
    let current = true;
    setContent("");
    getReport(selected.name).then(
      (text) => current && setContent(text),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [selected]);

  async function remove(report: Report) {
    try {
      await deleteReport(report.name);
      notify(`Deleted "${report.title}"`);
      refresh();
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  const q = query.toLowerCase();
  const filtered = (reports ?? []).filter(
    (r) => !q || `${r.title} ${r.name} ${r.excerpt ?? ""}`.toLowerCase().includes(q),
  );

  return (
    <div className="scroll">
      <div className="page">
        <header className="page-header">
          <div>
            <h2>Reports Library</h2>
            <p>Executive Markdown reports generated and saved by the assistant.</p>
          </div>
          <div className="actions">
            {!!reports?.length && (
              <div className="search-box">
                <Icon name="search" size={14} />
                <input
                  type="search"
                  placeholder="Search reports…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            )}
            <button type="button" onClick={() => refresh(selected?.name)}>
              <Icon name="refresh" size={15} /> Refresh
            </button>
            <button type="button" className="primary" onClick={() => ask("Analyze last month's sales and create a report")}>
              <Icon name="spark" size={15} /> New AI report
            </button>
          </div>
        </header>

        {error && (
          <p className="alert">
            <Icon name="alert" size={16} /> <span>{error}</span>
          </p>
        )}

        {reports?.length === 0 && (
          <div className="card empty">
            <span className="step-icon srv-analytics" style={{ width: 52, height: 52, borderRadius: 14 }}>
              <Icon name="reports" size={26} />
            </span>
            <div>
              <strong style={{ fontSize: 16, display: "block", color: "var(--text)" }}>No reports yet</strong>
              <p style={{ marginTop: 4 }}>Ask the assistant to analyze sales, targets, or pipeline risks and save a report.</p>
            </div>
            <button type="button" className="primary" onClick={() => ask("Analyze last month's sales and create a report")}>
              <Icon name="spark" size={15} /> Generate first report
            </button>
          </div>
        )}

        {!!reports?.length && (
          <div className="reports-layout">
            <nav className="reports-sidebar" aria-label="Saved reports">
              {filtered.map((r) => (
                <button
                  key={r.name}
                  type="button"
                  className={`report-item ${r.name === selected?.name ? "active" : ""}`}
                  onClick={() => setSelected(r)}
                >
                  <strong>{r.title}</strong>
                  {r.excerpt && <p>{r.excerpt}</p>}
                  <div className="report-item-meta">
                    <span>{new Date(r.created).toLocaleDateString()}</span>
                    {r.word_count ? <span>{r.word_count} words</span> : null}
                  </div>
                </button>
              ))}
              {filtered.length === 0 && (
                <p className="muted" style={{ fontSize: 13, padding: 12 }}>
                  No matching reports.
                </p>
              )}
            </nav>

            {selected && (
              <article className="card report-viewer">
                <div className="report-viewer-head">
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <span className="pill" style={{ fontFamily: "var(--font-mono)" }}>
                      {selected.name}
                    </span>
                    {selected.word_count ? <span className="pill">{selected.word_count} words</span> : null}
                    {selected.size_bytes ? (
                      <span className="pill">{(selected.size_bytes / 1024).toFixed(1)} KB</span>
                    ) : null}
                  </div>
                  <div className="actions">
                    <button
                      type="button"
                      className="sm"
                      onClick={() =>
                        navigator.clipboard.writeText(content).then(() => notify("Copied Markdown to clipboard"))
                      }
                    >
                      <Icon name="copy" size={13} /> Copy
                    </button>
                    <a className="button primary sm" href={reportUrl(selected.name)} download>
                      <Icon name="download" size={13} /> Download
                    </a>
                    <button
                      type="button"
                      className="danger sm"
                      onClick={() => remove(selected)}
                      title="Delete report"
                      aria-label="Delete report"
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </div>
                {content ? (
                  <Markdown text={content} />
                ) : (
                  <div style={{ display: "grid", gap: 10 }}>
                    <div className="skeleton" style={{ height: 28, borderRadius: 8 }} />
                    <div className="skeleton" style={{ height: 140, borderRadius: 10 }} />
                  </div>
                )}
              </article>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
