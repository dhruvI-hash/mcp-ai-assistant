import { useState } from "react";
import { Status, Tool, callTool } from "../api";
import Icon from "../components/Icon";

function defaultArgsFor(tool: Tool): Record<string, unknown> {
  const props = tool.schema?.properties ?? {};
  const required = new Set(tool.schema?.required ?? []);
  const out: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(props)) {
    if (spec.default !== undefined) out[key] = spec.default;
    else if (required.has(key)) {
      if (spec.enum?.length) out[key] = spec.enum[0];
      else if (spec.type === "integer" || spec.type === "number") out[key] = 1;
      else if (spec.type === "array") out[key] = [];
      else if (spec.type === "boolean") out[key] = true;
      else out[key] = "";
    }
  }
  return out;
}

export default function ToolsView({
  status,
  notify,
}: {
  status: Status | null;
  notify: (msg: string, bad?: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "read" | "write">("all");
  const [testing, setTesting] = useState<{ server: string; tool: Tool } | null>(null);
  const [argsText, setArgsText] = useState("{}");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; result: unknown; duration_ms: number } | null>(null);
  const [runError, setRunError] = useState("");

  const q = query.toLowerCase();
  const total = status?.servers.reduce((n, s) => n + s.tools.length, 0) ?? 0;
  const connected = status?.servers.filter((s) => s.status === "connected").length ?? 0;

  function openPlayground(server: string, tool: Tool) {
    setTesting({ server, tool });
    setArgsText(JSON.stringify(defaultArgsFor(tool), null, 2));
    setResult(null);
    setRunError("");
  }

  async function executeTool() {
    if (!testing) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(argsText || "{}");
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("Arguments must be a JSON object.");
      }
    } catch (e) {
      setRunError((e as Error).message);
      return;
    }
    setRunning(true);
    setRunError("");
    setResult(null);
    try {
      const fullName = testing.tool.full_name || `${testing.server}__${testing.tool.name}`;
      const res = await callTool(fullName, parsed);
      setResult(res);
      notify(res.ok ? `Executed ${testing.tool.name} in ${res.duration_ms}ms` : `${testing.tool.name} returned an error`, !res.ok);
    } catch (e) {
      setRunError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="scroll">
      <div className="page">
        <header className="page-header">
          <div>
            <h2>MCP Tools &amp; Playground</h2>
            <p>
              {total} tools dynamically discovered from {connected}/{status?.servers.length ?? 0} connected stdio MCP
              servers.
            </p>
          </div>
          <div className="actions">
            <div className="search-box">
              <Icon name="search" size={14} />
              <input
                type="search"
                placeholder="Search tools…"
                aria-label="Search tools"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="segmented">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "read", label: "Read-only" },
                  { id: "write", label: "Write" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={filterMode === f.id ? "active" : ""}
                  onClick={() => setFilterMode(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </header>

        <div className="kpis">
          {status?.integrations.map((i) => (
            <div key={i.name} className="card kpi">
              <div className="kpi-top">
                <span>{i.name}</span>
                <span className={`dot ${i.live ? "ok" : "warn"}`} />
              </div>
              <strong className="small">{i.detail}</strong>
              <em>
                <span className={`pill ${i.live ? "live" : "warn"}`}>{i.live ? "Live API" : "Built-in demo"}</span>
              </em>
            </div>
          ))}
        </div>

        {status?.servers.map((server) => {
          const tools = server.tools.filter((t) => {
            if (filterMode === "read" && !t.read_only) return false;
            if (filterMode === "write" && t.read_only) return false;
            return !q || `${server.name} ${t.name} ${t.description}`.toLowerCase().includes(q);
          });
          if (!tools.length) return null;
          return (
            <section key={server.name} className={`server-section srv-${server.name}`}>
              <h3 className="server-heading">
                <span className="step-icon">
                  <Icon name={server.name} size={16} />
                </span>
                <span>{server.name} MCP server</span>
                <span className={`pill ${server.status === "connected" ? "good" : "bad"}`}>
                  {server.status === "connected" ? `${tools.length} tools` : server.status}
                </span>
              </h3>
              <div className="tools-grid">
                {tools.map((tool) => {
                  const needsApproval = !tool.read_only && status.require_approval && tool.name !== "save_report";
                  const paramCount = Object.keys(tool.schema?.properties ?? {}).length;
                  return (
                    <div key={tool.name} className="card interactive tool-card">
                      <div className="tool-card-head">
                        <code>{tool.name}</code>
                        <span className={`pill ${tool.read_only ? "good" : needsApproval ? "warn" : "accent"}`}>
                          {tool.read_only ? "Read" : needsApproval ? "Approval" : "Write"}
                        </span>
                      </div>
                      <p>{tool.description}</p>
                      <div className="tool-card-foot">
                        <span className="muted" style={{ fontSize: 11.5, fontFamily: "var(--font-mono)" }}>
                          {paramCount} {paramCount === 1 ? "param" : "params"}
                        </span>
                        <button type="button" className="sm" onClick={() => openPlayground(server.name, tool)}>
                          <Icon name="play" size={12} /> Try tool
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}

        {/* Tool Playground Modal */}
        {testing && (
          <div className="modal-backdrop" onClick={() => setTesting(null)}>
            <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <div className="modal-head">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className={`step-icon srv-${testing.server}`}>
                    <Icon name={testing.server} size={16} />
                  </span>
                  <div>
                    <strong className="mono" style={{ fontSize: 14.5 }}>
                      {testing.server}.{testing.tool.name}
                    </strong>
                    <p className="muted" style={{ fontSize: 12 }}>
                      {testing.tool.description}
                    </p>
                  </div>
                </div>
                <button type="button" className="icon-btn ghost" onClick={() => setTesting(null)} aria-label="Close">
                  <Icon name="cross" size={16} />
                </button>
              </div>
              <div className="modal-body">
                {!testing.tool.read_only && (
                  <p className="alert warn" style={{ margin: 0 }}>
                    <Icon name="shield" size={16} />
                    <span>This tool modifies data when executed. Double-check the JSON arguments below.</span>
                  </p>
                )}

                {testing.tool.schema?.properties && Object.keys(testing.tool.schema.properties).length > 0 && (
                  <div>
                    <small className="muted" style={{ fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", fontSize: 11 }}>
                      Schema parameters
                    </small>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                      {Object.entries(testing.tool.schema.properties).map(([name, spec]) => {
                        const req = testing.tool.schema?.required?.includes(name);
                        return (
                          <span key={name} className="pill" style={{ fontFamily: "var(--font-mono)", fontWeight: 400 }}>
                            <strong>{name}</strong>
                            {req ? "*" : ""}: {spec.enum ? spec.enum.join("|") : spec.type ?? "any"}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <small className="muted" style={{ fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", fontSize: 11, display: "block", marginBottom: 6 }}>
                    Arguments (JSON)
                  </small>
                  <textarea value={argsText} onChange={(e) => setArgsText(e.target.value)} spellCheck={false} />
                </div>

                {runError && (
                  <p className="alert" style={{ margin: 0 }}>
                    <Icon name="alert" size={15} /> <span>{runError}</span>
                  </p>
                )}

                {result && (
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      <span className={`pill ${result.ok ? "good" : "bad"}`}>
                        {result.ok ? "Success" : "Error"}
                      </span>
                      <span className="pill">{result.duration_ms}ms</span>
                    </div>
                    <pre style={{ maxHeight: 280, margin: 0 }}>
                      {typeof result.result === "string" ? result.result : JSON.stringify(result.result, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
              <div className="modal-foot">
                <button type="button" onClick={() => setTesting(null)}>
                  Close
                </button>
                <button type="button" className="primary" onClick={executeTool} disabled={running}>
                  <Icon name="play" size={14} /> {running ? "Executing…" : "Run tool"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
