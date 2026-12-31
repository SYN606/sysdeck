import { useCallback, useEffect, useState } from "react";
import { CalendarClock, Clock, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import ConfirmModal from "../components/ConfirmModal";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import Modal from "../components/Modal";
import ToggleSwitch from "../components/ToggleSwitch";
import { isEditableTarget } from "../utils/contextMenu";
import type { UserIdentity } from "../types";

interface TimerItem {
  unit: string;
  activates: string;
  next: string;
  last: string;
  enabled: string;
}

interface CronJob {
  id: string;
  schedule: string;
  command: string;
  source: string;
  editable: boolean;
  raw_line: string;
}

const PRESETS = [
  { label: "Every 5 min", value: "*/5 * * * *" },
  { label: "Hourly", value: "@hourly" },
  { label: "Daily (midnight)", value: "@daily" },
  { label: "Weekly", value: "@weekly" },
  { label: "On Boot", value: "@reboot" },
];

export default function TasksPage({ currentUser }: { currentUser: UserIdentity }) {
  const [tab, setTab] = useState<"timers" | "cron">("timers");
  const [timers, setTimers] = useState<TimerItem[]>([]);
  const [crons, setCrons] = useState<CronJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyUnit, setBusyUnit] = useState<string | null>(null);

  const [showAddCron, setShowAddCron] = useState(false);
  const [schedule, setSchedule] = useState("@daily");
  const [command, setCommand] = useState("");
  const [savingCron, setSavingCron] = useState(false);
  const [confirmDeleteCron, setConfirmDeleteCron] = useState<CronJob | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/tasks");
      if (!res.ok) {
        setError((await res.text()) || "Failed to load scheduled tasks");
        return;
      }
      const data = await res.json();
      setTimers(data.timers ?? []);
      setCrons(data.crons ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load scheduled tasks");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const runTimerAction = async (unit: string, action: "start" | "stop" | "enable" | "disable") => {
    setBusyUnit(unit);
    setError("");
    try {
      const res = await fetch("/api/tasks/timer/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unit, action }),
      });
      if (!res.ok) {
        setError((await res.text()) || `Failed to ${action} ${unit}`);
        return;
      }
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Timer action failed");
    } finally {
      setBusyUnit(null);
    }
  };

  const handleCreateCron = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCron(true);
    setError("");
    try {
      const res = await fetch("/api/tasks/cron", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schedule, command }),
      });
      if (!res.ok) {
        setError((await res.text()) || "Failed to create cron job");
        return;
      }
      setCommand("");
      setShowAddCron(false);
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create cron job");
    } finally {
      setSavingCron(false);
    }
  };

  const executeDeleteCron = async () => {
    if (!confirmDeleteCron) return;
    setSavingCron(true);
    try {
      const res = await fetch("/api/tasks/cron", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw_line: confirmDeleteCron.raw_line }),
      });
      if (!res.ok) {
        setError((await res.text()) || "Failed to delete cron job");
        return;
      }
      setConfirmDeleteCron(null);
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete cron job");
    } finally {
      setSavingCron(false);
    }
  };

  const menuItems: ContextMenuItem[] = [
    { label: "Refresh Tasks", icon: RefreshCw, onClick: loadTasks },
    { label: "Systemd Timers", icon: CalendarClock, onClick: () => setTab("timers"), dividerBefore: true },
    { label: "Cron Jobs", icon: Clock, onClick: () => setTab("cron") },
    { label: "Add Cron Job", icon: Plus, onClick: () => setShowAddCron(true), dividerBefore: true },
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

      {/* Header Controls */}
      <div className="liquid-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("timers")}
            className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === "timers"
                ? "liquid-btn-primary"
                : "border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10 hover:text-white"
            }`}
          >
            <CalendarClock className="h-4 w-4" />
            Systemd Timers ({timers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("cron")}
            className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === "cron"
                ? "liquid-btn-primary"
                : "border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10 hover:text-white"
            }`}
          >
            <Clock className="h-4 w-4" />
            Cron Jobs ({crons.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {tab === "cron" && (
            <button
              type="button"
              onClick={() => setShowAddCron(true)}
              className="liquid-btn-primary flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              Add Cron Job
            </button>
          )}
          <button
            type="button"
            onClick={loadTasks}
            className="rounded-xl border border-white/15 bg-white/[0.05] p-2 text-zinc-300 hover:bg-white/10"
            title="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="liquid-glass min-h-0 flex-1 overflow-auto rounded-2xl">
        {tab === "timers" ? (
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-white/10 bg-[#0d0d12]/95 text-[11px] uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="px-4 py-3">Timer Unit</th>
                <th className="hidden px-3 py-3 md:table-cell">Activates</th>
                <th className="px-3 py-3">Next Run</th>
                <th className="hidden px-3 py-3 lg:table-cell">Last Run</th>
                <th className="px-3 py-3">Enabled</th>
                {currentUser.is_admin && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {timers.map((t) => {
                const isEnabled = t.enabled === "enabled";
                return (
                  <tr key={t.unit} className="hover:bg-white/[0.03]">
                    <td className="max-w-[160px] truncate px-4 py-2.5 font-mono font-medium text-white sm:max-w-none">{t.unit}</td>
                    <td className="hidden px-3 py-2.5 font-mono text-zinc-400 md:table-cell">{t.activates || "—"}</td>
                    <td className="px-3 py-2.5 font-mono text-zinc-300">{t.next}</td>
                    <td className="hidden px-3 py-2.5 font-mono text-zinc-400 lg:table-cell">{t.last}</td>
                    <td className="px-3 py-2.5">
                      {currentUser.is_admin && (t.enabled === "enabled" || t.enabled === "disabled") ? (
                        <ToggleSwitch
                          checked={isEnabled}
                          disabled={busyUnit === t.unit}
                          onChange={() => runTimerAction(t.unit, isEnabled ? "disable" : "enable")}
                        />
                      ) : (
                        <span className="rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                          {t.enabled || "static"}
                        </span>
                      )}
                    </td>
                    {currentUser.is_admin && (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={busyUnit === t.unit}
                          onClick={() => runTimerAction(t.unit, "start")}
                          title="Trigger timer now"
                          className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/15 disabled:opacity-50"
                        >
                          <Play className="h-3 w-3 text-emerald-400" />
                          Run Now
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {!loading && timers.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                    No systemd timers found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-white/10 bg-[#0d0d12]/95 text-[11px] uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="px-4 py-3">Schedule</th>
                <th className="px-3 py-3">Command</th>
                <th className="px-3 py-3">Source</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {crons.map((c) => (
                <tr key={c.id} className="hover:bg-white/[0.03]">
                  <td className="px-4 py-2.5 font-mono text-brand">{c.schedule}</td>
                  <td className="px-3 py-2.5 font-mono text-zinc-200">{c.command}</td>
                  <td className="px-3 py-2.5 text-zinc-400">{c.source}</td>
                  <td className="px-4 py-2.5 text-right">
                    {c.editable && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCron(c)}
                        className="rounded-lg border border-red-400/25 bg-red-500/15 p-1.5 text-red-300 hover:bg-red-500/25"
                        title="Delete cron job"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && crons.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-zinc-500">
                    No cron jobs configured.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {showAddCron && (
        <Modal title="Add User Cron Job" onClose={() => setShowAddCron(false)}>
          <form onSubmit={handleCreateCron} className="space-y-4 text-sm">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">Schedule Presets</label>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setSchedule(p.value)}
                    className={`rounded-lg border px-2.5 py-1 text-xs transition ${
                      schedule === p.value
                        ? "border-brand bg-brand/20 text-brand"
                        : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">Cron Expression *</label>
              <input
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
                required
                placeholder="*/5 * * * * or @daily"
                className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2 font-mono text-sm text-white outline-none focus:border-brand"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">Command *</label>
              <input
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                required
                placeholder="/usr/local/bin/backup.sh"
                className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2 font-mono text-sm text-white outline-none focus:border-brand"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddCron(false)}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCron}
                className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {savingCron ? "Saving..." : "Save Cron Job"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmDeleteCron && (
        <ConfirmModal
          title="Delete Cron Job?"
          message={`Remove "${confirmDeleteCron.raw_line}" from your crontab?`}
          confirmLabel="Delete"
          loading={savingCron}
          onConfirm={executeDeleteCron}
          onClose={() => setConfirmDeleteCron(null)}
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
