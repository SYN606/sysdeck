import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  Clock,
  Cog,
  Copy,
  Cpu,
  FolderOpen,
  HardDrive,
  History,
  LogIn,
  RefreshCw,
  ScrollText,
  Terminal,
} from "lucide-react";
import AreaSparkline from "../components/AreaSparkline";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import OsLogo from "../components/OsLogo";
import { isEditableTarget } from "../utils/contextMenu";
import type { MetricsSnapshot } from "../types";

const MAX_POINTS = 30;

function formatUptime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const hrs = Math.floor(mins / 60);
  const days = Math.floor(hrs / 24);
  if (days > 0) return `${days}d ${hrs % 24}h`;
  if (hrs > 0) return `${hrs}h ${mins % 60}m`;
  return `${mins}m`;
}

export default function OverviewPage() {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [memHistory, setMemHistory] = useState<number[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [logSource, setLogSource] = useState("journald");
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [error, setError] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await fetch("/api/system/logs");
      if (!res.ok) {
        setError(`Failed to load logs (${res.status})`);
        return;
      }
      const d = await res.json();
      setLogSource(d.source ?? "system");
      setLogs(d.lines ?? []);
    } catch {
      setError("Network error while loading system logs.");
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const loadMetrics = async () => {
      try {
        const res = await fetch("/api/metrics", { signal: controller.signal });
        if (!res.ok) {
          setError(`Failed to load metrics (${res.status})`);
          return;
        }
        const d: MetricsSnapshot = await res.json();
        setMetrics(d);
        setError("");

        const usedMem = d.mem_total_kb - d.mem_avail_kb;
        const memPct = d.mem_total_kb ? (usedMem / d.mem_total_kb) * 100 : 0;

        setCpuHistory((prev) => [...prev.slice(-(MAX_POINTS - 1)), d.cpu_percent]);
        setMemHistory((prev) => [...prev.slice(-(MAX_POINTS - 1)), memPct]);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setError("Connection lost while polling system metrics.");
        }
      }
    };

    loadMetrics();
    loadLogs();
    const id = setInterval(loadMetrics, 2000);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [loadLogs]);

  if (!metrics) {
    return (
      <div className="p-2 text-sm text-zinc-400">
        {error ? <span className="text-red-300">{error}</span> : "Loading system telemetry..."}
      </div>
    );
  }

  const usedMemKB = metrics.mem_total_kb - metrics.mem_avail_kb;
  const usedMemGB = (usedMemKB / 1024 / 1024).toFixed(2);
  const totalMemGB = (metrics.mem_total_kb / 1024 / 1024).toFixed(2);
  const memPct = metrics.mem_total_kb
    ? Math.round((usedMemKB / metrics.mem_total_kb) * 100)
    : 0;

  const diskPct = metrics.disk_total_gb
    ? Math.round((metrics.disk_used_gb / metrics.disk_total_gb) * 100)
    : 0;

  const menuItems: ContextMenuItem[] = [
    { label: "Refresh Logs", icon: RefreshCw, onClick: loadLogs },
    {
      label: "Copy Host & OS Info",
      icon: Copy,
      onClick: () =>
        navigator.clipboard?.writeText(
          `${metrics.hostname} · ${metrics.distribution} · Kernel ${metrics.kernel}`
        ),
    },
    { label: "Open Files", icon: FolderOpen, onClick: () => navigate("/files"), dividerBefore: true },
    { label: "Open Terminal", icon: Terminal, onClick: () => navigate("/terminal") },
    { label: "Open Services", icon: Cog, onClick: () => navigate("/services") },
  ];

  return (
    <div
      className="flex flex-col gap-4 lg:h-[calc(100vh-6.25rem)]"
      onContextMenu={(e) => {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {error && (
        <div className="shrink-0 rounded-xl border border-red-400/30 bg-red-500/15 px-4 py-2 text-xs text-red-200">
          {error}
        </div>
      )}
      {/* Highlighted OS Hero Banner */}
      <section className="liquid-glass relative shrink-0 overflow-hidden rounded-2xl p-6">
        <div className="pointer-events-none absolute -top-16 -right-16 h-56 w-56 rounded-full bg-brand/20 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/[0.06] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]">
              <OsLogo osId={metrics.os_id} osIdLike={metrics.os_id_like} className="h-10 w-10" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-white">
                  {metrics.distribution}
                </h1>
                <span className="rounded-full border border-brand/40 bg-brand/15 px-2.5 py-0.5 text-xs font-medium text-brand">
                  {metrics.hostname}
                </span>
              </div>
              <p className="mt-1 font-mono text-xs text-zinc-400">
                Kernel {metrics.kernel} · {metrics.arch} · {metrics.num_cpu} vCPU
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <MiniStat icon={Clock} label="Uptime" value={formatUptime(metrics.uptime_sec)} />
            <MiniStat icon={History} label="Last Update" value={metrics.last_update || "Unknown"} />
            <MiniStat icon={LogIn} label="Last Login" value={metrics.last_login || "Current"} />
          </div>
        </div>
      </section>

      {/* Live Area Graphs + Storage */}
      <section className="grid shrink-0 grid-cols-1 gap-4 lg:grid-cols-3">
        {/* CPU Live Graph */}
        <div className="liquid-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
                <Cpu className="h-4 w-4 text-brand" />
                CPU Utilization
              </div>
              <div className="mt-1 text-2xl font-semibold text-white">
                {metrics.cpu_percent.toFixed(1)}%
              </div>
            </div>
            <div className="text-right font-mono text-xs text-zinc-400">
              <div>Load Avg</div>
              <div className="mt-0.5 text-zinc-200">
                {metrics.load_1} · {metrics.load_5} · {metrics.load_15}
              </div>
            </div>
          </div>

          <div className="mt-4">
            <AreaSparkline
              data={cpuHistory}
              strokeColor="var(--brand-1)"
              fillId="cpuAreaGrad"
              gradientFrom="var(--brand-1)"
              gradientTo="var(--brand-1)"
            />
          </div>
        </div>

        {/* Memory Live Graph */}
        <div className="liquid-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
                <Activity className="h-4 w-4 text-sky-400" />
                Memory Usage
              </div>
              <div className="mt-1 text-2xl font-semibold text-white">
                {memPct}%
              </div>
            </div>
            <div className="text-right font-mono text-xs text-zinc-400">
              <div>Allocated</div>
              <div className="mt-0.5 text-zinc-200">
                {usedMemGB} / {totalMemGB} GB
              </div>
            </div>
          </div>

          <div className="mt-4">
            <AreaSparkline
              data={memHistory}
              strokeColor="#38bdf8"
              fillId="memAreaGrad"
              gradientFrom="#38bdf8"
              gradientTo="#38bdf8"
            />
          </div>
        </div>

        {/* Root Storage Card */}
        <div className="liquid-card flex flex-col justify-between rounded-2xl p-5">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
                <HardDrive className="h-4 w-4 text-emerald-400" />
                Root Storage (/)
              </div>
              <span className="rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 font-mono text-xs text-zinc-200">
                {diskPct}%
              </span>
            </div>
            <div className="mt-2 text-2xl font-semibold text-white">
              {metrics.disk_used_gb.toFixed(1)} GB
              <span className="ml-1.5 text-sm font-normal text-zinc-400">
                of {metrics.disk_total_gb.toFixed(1)} GB
              </span>
            </div>
          </div>

          <div className="mt-6 space-y-2">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-brand via-brand-secondary to-emerald-400 transition-all"
                style={{ width: `${diskPct}%` }}
              />
            </div>
            <div className="flex justify-between text-xs text-zinc-400">
              <span>Used: {metrics.disk_used_gb.toFixed(1)} GB</span>
              <span>
                Free: {(metrics.disk_total_gb - metrics.disk_used_gb).toFixed(1)} GB
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* System Logs Panel — stretches to fill remaining height & full width */}
      <section className="liquid-glass flex min-h-64 flex-1 flex-col overflow-hidden rounded-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-white/[0.03] px-5 py-3">
          <div className="flex items-center gap-2.5">
            <ScrollText className="h-4 w-4 text-brand" />
            <h2 className="text-sm font-semibold text-white">Recent System Logs</h2>
            <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-zinc-400">
              {logSource}
            </span>
          </div>
          <button
            onClick={loadLogs}
            className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/15"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        <div
          className="min-h-0 flex-1 overflow-auto bg-black/45 p-4 font-mono text-xs leading-relaxed"
          style={{
            fontFamily:
              '"FiraCode Nerd Font Mono", "FiraCode Nerd Font", "Fira Code", monospace',
          }}
        >
          {logs.map((line, i) => {
            const lower = line.toLowerCase();
            const colorClass =
              lower.includes("error") || lower.includes("fail") || lower.includes("crit")
                ? "text-red-300"
                : lower.includes("warn")
                ? "text-amber-300"
                : "text-zinc-300";
            return (
              <div key={i} className={`whitespace-pre-wrap border-b border-white/[0.03] py-0.5 ${colorClass}`}>
                {line}
              </div>
            );
          })}
        </div>
      </section>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

function MiniStat({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-zinc-400">
        <Icon className="h-3.5 w-3.5 text-brand" />
        {label}
      </div>
      <div className="mt-1 truncate text-xs font-semibold text-zinc-100">{value}</div>
    </div>
  );
}
