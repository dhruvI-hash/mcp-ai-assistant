import { useCallback, useRef, useState } from "react";
import { AgentEvent, ChatMessage, Part, ToolPart, getSession, streamChat } from "./api";

export type { ChatMessage, Part, ToolPart };

/** Fold one server event into the assistant message being built. */
function apply(parts: Part[], event: AgentEvent): Part[] {
  const last = parts[parts.length - 1];
  const update = (id: string, change: Partial<ToolPart>) =>
    parts.map((p) => (p.kind === "tool" && p.id === id ? { ...p, ...change } : p));
  switch (event.type) {
    case "text":
      return last?.kind === "text"
        ? [...parts.slice(0, -1), { kind: "text", text: last.text + event.delta }]
        : [...parts, { kind: "text", text: event.delta }];
    case "tool_start":
      return [
        ...parts,
        {
          kind: "tool",
          id: event.id,
          name: event.tool,
          server: event.server ?? event.tool.split("__")[0],
          read_only: event.read_only ?? true,
          args: event.arguments,
          state: "running",
        },
      ];
    case "approval":
      return update(event.id, { state: "waiting", approvalId: event.approval_id });
    case "tool_end":
      return update(event.id, {
        state: event.ok ? "done" : "failed",
        result: event.result,
        durationMs: event.duration_ms,
      });
    case "error":
      return [...parts, { kind: "error", text: event.message }];
    default:
      return parts;
  }
}

/** Anything still unfinished can never finish once the stream has closed. */
const settle = (parts: Part[]): Part[] =>
  parts.map((p) =>
    p.kind === "tool" && (p.state === "running" || p.state === "waiting") ? { ...p, state: "stopped" } : p,
  );

export function useChat(onSessionsChanged?: () => void) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stepInfo, setStepInfo] = useState<{ step: number; max: number } | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const sessionRef = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const updateReply = (change: (reply: ChatMessage) => ChatMessage) =>
    setMessages((all) => (all.length ? [...all.slice(0, -1), change(all[all.length - 1])] : all));

  const send = useCallback(
    async (text: string) => {
      if (!text.trim() || busy) return;
      setBusy(true);
      setStepInfo(null);
      setMessages((all) => [
        ...all,
        { role: "user", parts: [{ kind: "text", text }] },
        { role: "assistant", parts: [] },
      ]);
      const controller = (abort.current = new AbortController());
      const started = Date.now();
      try {
        await streamChat(
          text,
          sessionRef.current,
          (event) => {
            if (event.type === "session") {
              sessionRef.current = event.session_id;
              setSessionId(event.session_id);
            } else if (event.type === "step") {
              setStepInfo({ step: event.step, max: event.max_steps });
            } else {
              updateReply((r) => ({ ...r, parts: apply(r.parts, event) }));
            }
          },
          controller.signal,
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          updateReply((r) => ({ ...r, parts: [...r.parts, { kind: "error", text: (error as Error).message }] }));
        }
      } finally {
        if (abort.current === controller) {
          updateReply((r) => ({
            ...r,
            parts: settle(r.parts),
            seconds: Math.round((Date.now() - started) / 1000),
          }));
          setBusy(false);
          setStepInfo(null);
          onSessionsChanged?.();
        }
      }
    },
    [busy, onSessionsChanged],
  );

  const loadSession = useCallback(async (id: string) => {
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
    setStepInfo(null);
    setLoadingSession(true);
    try {
      const data = await getSession(id);
      sessionRef.current = data.id;
      setSessionId(data.id);
      setMessages(data.messages.map((m) => ({ ...m, parts: settle(m.parts) })));
    } finally {
      setLoadingSession(false);
    }
  }, []);

  const reset = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    sessionRef.current = null;
    setSessionId(null);
    setMessages([]);
    setBusy(false);
    setStepInfo(null);
  }, []);

  const stop = useCallback(() => {
    abort.current?.abort();
  }, []);

  return { messages, sessionId, busy, stepInfo, loadingSession, send, loadSession, reset, stop };
}

export type Chat = ReturnType<typeof useChat>;
