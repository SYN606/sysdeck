import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Cpu,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  Search,
  Skull,
  Square,
  X,
} from "lucide-react";
import AreaSparkline from "../components/AreaSparkline";
import ConfirmModal from "../components/ConfirmModal";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import { isEditableTarget } from "../utils/contextMenu";
import { formatBytes } from "../utils/format";
import type { UserIdentity } from "../types";

interface CoreCPU {
  id: string;
  percent: number;
}

interface ProcessInfo {
  pid: number;
  ppid: number;
  user: string;
  state: string;
  threads: number;
  cpu_pct: number;
  mem_pct: number;
  rss_kb: number;
  name: string;
  command: string;
}

interface ProcessSnapshot {
  cpu_percent: number;
  cores: CoreCPU[];
  mem_total_kb: number;
  mem_used_kb: number;
  mem_cached_kb: number;
  swap_total_kb: number;
  swap_used_kb: number;
  disk_read_bps: number;
  disk_write_bps: number;
  process_count: number;
  processes: ProcessInfo[];
}

type SortKey = "cpu_pct" | "mem_pct" | "pid" | "user" | "name";

const ProcessRow = memo(function ProcessRow({
  p,
  isAdmin,
  onSignal,
}: {
  p: ProcessInfo;
  isAdmin: boolean;
  onSignal: (pid: number, name: string, sig: "TERM" | "KILL") => void;
}) {
  return (
    <tr className="perf-row hover:bg-white/[0.03]">
      <td className="px-3 py-2 text-zinc-300 sm:px-4">{p.pid}</td>
      <td className="hidden px-3 py-2 text-zinc-300 md:table-cell">{p.user}</td>
      <td className="px-3 py-2">
        <span className={p.cpu_pct > 25 ? "font-semibold text-brand" : "text-zinc-200"}>
          {p.cpu_pct.toFixed(1)}%
        </span>
      </td>
      <td className="px-3 py-2 text-emerald-300">{p.mem_pct.toFixed(1)}%</td>
      <td className="hidden px-3 py-2 text-zinc-400 md:table-cell">{formatBytes(p.rss_kb * 1024)}</td>
      <td className="hidden px-3 py-2 text-zinc-400 lg:table-cell">{p.threads}</td>
      <td className="hidden px-3 py-2 text-zinc-400 lg:table-cell">{p.state}</td>
      <td className="max-w-[140px] truncate px-3 py-2 text-zinc-200 sm:max-w-md" title={p.command}>
        {p.command}
      </td>
      {isAdmin && (
        <td className="px-4 py-2 text-right">
          {p.pid > 1 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSignal(p.pid, p.name, "TERM")}
                title="Send SIGTERM"
                className="rounded-lg border border-white/10 bg-white/[0.05] p-1 text-zinc-300 hover:bg-white/15"
              >
                <Square className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onSignal(p.pid, p.name, "KILL")}
                title="Send SIGKILL"
                className="rounded-lg border border-red-400/25 bg-red-500/15 p-1 text-red-300 hover:bg-red-500/25"
              >
                <Skull className="h-3 w-3" />
              </button>
            </div>
          )}
        </td>
      )}
    </tr>
  );
});

