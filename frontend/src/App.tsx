import { useCallback, useEffect, useState } from "react";
import {
  SessionSummary,
  Status,
  deleteSession,
  getSessions,
  getStatus,
  updateSettings,
} from "./api";
import Icon from "./components/Icon";
import { useChat } from "./useChat";
import ChatView from "./views/ChatView";
import DashboardView from "./views/DashboardView";
import ReportsView from "./views/ReportsView";
import ToolsView from "./views/ToolsView";
import WorkspaceView from "./views/WorkspaceView";

const VIEWS = [
  { id: "chat", label: "Assistant", icon: "chat" },
  { id: "dashboard", label: "Dashboard", icon: "dashboard" },
  { id: "workspace", label: "Workspace", icon: "workspace" },
  { id: "tools", label: "Tools", icon: "tools" },
  { id: "reports", label: "Reports", icon: "reports" },
];

const viewFromHash = () => VIEWS.find((v) => `#${v.id}` === location.hash)?.id ?? "chat";

function initialTheme() {
  try {
    const saved = localStorage.getItem("theme");
    if (saved) return saved;
  } catch {
    // Fall through to dark default for crisp demo look.
  }
  return "dark";
}

export default function App() {
  const [view, setView] = useState(viewFromHash);
  const [theme, setTheme] = useState(initialTheme);
  const [status, setStatus] = useState<Status | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [offline, setOffline] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; bad?: boolean } | null>(null);

  const notify = useCallback((msg: string, bad = false) => {
    setToast({ msg, bad });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 2800);
  }, []);

  const refreshStatus = useCallback(() => {
    getStatus().then(
      (s) => {
        setStatus(s);
        setOffline("");
      },
      (e: Error) => setOffline(e.message),
    );
  }, []);

  const refreshSessions = useCallback(() => {
    getSessions().then(setSessions, () => {});
  }, []);

  const onSessionsChanged = useCallback(() => {
    refreshSessions();
    refreshStatus();
  }, [refreshSessions, refreshStatus]);

  const chat = useChat(onSessionsChanged);

  useEffect(() => {
    const onHash = () => {
      setView(viewFromHash());
      setMenuOpen(false);
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    refreshStatus();
    refreshSessions();
    const timer = setInterval(refreshStatus, 15_000);
    return () => clearInterval(timer);
  }, [refreshStatus, refreshSessions]);

  // Ctrl+K / Cmd+K -> New chat
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        chat.reset();
        location.hash = "chat";
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [chat]);

  function ask(prompt: string) {
    location.hash = "chat";
    setMenuOpen(false);
    if (!chat.busy) chat.send(prompt);
  }

  async function switchProvider(provider: string) {
    try {
      const updated = await updateSettings({ provider });
      setStatus(updated);
      notify(`Switched model to ${updated.model}`);
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  async function toggleApproval() {
    if (!status) return;
    try {
      const next = !status.require_approval;
      const updated = await updateSettings({ require_approval: next });
      setStatus(updated);
      notify(next ? "Approval gate enabled for write tools" : "Auto-approve enabled");
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  async function openSession(id: string) {
    try {
      location.hash = "chat";
      setMenuOpen(false);
      await chat.loadSession(id);
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  async function removeSession(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    try {
      await deleteSession(id);
      if (chat.sessionId === id) chat.reset();
      refreshSessions();
      refreshStatus();
      notify("Conversation deleted");
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  const toolCount = status?.tool_count ?? status?.servers.reduce((n, s) => n + s.tools.length, 0) ?? 0;

  return (
    <div className="shell">
      <div className={`backdrop ${menuOpen ? "open" : ""}`} onClick={() => setMenuOpen(false)} />

      <aside className={`sidebar ${menuOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="logo">
            <Icon name="spark" size={18} />
          </div>
          <div className="brand-text">
            <h1>MCP Assistant</h1>
            <span>Enterprise AI Copilot</span>
          </div>
        </div>

        <button
          type="button"
          className="primary new-chat-btn"
          onClick={() => {
            chat.reset();
            location.hash = "chat";
            setMenuOpen(false);
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Icon name="plus" size={15} /> New chat
          </span>
          <span className="kbd">⌘K</span>
        </button>

        <nav className="side-nav" aria-label="Primary navigation">
          {VIEWS.map((v) => {
            const badge =
              v.id === "tools" && toolCount > 0
                ? toolCount
                : v.id === "reports" && status && status.report_count > 0
                  ? status.report_count
                  : null;
            return (
              <a
                key={v.id}
                href={`#${v.id}`}
                className={view === v.id ? "active" : ""}
                aria-current={view === v.id ? "page" : undefined}
              >
                <Icon name={v.icon} size={17} />
                <span>{v.label}</span>
                {badge !== null && <span className="nav-badge">{badge}</span>}
              </a>
            );
          })}
        </nav>

        <div className="side-sessions">
          <div className="side-section-label">
            <span>Recent chats</span>
            {sessions.length > 0 && <span className="mono">{sessions.length}</span>}
          </div>
          <div className="session-list">
            {sessions.length === 0 ? (
              <p className="session-empty">Conversations persist here automatically.</p>
            ) : (
              sessions.slice(0, 20).map((s) => (
                <div
                  key={s.id}
                  role="button"
                  tabIndex={0}
                  className={`session-item ${chat.sessionId === s.id ? "active" : ""}`}
                  onClick={() => openSession(s.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") openSession(s.id);
                  }}
                  title={s.title}
                >
                  <span className="session-item-title">{s.title}</span>
                  <button
                    type="button"
                    className="session-del"
                    aria-label={`Delete ${s.title}`}
                    onClick={(e) => removeSession(e, s.id)}
                  >
                    <Icon name="trash" size={13} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="side-dock">
          {status && (
            <div className="dock-controls">
              {status.providers.length > 0 && (
                <div className="dock-row">
                  <label>
                    <Icon name="cpu" size={13} /> Model
                  </label>
                  <div className="provider-pills">
                    {status.providers.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={p.active ? "active" : ""}
                        onClick={() => !p.active && switchProvider(p.id)}
                        title={p.model}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="dock-row">
                <label>
                  <Icon name="shield" size={13} /> Approval gate
                </label>
                <button
                  type="button"
                  className={`switch ${status.require_approval ? "on" : ""}`}
                  role="switch"
                  aria-checked={status.require_approval}
                  aria-label="Toggle human approval for write tools"
                  onClick={toggleApproval}
                >
                  <i />
                </button>
              </div>
            </div>
          )}

          <div className="foot">
            <div className="health">
              <span className={`dot ${status && !offline && status.ready ? "ok" : offline ? "" : "warn"}`} />
              <div className="health-text">
                <strong>
                  {offline ? "Backend offline" : status?.ready ? "All systems live" : status ? "No API key" : "Connecting…"}
                </strong>
                <span>{status?.model ?? "localhost:8000"}</span>
              </div>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Switch theme"
              title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main>
        <div className="topbar-mobile">
          <button type="button" className="icon-btn ghost" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Icon name="menu" size={20} />
          </button>
          <strong style={{ fontFamily: "var(--font-display)", fontSize: 15 }}>MCP Assistant</strong>
          <button
            type="button"
            className="icon-btn ghost"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label="Switch theme"
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} size={17} />
          </button>
        </div>

        {view === "chat" && <ChatView chat={chat} status={status} />}
        {view === "dashboard" && <DashboardView ask={ask} />}
        {view === "workspace" && <WorkspaceView ask={ask} notify={notify} />}
        {view === "tools" && <ToolsView status={status} notify={notify} />}
        {view === "reports" && <ReportsView ask={ask} notify={notify} onCountChanged={refreshStatus} />}
      </main>

      {toast && (
        <div className={`toast ${toast.bad ? "bad" : ""}`} role="status">
          <Icon name={toast.bad ? "alert" : "check"} size={15} />
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
