import { useId, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Point } from "../api";
import Icon from "./Icon";

export type ChartSpec = { title: string; type: "bar" | "line"; data: Point[] };
type ViewMode = "bar" | "line" | "pie" | "ranked" | "table";

export const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
export const full = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
export const money = new Intl.NumberFormat("en", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

const PALETTE = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)"];

type Props = {
  title: string;
  subtitle?: string;
  data: Point[];
  type: "bar" | "line" | "ranked" | "pie";
  currency?: boolean;
};

function downloadCsv(title: string, data: Point[]) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = ["label,value", ...data.map((d) => `${esc(d.label)},${d.value}`)].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "chart"}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Chart({ title, subtitle, data, type, currency }: Props) {
  const [mode, setMode] = useState<ViewMode>(type);
  const gradId = useId().replace(/:/g, "");
  const formatVal = (v: number) => (currency ? money.format(v) : full.format(v));
  const formatAxis = (v: number) => (currency ? "$" + compact.format(v) : compact.format(v));

  const tick = { fill: "var(--muted)", fontSize: 11.5, fontFamily: "var(--font-mono)" };
  const tooltip = (
    <Tooltip
      formatter={(v) => [formatVal(Number(v)), "Value"]}
      cursor={mode === "line" ? { stroke: "var(--baseline)", strokeDasharray: "3 3" } : { fill: "var(--surface-2)" }}
      contentStyle={{
        background: "var(--surface)",
        border: "1px solid var(--border-strong)",
        borderRadius: 10,
        fontSize: 12.5,
        boxShadow: "var(--shadow-md)",
      }}
      labelStyle={{ color: "var(--muted)", marginBottom: 2, fontWeight: 600 }}
      itemStyle={{ color: "var(--text)", fontFamily: "var(--font-mono)" }}
    />
  );

  const max = Math.max(...data.map((d) => d.value), 1);
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);

  return (
    <figure className="card chart">
      <figcaption>
        <div className="chart-title">
          <strong>{title}</strong>
          {subtitle && <span>{subtitle}</span>}
        </div>
        <div className="actions">
          <div className="chart-controls" role="group" aria-label="Chart view">
            <button
              type="button"
              className={mode === "bar" ? "active" : ""}
              onClick={() => setMode("bar")}
              title="Bar chart"
              aria-label="Bar chart"
            >
              <Icon name="bar" size={14} />
            </button>
            <button
              type="button"
              className={mode === "line" ? "active" : ""}
              onClick={() => setMode("line")}
              title="Trend line"
              aria-label="Trend line"
            >
              <Icon name="line" size={14} />
            </button>
            {data.length <= 8 && (
              <button
                type="button"
                className={mode === "pie" ? "active" : ""}
                onClick={() => setMode("pie")}
                title="Donut chart"
                aria-label="Donut chart"
              >
                <Icon name="pie" size={14} />
              </button>
            )}
            <button
              type="button"
              className={mode === "table" ? "active" : ""}
              onClick={() => setMode("table")}
              title="Table view"
              aria-label="Table view"
            >
              <Icon name="table" size={14} />
            </button>
          </div>
          <button
            type="button"
            className="icon-btn sm ghost"
            onClick={() => downloadCsv(title, data)}
            title="Export CSV"
            aria-label="Export CSV"
          >
            <Icon name="download" size={14} />
          </button>
        </div>
      </figcaption>

      {data.length === 0 ? (
        <p className="muted" style={{ padding: "24px 0", textAlign: "center", fontSize: 13 }}>
          No data for this period.
        </p>
      ) : mode === "table" ? (
        <table>
          <thead>
            <tr>
              <th>Label</th>
              {total > 0 && <th style={{ textAlign: "right" }}>Share</th>}
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label}>
                <td>{d.label}</td>
                {total > 0 && (
                  <td style={{ textAlign: "right", color: "var(--muted)", fontFamily: "var(--font-mono)" }}>
                    {((Math.max(0, d.value) / total) * 100).toFixed(1)}%
                  </td>
                )}
                <td style={{ fontFamily: "var(--font-mono)", fontWeight: 600 }}>{formatVal(d.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : mode === "ranked" ? (
        <ul className="ranked">
          {data.map((d) => (
            <li key={d.label}>
              <div className="ranked-row">
                <span>{d.label}</span>
                <b>
                  {formatAxis(d.value)}
                  {total > 0 && (
                    <span className="muted" style={{ fontWeight: 400, marginLeft: 6 }}>
                      {((Math.max(0, d.value) / total) * 100).toFixed(0)}%
                    </span>
                  )}
                </b>
              </div>
              <div className="ranked-track">
                <i style={{ width: `${Math.max((d.value / max) * 100, 2)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : mode === "pie" ? (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(180px, 1fr) minmax(140px, 1fr)", alignItems: "center", gap: 12 }}>
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                nameKey="label"
                innerRadius={56}
                outerRadius={86}
                paddingAngle={3}
                stroke="none"
              >
                {data.map((_, i) => (
                  <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                ))}
              </Pie>
              {tooltip}
            </PieChart>
          </ResponsiveContainer>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8, fontSize: 12.5 }}>
            {data.map((d, i) => (
              <li key={d.label} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 3,
                    background: PALETTE[i % PALETTE.length],
                    flex: "none",
                  }}
                />
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {d.label}
                </span>
                <b style={{ fontFamily: "var(--font-mono)" }}>
                  {total > 0 ? `${((Math.max(0, d.value) / total) * 100).toFixed(0)}%` : formatAxis(d.value)}
                </b>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={240}>
          {mode === "bar" ? (
            <BarChart data={data} margin={{ top: 4, right: 6, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={`bar-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--series-1)" stopOpacity={1} />
                  <stop offset="100%" stopColor="var(--series-2)" stopOpacity={0.85} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: "var(--baseline)" }} minTickGap={8} />
              <YAxis tick={tick} tickLine={false} axisLine={false} width={54} tickFormatter={formatAxis} />
              {tooltip}
              <Bar dataKey="value" fill={`url(#bar-${gradId})`} radius={[6, 6, 0, 0]} maxBarSize={48} />
            </BarChart>
          ) : (
            <AreaChart data={data} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={`area-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: "var(--baseline)" }} minTickGap={8} />
              <YAxis tick={tick} tickLine={false} axisLine={false} width={54} tickFormatter={formatAxis} />
              {tooltip}
              <Area
                dataKey="value"
                type="monotone"
                stroke="var(--series-1)"
                strokeWidth={2.5}
                fill={`url(#area-${gradId})`}
                activeDot={{ r: 5, fill: "var(--series-1)", stroke: "var(--surface)", strokeWidth: 2 }}
              />
            </AreaChart>
          )}
        </ResponsiveContainer>
      )}
    </figure>
  );
}
