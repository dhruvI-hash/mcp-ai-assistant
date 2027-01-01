import { useEffect, useState } from "react";
import { ChatMessage } from "../useChat";
import Icon from "./Icon";
import Markdown from "./Markdown";
import ToolCall from "./ToolCall";

function Working({ waiting, stepInfo }: { waiting: boolean; stepInfo: { step: number; max: number } | null }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="working">
      <span className="dots">
        <i />
        <i />
        <i />
      </span>
      <span>
        {waiting
          ? "Paused · waiting for your approval"
          : stepInfo
            ? `Thinking · step ${stepInfo.step}/${stepInfo.max}`
            : "Working"}
        {" · "}
        <span className="mono">{seconds}s</span>
      </span>
      {!waiting && seconds > 15 && <em>Model provider may be pacing rate limits…</em>}
    </div>
  );
}

export default function Message({
  message,
  working,
  stepInfo,
}: {
  message: ChatMessage;
  working: boolean;
  stepInfo?: { step: number; max: number } | null;
}) {
  const [copied, setCopied] = useState(false);
  if (message.role === "user") {
    return <div className="message user">{message.parts.map((p) => (p.kind === "text" ? p.text : ""))}</div>;
  }
  const text = message.parts
    .map((p) => (p.kind === "text" ? p.text : ""))
    .join("\n")
    .trim();
  const toolParts = message.parts.filter((p) => p.kind === "tool");
  const totalToolMs = toolParts.reduce((sum, t) => sum + (t.kind === "tool" ? t.durationMs ?? 0 : 0), 0);

  return (
    <div className="message assistant">
      <div className="avatar">
        <Icon name="spark" size={16} />
      </div>
      <div className="body">
        {message.parts.map((part, i) => {
          if (part.kind === "tool") return <ToolCall key={part.id} part={part} />;
          if (part.kind === "error") {
            return (
              <p key={i} className="alert">
                <Icon name="alert" size={16} />
                <span>{part.text}</span>
              </p>
            );
          }
          return <Markdown key={i} text={part.text} />;
        })}
        {working ? (
          <Working
            waiting={message.parts.some((p) => p.kind === "tool" && p.state === "waiting")}
            stepInfo={stepInfo ?? null}
          />
        ) : (
          <footer>
            {toolParts.length > 0 && (
              <span className="meta-pill">
                <Icon name="bolt" size={12} /> {toolParts.length} tool {toolParts.length === 1 ? "call" : "calls"}
                {totalToolMs > 0 ? ` · ${totalToolMs}ms` : ""}
              </span>
            )}
            {message.seconds !== undefined && (
              <span className="meta-pill">
                <Icon name="clock" size={12} /> {message.seconds}s
              </span>
            )}
            {text && (
              <button
                type="button"
                className="link"
                onClick={() =>
                  navigator.clipboard.writeText(text).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  })
                }
              >
                <Icon name={copied ? "check" : "copy"} size={13} /> {copied ? "Copied" : "Copy answer"}
              </button>
            )}
          </footer>
        )}
      </div>
    </div>
  );
}
