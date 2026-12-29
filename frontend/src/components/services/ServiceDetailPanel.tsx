import { useState, type CSSProperties, type MutableRefObject } from "react";
import {
  ChevronDown,
  ChevronRight,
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
import { formatBytes } from "../../utils/format";
import type { ServiceAction, ServiceDetails, ServiceItem } from "./types";

interface ServiceDetailPanelProps {
  selectedService: ServiceItem;
  services: ServiceItem[];
  isAdmin: boolean;
  busyUnit: string | null;
  panelWidth: number;
  panelFullscreen: boolean;
  panelFontSize: number;
  loadingLogs: boolean;
  logsError: string;
  serviceLogs: { status: string; logs: string; details?: ServiceDetails } | null;
  filteredLogText: string;
  logFilter: string;
  copiedLogs: boolean;
  draggingRef: MutableRefObject<boolean>;
  onChangeFontSize: (updater: (size: number) => number) => void;
  onToggleFullscreen: () => void;
  onRefresh: () => void;
  onCopyLogs: () => void;
  onClose: () => void;
  onRunAction: (unit: string, action: ServiceAction) => void;
  onEdit: (svc: ServiceItem) => void;
  onRequestDelete: (unitName: string) => void;
  onLogFilterChange: (value: string) => void;
  onSelectRelatedService: (svc: ServiceItem) => void;
  onViewAllLogs: () => void;
}

export default function ServiceDetailPanel({
  selectedService,
  services,
  isAdmin,
  busyUnit,
  panelWidth,
  panelFullscreen,
  panelFontSize,
  loadingLogs,
  logsError,
  serviceLogs,
  filteredLogText,
  logFilter,
  copiedLogs,
  draggingRef,
  onChangeFontSize,
  onToggleFullscreen,
  onRefresh,
  onCopyLogs,
  onClose,
  onRunAction,
  onEdit,
  onRequestDelete,
  onLogFilterChange,
  onSelectRelatedService,
  onViewAllLogs,
}: ServiceDetailPanelProps) {
  const [showRelationships, setShowRelationships] = useState(false);

  return (
    <aside
      style={panelFullscreen ? undefined : ({ ["--panel-w"]: `${panelWidth}px` } as CSSProperties)}
      className={
        panelFullscreen
          ? "fixed inset-2 z-40 flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#07070a]/95 shadow-2xl backdrop-blur-xl sm:inset-4"
          : "max-lg:fixed max-lg:inset-2 max-lg:z-40 max-lg:rounded-2xl max-lg:border max-lg:border-white/15 max-lg:shadow-2xl relative flex min-h-0 shrink-0 flex-col bg-[#07070a]/95 lg:w-[var(--panel-w)] lg:bg-[#07070a]/90"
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
              onClick={() => onChangeFontSize((s) => Math.max(11, s - 1))}
              title="Decrease font size"
              className="p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="px-1.5 font-mono text-[11px] text-zinc-300">{panelFontSize}px</span>
            <button
              type="button"
              onClick={() => onChangeFontSize((s) => Math.min(20, s + 1))}
              title="Increase font size"
              className="p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            title="Refresh status & logs"
            className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? "animate-spin" : ""}`} />
          </button>

          <button
            type="button"
            onClick={onCopyLogs}
            title="Copy status & logs"
            className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"
          >
            {copiedLogs ? "Copied" : <Copy className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            title={panelFullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
            className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
          >
            {panelFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            title="Close panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Interactive Actions + Log Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.02] px-4 py-2">
        {isAdmin ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedService.active_state !== "active" ? (
              <button
                type="button"
                disabled={busyUnit === selectedService.name}
                onClick={() => onRunAction(selectedService.name, "start")}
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
                  onClick={() => onRunAction(selectedService.name, "restart")}
                  className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-white/15 disabled:opacity-50"
                >
                  <RotateCw className="h-3 w-3" />
                  Restart
                </button>
                <button
                  type="button"
                  disabled={busyUnit === selectedService.name}
                  onClick={() => onRunAction(selectedService.name, "reload")}
                  className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-white/15 disabled:opacity-50"
                >
                  Reload
                </button>
                <button
                  type="button"
                  disabled={busyUnit === selectedService.name}
                  onClick={() => onRunAction(selectedService.name, "stop")}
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
                  onRunAction(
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
                  onClick={() => onEdit(selectedService)}
                  className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/15"
                >
                  <Pencil className="h-3 w-3" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => onRequestDelete(selectedService.name)}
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
            onChange={(e) => onLogFilterChange(e.target.value)}
            placeholder="Filter logs..."
            className="w-40 rounded-lg border border-white/10 bg-black/50 py-1 pr-7 pl-7 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/70"
          />
          {logFilter && (
            <button
              type="button"
              onClick={() => onLogFilterChange("")}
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
          fontFamily: '"FiraCode Nerd Font Mono", "FiraCode Nerd Font", "Fira Code", monospace',
        }}
        className="min-h-0 flex-1 space-y-3 overflow-auto p-4 leading-relaxed text-zinc-300"
      >
        {loadingLogs ? (
          <div className="text-sm text-zinc-400">Loading service details &amp; logs...</div>
        ) : logsError ? (
          <div className="rounded-xl border border-red-400/30 bg-red-500/15 p-3 text-xs text-red-200">
            {logsError}
          </div>
        ) : (
          <>
            {serviceLogs?.details && (
              <div className="space-y-2.5 rounded-xl border border-white/10 bg-black/45 p-3.5 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <span className="shrink-0 text-zinc-400">Status</span>
                  <div className="text-right text-zinc-200">
                    <div>
                      {selectedService.active_state} ({selectedService.sub_state})
                      {serviceLogs.details.active_since
                        ? ` · Active since ${serviceLogs.details.active_since}`
                        : ""}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {selectedService.autostart
                        ? "Automatically starts on boot"
                        : `Autostart: ${selectedService.enabled}`}
                    </div>
                  </div>
                </div>

                {serviceLogs.details.fragment_path && (
                  <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-2">
                    <span className="shrink-0 text-zinc-400">Path</span>
                    <span className="truncate font-mono text-zinc-200">
                      {serviceLogs.details.fragment_path}
                    </span>
                  </div>
                )}

                {(serviceLogs.details.memory_bytes > 0 ||
                  serviceLogs.details.main_pid ||
                  serviceLogs.details.tasks) && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-2">
                    <span className="text-zinc-400">Resources</span>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-zinc-200">
                      {serviceLogs.details.memory_bytes > 0 && (
                        <span>Memory: {formatBytes(serviceLogs.details.memory_bytes)}</span>
                      )}
                      {serviceLogs.details.main_pid && (
                        <span>PID: {serviceLogs.details.main_pid}</span>
                      )}
                      {serviceLogs.details.tasks && (
                        <span>Tasks: {serviceLogs.details.tasks}</span>
                      )}
                    </div>
                  </div>
                )}

                <div className="border-t border-white/[0.06] pt-2">
                  <button
                    type="button"
                    onClick={() => setShowRelationships((v) => !v)}
                    className="flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
                  >
                    {showRelationships ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    {showRelationships ? "Hide relationships" : "Show relationships"}
                  </button>

                  {showRelationships && (
                    <div className="mt-2.5 space-y-2 text-[11px]">
                      {(
                        [
                          ["Requires", serviceLogs.details.requires],
                          ["Wants", serviceLogs.details.wants],
                          ["Wanted by", serviceLogs.details.wanted_by],
                          ["Consists of", serviceLogs.details.consists_of],
                          ["Conflicts", serviceLogs.details.conflicts],
                          ["Before", serviceLogs.details.before],
                          ["After", serviceLogs.details.after],
                        ] as const
                      )
                        .filter(([, arr]) => arr && arr.length > 0)
                        .map(([label, units]) => (
                          <div key={label} className="grid grid-cols-[88px_1fr] gap-2">
                            <span className="text-zinc-400">{label}</span>
                            <div className="flex flex-wrap gap-1">
                              {units.map((u) => {
                                const match = services.find((s) => s.name === u);
                                return match ? (
                                  <button
                                    key={u}
                                    type="button"
                                    onClick={() => onSelectRelatedService(match)}
                                    className="rounded border border-brand/35 bg-brand/10 px-1.5 py-0.5 font-mono text-brand hover:bg-brand/20"
                                  >
                                    {u}
                                  </button>
                                ) : (
                                  <span
                                    key={u}
                                    className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-zinc-400"
                                  >
                                    {u}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {serviceLogs?.status && (
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Systemd Status
                </div>
                <pre className="whitespace-pre-wrap rounded-xl border border-white/10 bg-black/50 p-3 text-zinc-200">
                  {serviceLogs.status}
                </pre>
              </div>
            )}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Service Logs
                </span>
                <button
                  type="button"
                  onClick={onViewAllLogs}
                  className="text-[11px] font-medium text-brand hover:underline"
                >
                  View all logs
                </button>
              </div>
              <pre className="whitespace-pre-wrap rounded-xl border border-white/10 bg-black/50 p-3 text-zinc-300">
                {filteredLogText || "No matching journal entries."}
              </pre>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
