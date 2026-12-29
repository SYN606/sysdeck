import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  Cog,
  Copy,
  Cpu,
  FolderOpen,
  HardDrive,
  History,
  KeyRound,
  LogIn,
  Pencil,
  Power,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Server,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import AreaSparkline from "../components/AreaSparkline";
import ConfirmModal from "../components/ConfirmModal";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import Modal from "../components/Modal";
import OsLogo from "../components/OsLogo";
import { isEditableTarget } from "../utils/contextMenu";
import type { MetricsSnapshot, UserIdentity } from "../types";

const MAX_POINTS = 30;

function formatUptime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const hrs = Math.floor(mins / 60);
  const days = Math.floor(hrs / 24);
  if (days > 0) return `${days}d ${hrs % 24}h ${mins % 60}m`;
  if (hrs > 0) return `${hrs}h ${mins % 60}m`;
  return `${mins}m`;
}

interface OverviewPageProps {
  currentUser: UserIdentity;
}

export default function OverviewPage({ currentUser }: OverviewPageProps) {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [memHistory, setMemHistory] = useState<number[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [logSource, setLogSource] = useState("journald");
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [error, setError] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  // Interactive modals (Hostname edit, SSH Keys, Power confirmation)
  const [showHostnameModal, setShowHostnameModal] = useState(false);
  const [newHostname, setNewHostname] = useState("");
  const [savingHostname, setSavingHostname] = useState(false);

  const [showSSHModal, setShowSSHModal] = useState(false);
  const [sshKeys, setSshKeys] = useState<string[]>([]);
  const [loadingSSH, setLoadingSSH] = useState(false);

  const [confirmPower, setConfirmPower] = useState<"reboot" | "poweroff" | null>(null);
  const [powerBusy, setPowerBusy] = useState(false);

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
    const id = window.setInterval(() => {
      if (!document.hidden) loadMetrics();
    }, 2000);
    const onVis = () => {
      if (!document.hidden) loadMetrics();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      controller.abort();
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [loadLogs]);

  const openSSHKeys = async () => {
    setShowSSHModal(true);
    setLoadingSSH(true);
    try {
      const res = await fetch("/api/system/ssh-keys");
      if (res.ok) {
        const d = await res.json();
        setSshKeys(d.keys ?? []);
      }
    } finally {
      setLoadingSSH(false);
    }
  };

  const handleSaveHostname = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHostname(true);
    setError("");
    try {
      const res = await fetch("/api/system/hostname", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hostname: newHostname }),
      });
      if (!res.ok) {
        setError((await res.text()) || "Failed to update hostname");
        return;
      }
      setShowHostnameModal(false);
      document.title = `SysDeck · ${newHostname.trim()}`;
    } finally {
      setSavingHostname(false);
    }
  };

  const executePower = async () => {
    if (!confirmPower) return;
    setPowerBusy(true);
    setError("");
    try {
      const res = await fetch("/api/system/power", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: confirmPower }),
      });
      if (!res.ok) {
        setError((await res.text()) || `Failed to ${confirmPower}`);
      }
      setConfirmPower(null);
    } finally {
      setPowerBusy(false);
    }
  };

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
      className="flex flex-col gap-4 lg:h-full lg:min-h-0"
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

      {/* Top Host Header Bar (Cockpit-inspired + Liquid Glass) */}
      <section className="liquid-glass relative flex shrink-0 flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl px-6 py-4">
        <div className="pointer-events-none absolute -top-14 -right-14 h-44 w-44 rounded-full bg-brand/20 blur-3xl" />
        <div className="relative flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/[0.06] p-2.5">
            <OsLogo osId={metrics.os_id} osIdLike={metrics.os_id_like} className="h-7 w-7" />
          </div>
          <div>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-white">{metrics.hostname}</h1>
              <span className="text-sm text-zinc-300">
                running <strong className="font-semibold text-white">{metrics.distribution}</strong>
              </span>
            </div>
            <p className="mt-0.5 font-mono text-xs text-zinc-400">
              Kernel {metrics.kernel} · {metrics.arch} · {metrics.num_cpu} vCPU
            </p>
          </div>
        </div>

        {currentUser.is_admin && (
          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmPower("reboot")}
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/15 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reboot
            </button>
            <button
              type="button"
              onClick={() => setConfirmPower("poweroff")}
              className="flex items-center gap-1.5 rounded-xl border border-red-400/30 bg-red-500/15 px-3.5 py-2 text-xs font-medium text-red-200 transition hover:bg-red-500/25"
            >
              <Power className="h-3.5 w-3.5" />
              Shutdown
            </button>
          </div>
        )}
      </section>

      {/* 2x2 Cockpit-Inspired Bento Grid */}
      <section className="grid shrink-0 grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 1. Health */}
        <div className="liquid-glass flex flex-col justify-between rounded-2xl p-5">
          <div>
            <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-brand" />
              Health
            </h2>

            <div className="divide-y divide-white/[0.07] text-sm">
              <div className="flex items-center justify-between py-2.5">
                <span className="flex items-center gap-2 text-zinc-300">
                  <History className="h-4 w-4 text-zinc-400" />
                  Last System Update
                </span>
                <span className="font-mono text-xs text-zinc-200">
                  {metrics.last_update || "Unknown"}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="flex items-center gap-2 text-zinc-300">
                  <LogIn className="h-4 w-4 text-zinc-400" />
                  Last Login
                </span>
                <div className="text-right">
                  <div className="font-mono text-xs text-zinc-200">
                    {metrics.last_login || "Current"}
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate("/logs")}
                    className="text-xs text-brand hover:underline"
                  >
                    View login &amp; auth logs
                  </button>
                </div>
              </div>

              <div className="py-2.5">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-zinc-300">
                    <HardDrive className="h-4 w-4 text-zinc-400" />
                    Root Storage (/)
                  </span>
                  <span className="font-mono text-zinc-200">
                    {metrics.disk_used_gb.toFixed(1)} / {metrics.disk_total_gb.toFixed(1)} GB ({diskPct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand to-brand-secondary transition-all duration-500"
                    style={{ width: `${Math.min(100, diskPct)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Usage (Live CPU & Memory Sparklines + Bars) */}
        <div className="liquid-glass flex flex-col justify-between rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <Activity className="h-4 w-4 text-brand" />
              Usage
            </h2>
            <span className="font-mono text-xs text-zinc-400">
              Load {metrics.load_1} · {metrics.load_5} · {metrics.load_15}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-black/30 p-3">
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-zinc-300">
                  <Cpu className="h-3.5 w-3.5 text-brand" />
                  CPU
                </span>
                <span className="font-mono font-semibold text-white">
                  {metrics.cpu_percent.toFixed(1)}% of {metrics.num_cpu}
                </span>
              </div>
              <AreaSparkline
                data={cpuHistory}
                max={100}
                strokeColor="var(--brand-1)"
                fillId="cpuGrad"
                gradientFrom="var(--brand-1)"
                gradientTo="var(--brand-2)"
              />
            </div>

            <div className="rounded-xl border border-white/10 bg-black/30 p-3">
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="text-zinc-300">Memory</span>
                <span className="font-mono font-semibold text-white">
                  {usedMemGB} / {totalMemGB} GiB
                </span>
              </div>
              <AreaSparkline
                data={memHistory}
                max={100}
                strokeColor="#e4e4e7"
                fillId="memGrad"
                gradientFrom="#ffffff"
                gradientTo="#71717a"
              />
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between text-xs text-zinc-400">
            <span>Memory utilization: {memPct}%</span>
            <button
              type="button"
              onClick={() => navigate("/services")}
              className="text-brand hover:underline"
            >
              Inspect running services
            </button>
          </div>
        </div>

        {/* 3. System Information */}
        <div className="liquid-glass rounded-2xl p-5">
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-white">
            <Server className="h-4 w-4 text-brand" />
            System information
          </h2>
          <div className="divide-y divide-white/[0.07] text-sm">
            <InfoRow label="Model" value={metrics.model || metrics.arch} />
            <InfoRow label="Machine ID" value={metrics.machine_id || "—"} mono />
            <InfoRow label="Uptime" value={formatUptime(metrics.uptime_sec)} />
            <InfoRow label="Architecture" value={`${metrics.os} / ${metrics.arch}`} />
          </div>
        </div>

        {/* 4. Configuration */}
        <div className="liquid-glass rounded-2xl p-5">
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-white">
            <Cog className="h-4 w-4 text-brand" />
            Configuration
          </h2>
          <div className="divide-y divide-white/[0.07] text-sm">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-400">Hostname</span>
              <div className="flex items-center gap-2 font-mono text-xs text-white">
                <span>{metrics.hostname}</span>
                {currentUser.is_admin && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewHostname(metrics.hostname);
                      setShowHostnameModal(true);
                    }}
                    className="inline-flex items-center gap-1 text-brand hover:underline"
                  >
                    <Pencil className="h-3 w-3" />
                    edit
                  </button>
                )}
              </div>
            </div>

            <InfoRow label="System time" value={metrics.system_time || "—"} />
            <InfoRow label="Performance profile" value={metrics.perf_profile || "Default"} />

            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-400">Secure shell keys</span>
              <button
                type="button"
                onClick={openSSHKeys}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Show fingerprints
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Full-width Live System Logs */}
      <section className="liquid-glass flex min-h-[200px] flex-1 flex-col overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-5 py-3">
          <div className="flex items-center gap-2">
            <ScrollText className="h-4 w-4 text-brand" />
            <h2 className="text-sm font-semibold text-white">Recent System Logs</h2>
            <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-zinc-400">
              {logSource}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate("/logs")}
              className="rounded-lg border border-white/15 bg-white/[0.05] px-3 py-1 text-xs text-zinc-200 transition hover:bg-white/15"
            >
              View all logs
            </button>
            <button
              onClick={loadLogs}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-3 py-1 text-xs text-zinc-200 transition hover:bg-white/15"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        <div
          style={{
            fontFamily:
              '"FiraCode Nerd Font Mono", "FiraCode Nerd Font", "Fira Code", monospace',
          }}
          className="min-h-0 flex-1 overflow-y-auto bg-[#07070a]/90 p-4 text-xs leading-relaxed"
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

      {/* Edit Hostname Modal */}
      {showHostnameModal && (
        <Modal
          title="Change Hostname"
          onClose={() => setShowHostnameModal(false)}
          maxWidthClass="max-w-sm"
        >
          <form onSubmit={handleSaveHostname} className="space-y-4 text-sm">
            <div>
              <label className="mb-1.5 block text-xs text-zinc-300">Pretty / System Hostname</label>
              <input
                value={newHostname}
                onChange={(e) => setNewHostname(e.target.value)}
                required
                autoFocus
                className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 font-mono text-white outline-none focus:border-brand/80"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowHostnameModal(false)}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs text-zinc-300 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingHostname}
                className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                {savingHostname ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* SSH Host Key Fingerprints Modal */}
      {showSSHModal && (
        <Modal
          title="SSH Host Key Fingerprints"
          onClose={() => setShowSSHModal(false)}
          maxWidthClass="max-w-xl"
        >
          <div className="space-y-2 font-mono text-xs text-zinc-200">
            {loadingSSH ? (
              <div className="text-zinc-400">Reading host keys...</div>
            ) : sshKeys.length === 0 ? (
              <div className="text-zinc-500">No SSH host public keys found in /etc/ssh.</div>
            ) : (
              sshKeys.map((k, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-white/10 bg-black/50 px-3 py-2 break-all"
                >
                  {k}
                </div>
              ))
            )}
          </div>
        </Modal>
      )}

      {confirmPower && (
        <ConfirmModal
          title={confirmPower === "reboot" ? "Reboot system now?" : "Shut down system now?"}
          message={
            confirmPower === "reboot"
              ? "All active sessions will disconnect while the server restarts."
              : "The server will power off and become unreachable until turned back on."
          }
          confirmLabel={confirmPower === "reboot" ? "Reboot" : "Shutdown"}
          loading={powerBusy}
          onConfirm={executePower}
          onClose={() => setConfirmPower(null)}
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

function InfoRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <span className="shrink-0 text-zinc-400">{label}</span>
      <span className={`truncate text-right text-zinc-100 ${mono ? "font-mono text-xs" : "text-sm"}`}>
        {value}
      </span>
    </div>
  );
}
