import { useEffect, useRef, useState } from "react";
import { Status } from "../api";
import Icon from "../components/Icon";
import Message from "../components/Message";
import { Chat } from "../useChat";

const EXAMPLES = [
  {
    icon: "reports",
    server: "analytics",
    tag: "Multi-step",
    title: "Executive monthly report",
    prompt: "Analyze last month's sales and create a report",
  },
  {
    icon: "analytics",
    server: "database",
    tag: "Chart",
    title: "Regional revenue comparison",
    prompt: "Compare revenue by region for last month against the month before, with a chart",
  },
  {
    icon: "crm",
    server: "crm",
    tag: "Risk audit",
    title: "Open deals at risk",
    prompt: "Which open deals belong to at-risk customers?",
  },
  {
    icon: "slack",
    server: "slack",
    tag: "Approval gate",
    title: "Share summary to Slack",
    prompt: "Summarize last month's sales and post it to the #leadership Slack channel",
  },
  {
    icon: "spark",
    server: "analytics",
    tag: "Forecast",
    title: "3-month revenue forecast",
    prompt: "Forecast revenue for the next 3 months based on the last 12 months and chart it",
  },
  {
    icon: "sheets",
    server: "sheets",
    tag: "Cross-server",
    title: "Sales vs targets check",
    prompt: "How did last month compare with our regional sales targets in the spreadsheet?",
  },
];

export default function ChatView({ chat, status }: { chat: Chat; status: Status | null }) {
  const [input, setInput] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);

  useEffect(() => {
    const el = scroller.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages, chat.busy]);

  function submit(text: string) {
    if (!text.trim() || chat.busy) return;
    follow.current = true;
    setInput("");
    chat.send(text);
  }

  const toolCount = status?.tool_count ?? status?.servers.reduce((n, s) => n + s.tools.length, 0) ?? 0;

  return (
    <div className="chat">
      <div className="chat-header">
        <div className="chat-header-left">
          <span className="step-icon srv-analytics" style={{ width: 26, height: 26 }}>
            <Icon name="chat" size={14} />
          </span>
          <h2>{chat.messages.length ? "Active conversation" : "Enterprise AI Assistant"}</h2>
          {chat.sessionId && (
            <span className="pill" style={{ fontFamily: "var(--font-mono)" }}>
              #{chat.sessionId.slice(0, 6)}
            </span>
          )}
        </div>
        <div className="chat-header-right">
          {status && (
            <>
              <span className="status-chip" title="Human-in-the-loop safety setting">
                <Icon name="shield" size={13} />
                {status.require_approval ? "Approval ON" : "Auto-approve"}
              </span>
              <span className="status-chip">
                <span className={`dot ${status.ready ? "ok" : "warn"}`} />
                <code>{status.model}</code>
              </span>
            </>
          )}
        </div>
      </div>

      <div
        className="scroll"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
        }}
      >
        <div className="column">
          {status && !status.ready && (
            <p className="alert">
              <Icon name="alert" size={16} />
              <span>
                Add <code>GROQ_API_KEY</code> or <code>OPENAI_API_KEY</code> to <code>.env</code> and restart the server.
              </span>
            </p>
          )}
          {chat.loadingSession ? (
            <div style={{ display: "grid", gap: 12, paddingTop: 20 }}>
              <div className="card skeleton" style={{ height: 64 }} />
              <div className="card skeleton" style={{ height: 140 }} />
            </div>
          ) : chat.messages.length === 0 ? (
            <div className="hero">
              <div className="logo large">
                <Icon name="spark" size={28} />
              </div>
              <span className="hero-badge">
                <Icon name="bolt" size={13} /> Powered by Model Context Protocol · {toolCount || "—"} live tools
              </span>
              <h2>Ask your business data anything.</h2>
              <p>
                Chain SQL queries, CRM records, spreadsheets, analytics forecasts, and Slack actions with full tool
                transparency and human-in-the-loop approvals.
              </p>

              {status && (
                <div className="hero-servers">
                  {status.servers.map((s) => (
                    <span key={s.name} className={`hero-server-chip srv-${s.name}`}>
                      <span className={`dot ${s.status === "connected" ? "ok" : ""}`} />
                      <Icon name={s.name} size={13} />
                      {s.name}
                      <span className="muted" style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>
                        {s.tools.length}
                      </span>
                    </span>
                  ))}
                </div>
              )}

              <div className="examples">
                {EXAMPLES.map((e) => (
                  <button key={e.title} type="button" className={`example-card srv-${e.server}`} onClick={() => submit(e.prompt)}>
                    <div className="example-top">
                      <span className="step-icon">
                        <Icon name={e.icon} size={16} />
                      </span>
                      <span className="pill">{e.tag}</span>
                    </div>
                    <strong>{e.title}</strong>
                    <p>{e.prompt}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            chat.messages.map((m, i) => (
              <Message
                key={i}
                message={m}
                working={chat.busy && i === chat.messages.length - 1}
                stepInfo={chat.busy && i === chat.messages.length - 1 ? chat.stepInfo : null}
              />
            ))
          )}
        </div>
      </div>

      <div className="composer-wrap">
        <form
          className="column composer"
          onSubmit={(e) => {
            e.preventDefault();
            submit(input);
          }}
        >
          <div className="composer-box">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              maxLength={8000}
              placeholder="Ask about revenue, customers, targets, forecasts, or post to Slack…"
              aria-label="Message"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit(input);
                }
              }}
            />
            {chat.busy ? (
              <button type="button" className="round danger" onClick={chat.stop} aria-label="Stop" title="Stop generation">
                <Icon name="stop" size={16} />
              </button>
            ) : (
              <button className="round primary" disabled={!input.trim()} aria-label="Send" title="Send message">
                <Icon name="send" size={16} />
              </button>
            )}
          </div>
          <div className="composer-hint">
            <span>Enter to send · Shift+Enter for new line</span>
            <span>Verify figures inside expandable MCP tool outputs</span>
          </div>
        </form>
      </div>
    </div>
  );
}
