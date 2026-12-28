import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownAZ,
  ArrowUpAZ,
  Cog,
  Copy,
  Maximize2,
  Minimize2,
  Minus,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import ConfirmModal from "../components/ConfirmModal";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import ToggleSwitch from "../components/ToggleSwitch";
import { isEditableTarget } from "../utils/contextMenu";
import { getCookie, setCookie } from "../utils/cookies";
import type { UserIdentity } from "../types";

const CreateServiceModal = lazy(() => import("../components/services/CreateServiceModal"));

interface ServiceItem {
  name: string;
  load_state: string;
  active_state: string;
  sub_state: string;
  enabled: string;
  autostart: boolean;
  is_custom?: boolean;
  description: string;
}

type FilterTab = "all" | "running" | "stopped" | "failed" | "autostart" | "disabled";
type SortKey = "name" | "status" | "autostart";

interface ServicesPageProps {
  currentUser: UserIdentity;
}

const STATUS_RANK: Record<string, number> = {
  active: 0,
  activating: 1,
  reloading: 2,
  deactivating: 3,
  failed: 4,
  inactive: 5,
};

export default function ServicesPage({ currentUser }: ServicesPageProps) {
  const [available, setAvailable] = useState(true);
  const [reason, setReason] = useState("");
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<FilterTab>("all");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortAsc, setSortAsc] = useState(true);
  const [busyUnit, setBusyUnit] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [menuState, setMenuState] = useState<{
    x: number;
    y: number;
    svc: ServiceItem | null;
  } | null>(null);

  // Interactive right-side details / logs panel
  const [selectedService, setSelectedService] = useState<ServiceItem | null>(null);
  const [serviceLogs, setServiceLogs] = useState<{ status: string; logs: string } | null>(null);
  const [logsError, setLogsError] = useState("");
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logFilter, setLogFilter] = useState("");
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [panelFullscreen, setPanelFullscreen] = useState(false);
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    const saved = Number(getCookie("sysdeck_svc_panel_w"));
    return Number.isFinite(saved) && saved >= 340 ? saved : 480;
  });
  const [panelFontSize, setPanelFontSize] = useState<number>(() => {
    const saved = Number(getCookie("sysdeck_svc_panel_fs"));
    return Number.isFinite(saved) && saved >= 11 && saved <= 20 ? saved : 13;
  });
  const draggingRef = useRef(false);
  const logsAbortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setCookie("sysdeck_svc_panel_w", String(panelWidth), 7);
  }, [panelWidth]);

  useEffect(() => {
    setCookie("sysdeck_svc_panel_fs", String(panelFontSize), 7);
  }, [panelFontSize]);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const next = window.innerWidth - e.clientX - 24;
      const maxW = Math.max(400, window.innerWidth - 360);
      setPanelWidth(Math.max(340, Math.min(maxW, next)));
    };
    const onMouseUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  useEffect(() => {
    if (!panelFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPanelFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [panelFullscreen]);

  useEffect(() => {
    return () => {
      logsAbortRef.current?.abort();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const loadServices = useCallback(async (): Promise<ServiceItem[]> => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/services");
      if (!res.ok) {
        setError((await res.text()) || "Failed to load services");
        return [];
      }
      const data = await res.json();
      setAvailable(Boolean(data.available));
      setReason(data.reason ?? "");
      const list: ServiceItem[] = data.services ?? [];
      setServices(list);
      setSelectedService((prev) =>
        prev ? list.find((item) => item.name === prev.name) ?? prev : null
      );
      return list;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load services");
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadServices();
  }, [loadServices]);

  const openServiceDetails = useCallback(async (svc: ServiceItem) => {
    logsAbortRef.current?.abort();
    const controller = new AbortController();
    logsAbortRef.current = controller;

    setSelectedService(svc);
    setLoadingLogs(true);
    setLogsError("");
    setServiceLogs(null);
    setLogFilter("");
    try {
      const res = await fetch(`/api/services/logs?name=${encodeURIComponent(svc.name)}`, {
        signal: controller.signal,
      });
      if (!res.ok) {
        setLogsError((await res.text()) || "Failed to load service logs");
        return;
      }
      const data = await res.json();
      setServiceLogs({ status: data.status ?? "", logs: data.logs ?? "" });
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setLogsError(err instanceof Error ? err.message : "Failed to load service logs");
      }
    } finally {
      if (logsAbortRef.current === controller) {
        setLoadingLogs(false);
      }
    }
  }, []);

  const runAction = async (
    name: string,
    action: "start" | "stop" | "restart" | "reload" | "enable" | "disable"
  ) => {
    setError("");
    setBusyUnit(name);
    try {
      const res = await fetch("/api/services/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, action }),
      });
      if (!res.ok) {
        setError((await res.text()) || `Failed to ${action} ${name}`);
        return;
      }
      const updatedList = await loadServices();
      if (selectedService?.name === name) {
        const fresh = updatedList.find((s) => s.name === name) ?? selectedService;
        openServiceDetails(fresh);
      }
    } finally {
      setBusyUnit(null);
    }
  };

  const executeDeleteService = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    setError("");
    try {
      const res = await fetch(`/api/services?name=${encodeURIComponent(confirmDelete)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setError((await res.text()) || "Failed to delete service");
        return;
      }
      if (selectedService?.name === confirmDelete) {
        setSelectedService(null);
      }
      setConfirmDelete(null);
      await loadServices();
    } finally {
      setDeleting(false);
    }
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const counts = useMemo(() => {
    let running = 0;
    let stopped = 0;
    let failed = 0;
    let autostart = 0;
    let disabled = 0;
    for (const s of services) {
      if (s.active_state === "active") running++;
      else if (s.active_state === "failed") failed++;
      else stopped++;
      if (s.autostart) autostart++;
      if (s.enabled === "disabled") disabled++;
    }
    return { all: services.length, running, stopped, failed, autostart, disabled };
  }, [services]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const list = services.filter((s) => {
      if (tab === "running" && s.active_state !== "active") return false;
      if (tab === "stopped" && (s.active_state === "active" || s.active_state === "failed")) return false;
      if (tab === "failed" && s.active_state !== "failed") return false;
      if (tab === "autostart" && !s.autostart) return false;
      if (tab === "disabled" && s.enabled !== "disabled") return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.sub_state.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "name") {
        cmp = a.name.localeCompare(b.name);
      } else if (sortKey === "status") {
        const ra = STATUS_RANK[a.active_state] ?? 99;
        const rb = STATUS_RANK[b.active_state] ?? 99;
        cmp = ra !== rb ? ra - rb : a.sub_state.localeCompare(b.sub_state);
        if (cmp === 0) cmp = a.name.localeCompare(b.name);
      } else if (sortKey === "autostart") {
        if (a.autostart !== b.autostart) cmp = a.autostart ? -1 : 1;
        else cmp = a.enabled.localeCompare(b.enabled);
        if (cmp === 0) cmp = a.name.localeCompare(b.name);
      }
      return sortAsc ? cmp : -cmp;
    });

    return list;
  }, [services, tab, deferredSearch, sortKey, sortAsc]);

  const filteredLogText = useMemo(() => {
    const raw = serviceLogs?.logs ?? "";
    const q = logFilter.trim().toLowerCase();
    if (!q || !raw) return raw;
    return raw
      .split("\n")
      .filter((line) => line.toLowerCase().includes(q))
      .join("\n");
  }, [serviceLogs, logFilter]);

  if (!loading && !available) {
    return (
      <div className="liquid-glass flex h-[calc(100vh-6.25rem)] items-center justify-center rounded-2xl p-6">
        <div className="max-w-md space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/40 bg-brand/15 text-brand">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-white">Services Unavailable</h2>
          <p className="text-sm leading-relaxed text-zinc-400">
            {reason || "System services manager is not active on this host."}
          </p>
          <button
            type="button"
            onClick={loadServices}
            className="liquid-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Re-check
          </button>
        </div>
      </div>
    );
  }

  const tabs: { id: FilterTab; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "running", label: "Running", count: counts.running },
    { id: "stopped", label: "Stopped", count: counts.stopped },
    { id: "failed", label: "Failed", count: counts.failed },
    { id: "autostart", label: "Autostart", count: counts.autostart },
    { id: "disabled", label: "Disabled", count: counts.disabled },
  ];

  const SortIcon = sortAsc ? ArrowUpAZ : ArrowDownAZ;

  const contextItems = useMemo<ContextMenuItem[]>(() => {
    if (!menuState) return [];
    const svc = menuState.svc;
    if (!svc) {
      const items: ContextMenuItem[] = [];
      if (currentUser.is_admin) {
        items.push({ label: "New Service", icon: Plus, onClick: () => setShowCreate(true) });
      }
      items.push({ label: "Refresh Services", icon: RefreshCw, onClick: loadServices });
      return items;
    }

    const isRunning = svc.active_state === "active";
    const items: ContextMenuItem[] = [
      { label: "View Status & Logs", icon: Cog, onClick: () => openServiceDetails(svc) },
    ];
    if (currentUser.is_admin) {
      if (!isRunning) {
        items.push({ label: "Start Service", icon: Play, onClick: () => runAction(svc.name, "start") });
      } else {
        items.push(
          { label: "Restart Service", icon: RotateCw, onClick: () => runAction(svc.name, "restart") },
          { label: "Reload Service", icon: RefreshCw, onClick: () => runAction(svc.name, "reload") },
          { label: "Stop Service", icon: Square, onClick: () => runAction(svc.name, "stop"), danger: true }
        );
      }
      if (svc.enabled === "enabled" || svc.enabled === "disabled" || svc.enabled === "enabled-runtime") {
        items.push({
          label: svc.autostart ? "Disable Autostart" : "Enable Autostart",
          icon: Cog,
          onClick: () => runAction(svc.name, svc.autostart ? "disable" : "enable"),
          dividerBefore: true,
        });
      }
      if (svc.is_custom) {
        items.push(
          { label: "Edit Service", icon: Pencil, onClick: () => setEditingService(svc), dividerBefore: true },
          { label: "Delete Service", icon: Trash2, onClick: () => setConfirmDelete(svc.name), danger: true }
        );
      }
    }
    items.push({
      label: "Copy Unit Name",
      icon: Copy,
      onClick: () => navigator.clipboard?.writeText(svc.name),
      dividerBefore: true,
    });
    return items;
  }, [menuState, currentUser.is_admin, loadServices, openServiceDetails]);

  return (
    <div
      className="liquid-glass flex h-[calc(100vh-6.25rem)] flex-col overflow-hidden rounded-2xl"
      onContextMenu={(e) => {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        setMenuState({ x: e.clientX, y: e.clientY, svc: null });
      }}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                tab === t.id
                  ? "liquid-btn-primary"
                  : "border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
              }`}
            >
              <span>{t.label}</span>
              <span className="rounded bg-black/30 px-1.5 py-0.5 text-[11px] opacity-85">
                {t.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 z-10 h-4 w-4 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter services..."
              className="w-48 rounded-lg border border-white/10 bg-black/40 py-1.5 pr-8 pl-8 text-sm text-white placeholder-zinc-500 outline-none focus:border-brand/70"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                title="Clear filter"
                aria-label="Clear filter"
                className="absolute top-2 right-2 z-10 rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={loadServices}
            title="Refresh services"
            className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 transition hover:bg-white/10"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>

          {currentUser.is_admin && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="liquid-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold"
            >
              <Plus className="h-4 w-4" />
              New Service
            </button>
          )}
        </div>
      </div>

      {!currentUser.is_admin && (
        <div className="border-b border-white/10 bg-white/[0.02] px-4 py-2 text-xs text-zinc-400">
          Read-only view. Click <strong className="text-zinc-200">Limited Access · Upgrade to sudo</strong> in the top bar to start, stop, restart, or change autostart.
        </div>
      )}

      {error && (
        <div className="border-b border-red-400/25 bg-red-500/10 px-4 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Main Split: Service List + Interactive Details/Logs Panel */}
      <div className="flex min-h-0 flex-1 divide-x divide-white/10">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto p-2">
          {loading && services.length === 0 ? (
            <div className="p-4 text-sm text-zinc-400">Loading services...</div>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-sm text-zinc-500">
              No services match the current filter.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                  <th className="px-3.5 py-3 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("name")}
                      className="flex items-center gap-1.5 hover:text-white"
                    >
                      Service {sortKey === "name" && <SortIcon className="h-3.5 w-3.5 text-brand" />}
                    </button>
                  </th>
                  <th className="px-3.5 py-3 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("status")}
                      className="flex items-center gap-1.5 hover:text-white"
                    >
                      Status {sortKey === "status" && <SortIcon className="h-3.5 w-3.5 text-brand" />}
                    </button>
                  </th>
                  <th className="px-3.5 py-3 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("autostart")}
                      className="flex items-center gap-1.5 hover:text-white"
                    >
                      Autostart {sortKey === "autostart" && <SortIcon className="h-3.5 w-3.5 text-brand" />}
                    </button>
                  </th>
                  {currentUser.is_admin && (
                    <th className="px-3.5 py-3 text-right font-medium">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered.map((svc) => {
                  const isRunning = svc.active_state === "active";
                  const isFailed = svc.active_state === "failed";
                  const isBusy = busyUnit === svc.name;
                  const canToggleAutostart =
                    currentUser.is_admin &&
                    (svc.enabled === "enabled" ||
                      svc.enabled === "disabled" ||
                      svc.enabled === "enabled-runtime");
                  const isSelected = selectedService?.name === svc.name;

                  return (
                    <tr
                      key={svc.name}
                      onClick={() => openServiceDetails(svc)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMenuState({ x: e.clientX, y: e.clientY, svc });
                      }}
                      className={`cursor-pointer border-b border-white/[0.05] transition hover:bg-white/[0.07] ${
                        isSelected ? "bg-white/[0.11]" : ""
                      }`}
                    >
                      <td className="min-w-[200px] max-w-[340px] px-3.5 py-3">
                        <div className="flex items-center gap-3">
                          <Cog
                            className={`h-4 w-4 shrink-0 ${
                              isRunning ? "text-brand" : isFailed ? "text-red-400" : "text-zinc-500"
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="truncate font-mono text-sm font-medium text-white">
                              {svc.name}
                            </div>
                            {svc.description && (
                              <div className="truncate text-xs text-zinc-400">{svc.description}</div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-3.5 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                            isRunning
                              ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-300"
                              : isFailed
                              ? "border-red-400/35 bg-red-500/15 text-red-300"
                              : "border-white/15 bg-white/[0.05] text-zinc-300"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isRunning
                                ? "bg-emerald-400"
                                : isFailed
                                ? "bg-red-400"
                                : "bg-zinc-500"
                            }`}
                          />
                          {svc.active_state} ({svc.sub_state})
                        </span>
                      </td>

                      <td
                        className="whitespace-nowrap px-3.5 py-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canToggleAutostart ? (
                          <ToggleSwitch
                            checked={svc.autostart}
                            onChange={(next) =>
                              !isBusy && runAction(svc.name, next ? "enable" : "disable")
                            }
                            label={svc.enabled}
                          />
                        ) : (
                          <span className="rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-zinc-300">
                            {svc.enabled}
                          </span>
                        )}
                      </td>

                      {currentUser.is_admin && (
                        <td
                          className="whitespace-nowrap px-3.5 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            {!isRunning && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => runAction(svc.name, "start")}
                                title="Start service"
                                className="rounded-lg border border-emerald-400/25 bg-emerald-500/15 p-1.5 text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
                              >
                                <Play className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {isRunning && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runAction(svc.name, "restart")}
                                  title="Restart service"
                                  className="rounded-lg border border-white/15 bg-white/[0.06] p-1.5 text-zinc-200 transition hover:bg-white/15 disabled:opacity-50"
                                >
                                  <RotateCw className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`} />
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runAction(svc.name, "stop")}
                                  title="Stop service"
                                  className="rounded-lg border border-red-400/25 bg-red-500/15 p-1.5 text-red-300 transition hover:bg-red-500/25 disabled:opacity-50"
                                >
                                  <Square className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Interactive Resizable & Fullscreen Service Details Drawer */}
        {selectedService && (
          <aside
            style={panelFullscreen ? undefined : { width: panelWidth }}
            className={
              panelFullscreen
                ? "fixed inset-4 z-40 flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#07070a]/95 shadow-2xl backdrop-blur-xl"
                : "relative flex min-h-0 shrink-0 flex-col bg-[#07070a]/90"
            }
          >
            {!panelFullscreen && (
              <div
                onMouseDown={() => {
                  draggingRef.current = true;
                }}
                title="Drag horizontally to resize panel"
                className="absolute top-0 bottom-0 left-0 z-20 flex w-1.5 cursor-col-resize items-center justify-center bg-transparent transition hover:bg-brand/45"
              >
                <div className="h-10 w-0.5 rounded-full bg-white/20" />
              </div>
            )}

            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
              <div className="min-w-0 pl-1">
                <div className="truncate font-mono text-sm font-semibold text-white">
                  {selectedService.name}
                </div>
                <div className="text-xs text-zinc-400">
                  {selectedService.active_state} ({selectedService.sub_state}) · {selectedService.enabled}
                  {selectedService.load_state !== "loaded" ? ` · ${selectedService.load_state}` : ""}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="flex items-center overflow-hidden rounded-lg border border-white/10 bg-white/[0.04]">
                  <button
                    type="button"
                    onClick={() => setPanelFontSize((s) => Math.max(11, s - 1))}
                    title="Decrease font size"
                    className="p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="px-1.5 font-mono text-[11px] text-zinc-300">{panelFontSize}px</span>
                  <button
                    type="button"
                    onClick={() => setPanelFontSize((s) => Math.min(20, s + 1))}
                    title="Increase font size"
                    className="p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => openServiceDetails(selectedService)}
                  title="Refresh status & logs"
                  className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? "animate-spin" : ""}`} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const text = [serviceLogs?.status, serviceLogs?.logs].filter(Boolean).join("\n\n");
                    navigator.clipboard?.writeText(text);
                    setCopiedLogs(true);
                    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                    copyTimerRef.current = window.setTimeout(() => setCopiedLogs(false), 1500);
                  }}
                  title="Copy status & logs"
                  className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"
                >
                  {copiedLogs ? "Copied" : <Copy className="h-3.5 w-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => setPanelFullscreen((v) => !v)}
                  title={panelFullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
                  className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
                >
                  {panelFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    logsAbortRef.current?.abort();
                    setPanelFullscreen(false);
                    setSelectedService(null);
                  }}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                  title="Close panel"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Interactive Actions + Log Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.02] px-4 py-2">
              {currentUser.is_admin ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedService.active_state !== "active" ? (
                    <button
                      type="button"
                      disabled={busyUnit === selectedService.name}
                      onClick={() => runAction(selectedService.name, "start")}
                      className="flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                    >
                      <Play className="h-3 w-3" />
                      Start
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busyUnit === selectedService.name}
                        onClick={() => runAction(selectedService.name, "restart")}
                        className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-white/15 disabled:opacity-50"
                      >
                        <RotateCw className="h-3 w-3" />
                        Restart
                      </button>
                      <button
                        type="button"
                        disabled={busyUnit === selectedService.name}
                        onClick={() => runAction(selectedService.name, "reload")}
                        className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-white/15 disabled:opacity-50"
                      >
                        Reload
                      </button>
                      <button
                        type="button"
                        disabled={busyUnit === selectedService.name}
                        onClick={() => runAction(selectedService.name, "stop")}
                        className="flex items-center gap-1 rounded-lg border border-red-400/30 bg-red-500/15 px-2.5 py-1 text-xs font-medium text-red-200 hover:bg-red-500/25 disabled:opacity-50"
                      >
                        <Square className="h-3 w-3" />
                        Stop
                      </button>
                    </>
                  )}
                  {(selectedService.enabled === "enabled" ||
                    selectedService.enabled === "disabled" ||
                    selectedService.enabled === "enabled-runtime") && (
                    <button
                      type="button"
                      disabled={busyUnit === selectedService.name}
                      onClick={() =>
                        runAction(
                          selectedService.name,
                          selectedService.autostart ? "disable" : "enable"
                        )
                      }
                      className="rounded-lg border border-white/15 bg-white/[0.05] px-2.5 py-1 text-xs text-zinc-300 hover:bg-white/10 disabled:opacity-50"
                    >
                      {selectedService.autostart ? "Disable Autostart" : "Enable Autostart"}
                    </button>
                  )}
                  {selectedService.is_custom && (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditingService(selectedService)}
                        className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/15"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(selectedService.name)}
                        className="flex items-center gap-1 rounded-lg border border-red-400/30 bg-red-500/15 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/25"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <span className="text-xs text-zinc-500">Upgrade to sudo to control service</span>
              )}

              <div className="relative">
                <Search className="pointer-events-none absolute top-2 left-2.5 z-10 h-3.5 w-3.5 text-zinc-500" />
                <input
                  value={logFilter}
                  onChange={(e) => setLogFilter(e.target.value)}
                  placeholder="Filter logs..."
                  className="w-40 rounded-lg border border-white/10 bg-black/50 py-1 pr-7 pl-7 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/70"
                />
                {logFilter && (
                  <button
                    type="button"
                    onClick={() => setLogFilter("")}
                    className="absolute top-1.5 right-1.5 text-zinc-400 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            <div
              style={{
                fontSize: `${panelFontSize}px`,
                fontFamily:
                  '"FiraCode Nerd Font Mono", "FiraCode Nerd Font", "Fira Code", monospace',
              }}
              className="min-h-0 flex-1 space-y-3 overflow-auto p-4 leading-relaxed text-zinc-300"
            >
              {loadingLogs ? (
                <div className="text-sm text-zinc-400">Loading service status &amp; logs...</div>
              ) : logsError ? (
                <div className="rounded-xl border border-red-400/30 bg-red-500/15 p-3 text-xs text-red-200">
                  {logsError}
                </div>
              ) : (
                <>
                  {serviceLogs?.status && (
                    <div>
                      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                        Status
                      </div>
                      <pre className="whitespace-pre-wrap rounded-xl border border-white/10 bg-black/50 p-3 text-zinc-200">
                        {serviceLogs.status}
                      </pre>
                    </div>
                  )}
                  <div>
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Recent Logs
                    </div>
                    <pre className="whitespace-pre-wrap rounded-xl border border-white/10 bg-black/50 p-3 text-zinc-300">
                      {filteredLogText || "No matching journal entries."}
                    </pre>
                  </div>
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {(showCreate || editingService) && (
        <Suspense fallback={null}>
          <CreateServiceModal
            existingServices={services.map((s) => s.name)}
            editUnitName={editingService?.name}
            editAutostart={editingService?.autostart ?? true}
            onSaved={async (unitName) => {
              const list = await loadServices();
              const saved = list.find((s) => s.name === unitName);
              if (saved) openServiceDetails(saved);
            }}
            onClose={() => {
              setShowCreate(false);
              setEditingService(null);
            }}
          />
        </Suspense>
      )}

      {confirmDelete && (
        <ConfirmModal
          title={`Delete "${confirmDelete}"?`}
          message="This will stop, disable, and remove the custom service unit from /etc/systemd/system."
          confirmLabel="Delete"
          loading={deleting}
          onConfirm={executeDeleteService}
          onClose={() => setConfirmDelete(null)}
        />
      )}

      {menuState && (
        <ContextMenu
          x={menuState.x}
          y={menuState.y}
          items={contextItems}
          onClose={() => setMenuState(null)}
        />
      )}
    </div>
  );
}
