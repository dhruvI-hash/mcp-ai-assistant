export type Tool = {
  name: string;
  full_name: string;
  description: string;
  read_only: boolean;
  schema?: {
    type?: string;
    properties?: Record<string, { type?: string; description?: string; default?: unknown; enum?: unknown[] }>;
    required?: string[];
  };
};

export type Server = { name: string; status: string; tools: Tool[] };
export type Integration = { name: string; live: boolean; detail: string };
export type ProviderInfo = { id: string; label: string; model: string; active: boolean };

export type Status = {
  model: string;
  active_provider: string;
  providers: ProviderInfo[];
  ready: boolean;
  require_approval: boolean;
  max_steps: number;
  tool_count: number;
  session_count: number;
  report_count: number;
  integrations: Integration[];
  servers: Server[];
};

export type Point = { label: string; value: number };
export type Totals = { revenue: number; orders: number; units: number; average_order: number };
export type TargetRow = { label: string; actual: number; target: number; attainment: number };
export type CrmSummary = {
  total_customers: number;
  at_risk_customers: number;
  open_deals: number;
  open_pipeline_value: number;
  at_risk_deal_value: number;
  at_risk_deal_count: number;
};

export type Dashboard = {
  period: string;
  months: number;
  current: Totals;
  previous: Totals;
  trend: Point[];
  regions: Point[];
  products: Point[];
  customers: Point[];
  targets?: TargetRow[];
  pipeline: (Point & { deals: number })[];
  crm_summary?: CrmSummary;
  messages: { channel: string; user: string; text: string; time?: string }[];
  errors: string[];
};

export type Report = {
  name: string;
  title: string;
  created: string;
  size_bytes?: number;
  word_count?: number;
  excerpt?: string;
};

export type SessionSummary = {
  id: string;
  title: string;
  updated_at: string;
  created_at: string;
  message_count: number;
  tool_calls: number;
};

export type ToolPart = {
  kind: "tool";
  id: string;
  name: string;
  server?: string;
  read_only?: boolean;
  args: unknown;
  state: "running" | "waiting" | "done" | "failed" | "stopped";
  approvalId?: string;
  result?: unknown;
  durationMs?: number;
};
export type Part = { kind: "text"; text: string } | { kind: "error"; text: string } | ToolPart;
export type ChatMessage = { role: "user" | "assistant"; parts: Part[]; seconds?: number };

export type SessionDetail = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: ChatMessage[];
};

export type AgentEvent =
  | { type: "session"; session_id: string }
  | { type: "step"; step: number; max_steps: number }
  | { type: "text"; delta: string }
  | { type: "tool_start"; id: string; tool: string; server?: string; read_only?: boolean; arguments: unknown }
  | { type: "approval"; id: string; approval_id: string; tool?: string; server?: string; arguments?: unknown }
  | { type: "tool_end"; id: string; ok: boolean; result: unknown; duration_ms?: number }
  | { type: "error"; message: string }
  | { type: "done" };

export type CrmCustomer = {
  name: string;
  industry: string;
  region: string;
  tier: string;
  owner: string;
  health: string;
};
export type CrmDeal = {
  id: string;
  customer: string;
  product: string;
  stage: string;
  amount: number;
  expected_close: string;
};
export type PipelineStage = { stage: string; deals: number; amount: number };
export type WorkspaceCRM = { customers: CrmCustomer[]; deals: CrmDeal[]; pipeline: PipelineStage[] };
export type WorkspaceSheet = { name: string; rows: string[][]; error: string | null };
export type WorkspaceSlackChannel = {
  name: string;
  messages: { user: string; text: string; time?: string }[];
  error: string | null;
};
export type WorkspaceDbTable = {
  name: string;
  columns: { column: string; type: string }[];
  row_count: number | null;
  rows: Record<string, unknown>[];
};

async function request(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? `Request failed (${response.status})`);
  }
  return response;
}

const json = (body: unknown, method = "POST"): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const getStatus = async (): Promise<Status> => (await request("/api/status")).json();
export const updateSettings = async (patch: { provider?: string; require_approval?: boolean }): Promise<Status> =>
  (await request("/api/settings", json(patch))).json();

export const getDashboard = async (months = 1): Promise<Dashboard> =>
  (await request(`/api/dashboard?months=${months}`)).json();

export const getSessions = async (): Promise<SessionSummary[]> => (await request("/api/sessions")).json();
export const getSession = async (id: string): Promise<SessionDetail> =>
  (await request(`/api/sessions/${encodeURIComponent(id)}`)).json();
export const renameSession = async (id: string, title: string) =>
  (await request(`/api/sessions/${encodeURIComponent(id)}`, json({ title }, "PATCH"))).json();
export const deleteSession = async (id: string) =>
  (await request(`/api/sessions/${encodeURIComponent(id)}`, { method: "DELETE" })).json();

export const getReports = async (): Promise<Report[]> => (await request("/api/reports")).json();
export const reportUrl = (name: string) => `/api/reports/${encodeURIComponent(name)}`;
export const getReport = async (name: string) => (await request(reportUrl(name))).text();
export const deleteReport = async (name: string) =>
  (await request(reportUrl(name), { method: "DELETE" })).json();

export const sendApproval = async (id: string, approved: boolean) => {
  await request(`/api/approvals/${id}`, json({ approved }));
};

export const callTool = async (
  fullName: string,
  args: Record<string, unknown>,
): Promise<{ ok: boolean; result: unknown; duration_ms: number; tool: string }> =>
  (await request(`/api/tools/${encodeURIComponent(fullName)}/call`, json({ arguments: args }))).json();

export const getWorkspaceCRM = async (): Promise<WorkspaceCRM> => (await request("/api/workspace/crm")).json();
export const getWorkspaceSheets = async (): Promise<{ sheets: WorkspaceSheet[]; error?: string }> =>
  (await request("/api/workspace/sheets")).json();
export const getWorkspaceSlack = async (): Promise<{ channels: WorkspaceSlackChannel[]; error?: string }> =>
  (await request("/api/workspace/slack")).json();
export const postSlackMessage = async (channel: string, text: string) =>
  (await request(`/api/workspace/slack/${encodeURIComponent(channel)}`, json({ text }))).json();
export const getWorkspaceDatabase = async (): Promise<{ tables: WorkspaceDbTable[]; error?: string }> =>
  (await request("/api/workspace/database")).json();

/** POST a message and read the server-sent events from the response body. */
export async function streamChat(
  message: string,
  sessionId: string | null,
  onEvent: (event: AgentEvent) => void,
  signal: AbortSignal,
) {
  const response = await request("/api/chat", { ...json({ message, session_id: sessionId }), signal });
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    const frames = buffer.split("\n\n");
    buffer = frames.pop()!;
    for (const frame of frames) {
      if (frame.startsWith("data: ")) onEvent(JSON.parse(frame.slice(6)));
    }
  }
}