export default function ProcessesPage({ currentUser }: { currentUser: UserIdentity }) {
  const [snap, setSnap] = useState<ProcessSnapshot | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [memHistory, setMemHistory] = useState<number[]>([]);
  const [diskHistory, setDiskHistory] = useState<number[]>([]);
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("cpu_pct");
  const [sortDesc, setSortDesc] = useState(true);
  const [error, setError] = useState("");
  const [confirmKill, setConfirmKill] = useState<{ pid: number; name: string; sig: "TERM" | "KILL" } | null>(null);
  const [signaling, setSignaling] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const poll = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/processes", { signal });
      if (!res.ok) {
        setError((await res.text()) || "Failed to load process metrics");
        return;
      }
      const data: ProcessSnapshot = await res.json();
      setSnap(data);
      setError("");
      setCpuHistory((h) => [...h.slice(-39), data.cpu_percent]);
      const memPct = data.mem_total_kb > 0 ? (data.mem_used_kb / data.mem_total_kb) * 100 : 0;
      setMemHistory((h) => [...h.slice(-39), memPct]);
      const diskMB = (data.disk_read_bps + data.disk_write_bps) / (1024 * 1024);
      setDiskHistory((h) => [...h.slice(-39), diskMB]);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof Error ? err.message : "Failed to load processes");
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    poll(controller.signal);
    if (paused) return () => controller.abort();
    const id = window.setInterval(() => {
      if (!document.hidden) poll(controller.signal);
    }, 1500);
    const onVis = () => {
      if (!document.hidden) poll(controller.signal);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      controller.abort();
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [poll, paused]);

  const handleSignalClick = useCallback((pid: number, name: string, sig: "TERM" | "KILL") => {
    setConfirmKill({ pid, name, sig });
  }, []);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDesc((d) => !d);
    } else {
      setSortBy(key);
      setSortDesc(key === "cpu_pct" || key === "mem_pct" || key === "pid");
    }
  };

  const filteredProcs = useMemo(() => {
    if (!snap) return [];
    const q = filter.trim().toLowerCase();
    const list = q
      ? snap.processes.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.command.toLowerCase().includes(q) ||
            p.user.toLowerCase().includes(q) ||
            String(p.pid).includes(q)
        )
      : [...snap.processes];

    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "cpu_pct") cmp = a.cpu_pct - b.cpu_pct;
      else if (sortBy === "mem_pct") cmp = a.mem_pct - b.mem_pct;
      else if (sortBy === "pid") cmp = a.pid - b.pid;
      else if (sortBy === "user") cmp = a.user.localeCompare(b.user);
      else cmp = a.name.localeCompare(b.name);
      return sortDesc ? -cmp : cmp;
    });
    return list;
  }, [snap, filter, sortBy, sortDesc]);

  const sendSignal = async () => {
    if (!confirmKill) return;
    setSignaling(true);
    setError("");
    try {
      const res = await fetch("/api/processes/signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pid: confirmKill.pid, signal: confirmKill.sig }),
      });
      if (!res.ok) {
        setError((await res.text()) || "Failed to signal process");
        return;
      }
      setConfirmKill(null);
      poll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Signal failed");
    } finally {
      setSignaling(false);
    }
  };

  const memPct = snap && snap.mem_total_kb > 0 ? (snap.mem_used_kb / snap.mem_total_kb) * 100 : 0;

  const menuItems: ContextMenuItem[] = [
    { label: "Refresh Processes", icon: RefreshCw, onClick: () => poll() },
    {
      label: paused ? "Resume Live Polling" : "Pause Live Polling",
      icon: paused ? Play : Pause,
      onClick: () => setPaused((p) => !p),
    },
    ...(filter
      ? [{ label: "Clear Filter", icon: X, onClick: () => setFilter(""), dividerBefore: true }]
      : []),
  ];

  return (
    <div
      className="flex h-full min-h-0 flex-col gap-4"
      onContextMenu={(e) => {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {error && (
        <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-4 py-2.5 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* btop-style Live Resource Graphs */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* CPU + Per-Core Bars */}
        <div className="liquid-glass rounded-2xl p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <Cpu className="h-4 w-4 text-brand" />
              CPU Utilization
            </div>
            <span className="font-mono text-lg font-bold text-white">
              {snap ? `${snap.cpu_percent.toFixed(1)}%` : "—"}
            </span>
          </div>
          <AreaSparkline
            data={cpuHistory}
            max={100}
            strokeColor="var(--color-brand, #ff6b00)"
            fillId="proc-cpu-fill"
            gradientFrom="rgba(255,107,0,0.35)"
            gradientTo="rgba(255,107,0,0.02)"
          />
          {snap && snap.cores.length > 0 && (
            <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-4">
              {snap.cores.slice(0, 16).map((c) => (
                <div key={c.id} className="space-y-0.5">
                  <div className="flex justify-between font-mono text-[10px] text-zinc-400">
                    <span>{c.id}</span>
                    <span>{c.percent.toFixed(0)}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-brand transition-all duration-300"
                      style={{ width: `${Math.min(100, c.percent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Memory & Swap */}
        <div className="liquid-glass rounded-2xl p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <Activity className="h-4 w-4 text-emerald-400" />
              Memory &amp; Swap
            </div>
            <span className="font-mono text-lg font-bold text-white">
              {memPct.toFixed(1)}%
            </span>
          </div>
          <AreaSparkline
            data={memHistory}
            max={100}
            strokeColor="#34d399"
            fillId="proc-mem-fill"
            gradientFrom="rgba(52,211,153,0.35)"
            gradientTo="rgba(52,211,153,0.02)"
          />
          {snap && (
            <div className="mt-3 space-y-1.5 font-mono text-xs text-zinc-300">
              <div className="flex justify-between">
                <span className="text-zinc-400">RAM</span>
                <span>
                  {formatBytes(snap.mem_used_kb * 1024)} / {formatBytes(snap.mem_total_kb * 1024)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Cached</span>
                <span>{formatBytes(snap.mem_cached_kb * 1024)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Swap</span>
                <span>
                  {snap.swap_total_kb > 0
                    ? `${formatBytes(snap.swap_used_kb * 1024)} / ${formatBytes(snap.swap_total_kb * 1024)}`
                    : "None"}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Disk I/O */}
        <div className="liquid-glass rounded-2xl p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <HardDrive className="h-4 w-4 text-sky-400" />
              Disk I/O
            </div>
            <span className="font-mono text-xs text-zinc-300">
              {snap ? `${snap.process_count} tasks` : "—"}
            </span>
          </div>
          <AreaSparkline
            data={diskHistory}
            max={Math.max(10, ...diskHistory)}
            strokeColor="#38bdf8"
            fillId="proc-disk-fill"
            gradientFrom="rgba(56,189,248,0.35)"
            gradientTo="rgba(56,189,248,0.02)"
          />
          {snap && (
            <div className="mt-3 space-y-1.5 font-mono text-xs text-zinc-300">
              <div className="flex justify-between">
                <span className="text-zinc-400">Read</span>
                <span className="text-sky-300">{formatBytes(snap.disk_read_bps)}/s</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Write</span>
                <span className="text-amber-300">{formatBytes(snap.disk_write_bps)}/s</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Process Table */}
      <div className="liquid-glass flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-500" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter by PID, user, or command..."
              className="w-full rounded-xl border border-white/10 bg-black/45 py-1.5 pr-8 pl-9 text-sm text-white placeholder-zinc-500 outline-none focus:border-brand/70"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter("")}
                className="absolute top-2 right-2.5 text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
            >
              {paused ? <Play className="h-3.5 w-3.5 text-emerald-400" /> : <Pause className="h-3.5 w-3.5 text-brand" />}
              {paused ? "Resume" : "Live (1.5s)"}
            </button>
            <button
              type="button"
              onClick={() => poll()}
              className="rounded-xl border border-white/15 bg-white/[0.06] p-1.5 text-zinc-300 hover:bg-white/10"
              title="Refresh now"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-white/10 bg-[#0d0d12]/95 text-[11px] uppercase tracking-wider text-zinc-400 backdrop-blur">
              <tr>
                <th className="cursor-pointer px-3 py-2.5 hover:text-white sm:px-4" onClick={() => toggleSort("pid")}>
                  PID {sortBy === "pid" ? (sortDesc ? "↓" : "↑") : ""}
                </th>
                <th className="hidden cursor-pointer px-3 py-2.5 hover:text-white md:table-cell" onClick={() => toggleSort("user")}>
                  User {sortBy === "user" ? (sortDesc ? "↓" : "↑") : ""}
                </th>
                <th className="cursor-pointer px-3 py-2.5 hover:text-white" onClick={() => toggleSort("cpu_pct")}>
                  CPU% {sortBy === "cpu_pct" ? (sortDesc ? "↓" : "↑") : ""}
                </th>
                <th className="cursor-pointer px-3 py-2.5 hover:text-white" onClick={() => toggleSort("mem_pct")}>
                  MEM% {sortBy === "mem_pct" ? (sortDesc ? "↓" : "↑") : ""}
                </th>
                <th className="hidden px-3 py-2.5 md:table-cell">RSS</th>
                <th className="hidden px-3 py-2.5 lg:table-cell">THR</th>
                <th className="hidden px-3 py-2.5 lg:table-cell">S</th>
                <th className="cursor-pointer px-3 py-2.5 hover:text-white" onClick={() => toggleSort("name")}>
                  Command {sortBy === "name" ? (sortDesc ? "↓" : "↑") : ""}
                </th>
                {currentUser.is_admin && <th className="px-4 py-2.5 text-right">Signal</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] font-mono">
              {filteredProcs.map((p) => (
                <ProcessRow
                  key={p.pid}
                  p={p}
                  isAdmin={currentUser.is_admin}
                  onSignal={handleSignalClick}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {confirmKill && (
        <ConfirmModal
          title={`Send SIG${confirmKill.sig} to ${confirmKill.name} (${confirmKill.pid})?`}
          message={
            confirmKill.sig === "KILL"
              ? "SIGKILL immediately terminates the process without cleanup."
              : "SIGTERM requests the process to shut down gracefully."
          }
          confirmLabel={`Send SIG${confirmKill.sig}`}
          danger={confirmKill.sig === "KILL"}
          loading={signaling}
          onConfirm={sendSignal}
          onClose={() => setConfirmKill(null)}
        />
      )}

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
