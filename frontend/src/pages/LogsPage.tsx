import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Copy,
  Download,
  FileText,
  FolderPlus,
  FolderSearch,
  Minus,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  ShieldAlert,
  TerminalSquare,
  X,
} from "lucide-react";
import AlertBanner from "../components/AlertBanner";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import ToggleSwitch from "../components/ToggleSwitch";
import { isEditableTarget } from "../utils/contextMenu";
import { getCookie, setCookie } from "../utils/cookies";
import { formatBytes } from "../utils/format";

const PathBrowseModal = lazy(() => import("../components/services/PathBrowseModal"));

type LogSource = "journal" | "kernel" | "auth" | "file" | "watch";

interface WatchedFile {
  name: string;
  path: string;
  size: number;
  mod_time: number;
}

function readWatchDirs(): string[] {
  const raw = getCookie("sysdeck_logs_watch_dirs");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((d): d is string => typeof d === "string" && d.startsWith("/"));
    }
  } catch {
    // Ignore malformed cookie
  }
  return [];
}

export default function LogsPage() {
  const [source, setSource] = useState<LogSource>("journal");
  const [priority, setPriority] = useState("");
  const [since, setSince] = useState("1h");
  const [linesLimit, setLinesLimit] = useState("250");
  const [selectedFile, setSelectedFile] = useState("");
  const [availableFiles, setAvailableFiles] = useState<string[]>([]);

  // Custom Watch Folders state
  const [watchDirs, setWatchDirs] = useState<string[]>(readWatchDirs);
  const [activeWatchDir, setActiveWatchDir] = useState<string>(() => readWatchDirs()[0] ?? "");
  const [watchFiles, setWatchFiles] = useState<WatchedFile[]>([]);
  const [selectedWatchFile, setSelectedWatchFile] = useState("");
  const [showFolderPicker, setShowFolderPicker] = useState(false);

  const [search, setSearch] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(false);

  const [lines, setLines] = useState<string[]>([]);
  const [activeSourceLabel, setActiveSourceLabel] = useState("journalctl");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [fontSize, setFontSize] = useState<number>(() => {
    const saved = Number(getCookie("sysdeck_logs_fs"));
    return Number.isFinite(saved) && saved >= 11 && saved <= 20 ? saved : 13;
  });
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setCookie("sysdeck_logs_fs", String(fontSize), 7);
  }, [fontSize]);

  useEffect(() => {
    setCookie("sysdeck_logs_watch_dirs", JSON.stringify(watchDirs), 7);
  }, [watchDirs]);

  useEffect(() => {
    fetch("/api/logs/sources")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.files && d.files.length > 0) {
          setAvailableFiles(d.files);
          setSelectedFile(d.files[0]);
        }
      })
      .catch(() => {});

    return () => {
      abortRef.current?.abort();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const scanWatchDir = useCallback(async (dirPath: string) => {
    if (!dirPath) {
      setWatchFiles([]);
      setSelectedWatchFile("");
      return;
    }
    setError("");
    try {
      const res = await fetch(`/api/logs/dir?path=${encodeURIComponent(dirPath)}`);
      if (!res.ok) {
        setError((await res.text()) || "Failed to scan watch folder");
        setWatchFiles([]);
        setSelectedWatchFile("");
        return;
      }
      const data = await res.json();
      const list: WatchedFile[] = data.files ?? [];
      setWatchFiles(list);
      setSelectedWatchFile((prev) =>
        list.some((f) => f.path === prev) ? prev : list[0]?.path ?? ""
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to scan watch folder");
    }
  }, []);

  useEffect(() => {
    if (source === "watch" && activeWatchDir) {
      scanWatchDir(activeWatchDir);
    }
  }, [source, activeWatchDir, scanWatchDir]);

  const loadLogs = useCallback(async () => {
    if (source === "file" && !selectedFile) return;
    if (source === "watch") {
      if (!activeWatchDir || !selectedWatchFile) {
        setLines([]);
        setLoading(false);
        return;
      }
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        source,
        lines: linesLimit,
      });
      if (priority) params.set("priority", priority);
      if (since) params.set("since", since);
      if (source === "file" && selectedFile) params.set("file", selectedFile);
      if (source === "watch") {
        params.set("dir", activeWatchDir);
        params.set("file", selectedWatchFile);
      }

      const res = await fetch(`/api/logs?${params.toString()}`, { signal: controller.signal });
      if (!res.ok) {
        setError((await res.text()) || "Failed to fetch logs");
        return;
      }
      const data = await res.json();
      setLines(data.lines ?? []);
      setActiveSourceLabel(data.source ?? source);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof Error ? err.message : "Failed to fetch logs");
      }
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  }, [source, priority, since, linesLimit, selectedFile, activeWatchDir, selectedWatchFile]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      if (source === "watch" && activeWatchDir) {
        scanWatchDir(activeWatchDir);
      }
      loadLogs();
    }, 3000);
    return () => window.clearInterval(id);
  }, [autoRefresh, source, activeWatchDir, scanWatchDir, loadLogs]);

  const handleAddWatchDir = (dirPath: string) => {
    const clean = dirPath.trim().replace(/\/+$/, "") || "/";
    setWatchDirs((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    setActiveWatchDir(clean);
    setSource("watch");
  };

  const handleRemoveWatchDir = (dirPath: string) => {
    setWatchDirs((prev) => {
      const next = prev.filter((d) => d !== dirPath);
      if (activeWatchDir === dirPath) {
        setActiveWatchDir(next[0] ?? "");
      }
      return next;
    });
  };

  const filteredLines = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return lines;
    return lines.filter((l) => l.toLowerCase().includes(q));
  }, [lines, search]);

  const handleCopyAll = () => {
    navigator.clipboard?.writeText(filteredLines.join("\n"));
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    const blob = new Blob([filteredLines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sysdeck-${source}-logs.log`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const menuItems: ContextMenuItem[] = [
    { label: "Refresh Logs", icon: RefreshCw, onClick: loadLogs },
    { label: "Add Watch Folder", icon: FolderPlus, onClick: () => setShowFolderPicker(true) },
    { label: "Copy Visible Logs", icon: Copy, onClick: handleCopyAll, dividerBefore: true },
    { label: "Download (.log)", icon: Download, onClick: handleDownload },
    {
      label: autoRefresh ? "Disable Auto-Refresh" : "Enable Auto-Refresh (3s)",
      icon: RefreshCw,
      onClick: () => setAutoRefresh((v) => !v),
      dividerBefore: true,
    },
  ];

  const sourceTabs: { id: LogSource; label: string; icon: typeof ScrollText }[] = [
    { id: "journal", label: "System", icon: ScrollText },
    { id: "kernel", label: "Kernel", icon: TerminalSquare },
    { id: "auth", label: "Auth & Security", icon: ShieldAlert },
    ...(availableFiles.length > 0
      ? [{ id: "file" as const, label: "Log Files", icon: FileText }]
      : []),
    { id: "watch", label: "Watch Folder", icon: FolderSearch },
  ];

  return (
    <div
      className="liquid-glass flex h-full min-h-0 flex-col overflow-hidden rounded-2xl"
      onContextMenu={(e) => {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {sourceTabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSource(id)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                source === id
                  ? "liquid-btn-primary"
                  : "border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}

          {source === "file" && availableFiles.length > 0 && (
            <select
              value={selectedFile}
              onChange={(e) => setSelectedFile(e.target.value)}
              className="ml-1 rounded-lg border border-white/15 bg-[#0d0d11] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-brand/70"
            >
              {availableFiles.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {source !== "file" && source !== "watch" && (
            <>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                title="Severity filter"
                className="rounded-lg border border-white/15 bg-[#0d0d11] px-2.5 py-1.5 text-xs text-white outline-none focus:border-brand/70"
              >
                <option value="">All Levels</option>
                <option value="err">Errors &amp; Critical</option>
                <option value="warning">Warnings+</option>
                <option value="notice">Notice+</option>
                <option value="info">Info+</option>
              </select>

              <select
                value={since}
                onChange={(e) => setSince(e.target.value)}
                title="Time window"
                className="rounded-lg border border-white/15 bg-[#0d0d11] px-2.5 py-1.5 text-xs text-white outline-none focus:border-brand/70"
              >
                <option value="15m">Last 15m</option>
                <option value="1h">Last 1h</option>
                <option value="6h">Last 6h</option>
                <option value="24h">Last 24h</option>
                <option value="7d">Last 7d</option>
                <option value="">All Time</option>
              </select>
            </>
          )}

          <select
            value={linesLimit}
            onChange={(e) => setLinesLimit(e.target.value)}
            title="Max lines"
            className="rounded-lg border border-white/15 bg-[#0d0d11] px-2.5 py-1.5 text-xs text-white outline-none focus:border-brand/70"
          >
            <option value="100">100 lines</option>
            <option value="250">250 lines</option>
            <option value="500">500 lines</option>
            <option value="1000">1000 lines</option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 z-10 h-4 w-4 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter logs..."
              className="w-44 rounded-lg border border-white/10 bg-black/40 py-1.5 pr-8 pl-8 text-sm text-white placeholder-zinc-500 outline-none focus:border-brand/70"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                title="Clear filter"
                className="absolute top-2 right-2 z-10 rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (source === "watch" && activeWatchDir) scanWatchDir(activeWatchDir);
              loadLogs();
            }}
            title="Refresh logs"
            className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 transition hover:bg-white/10"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Custom Watch Folder Bar */}
      {source === "watch" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.02] px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-zinc-400">Folders:</span>
            {watchDirs.map((dir) => (
              <div
                key={dir}
                className={`inline-flex items-center gap-1 rounded-lg border pl-2.5 pr-1 py-1 font-mono transition ${
                  activeWatchDir === dir
                    ? "border-brand/50 bg-brand/15 text-white"
                    : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
                }`}
              >
                <button type="button" onClick={() => setActiveWatchDir(dir)} className="truncate">
                  {dir}
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveWatchDir(dir)}
                  title="Remove watch folder"
                  className="rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setShowFolderPicker(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-white/20 bg-white/[0.03] px-2.5 py-1 text-zinc-200 transition hover:border-brand/60 hover:text-white"
            >
              <FolderPlus className="h-3.5 w-3.5 text-brand" />
              Add Folder
            </button>
          </div>

          {watchFiles.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-zinc-400">File ({watchFiles.length}):</span>
              <select
                value={selectedWatchFile}
                onChange={(e) => setSelectedWatchFile(e.target.value)}
                className="max-w-xs rounded-lg border border-white/15 bg-[#0d0d11] px-2.5 py-1 font-mono text-xs text-white outline-none focus:border-brand/70"
              >
                {watchFiles.map((f) => (
                  <option key={f.path} value={f.path}>
                    {f.name} ({formatBytes(f.size)})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {error && (
        <AlertBanner
          message={error}
          onDismiss={() => setError("")}
          className="mx-3 mt-2"
        />
      )}

      {/* Log Lines Stream */}
      <div
        style={{
          fontSize: `${fontSize}px`,
          fontFamily: '"FiraCode Nerd Font Mono", "FiraCode Nerd Font", "Fira Code", monospace',
        }}
        className="min-h-0 flex-1 overflow-auto bg-[#07070a] p-4 leading-relaxed"
      >
        {source === "watch" && watchDirs.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <FolderSearch className="h-8 w-8 text-brand" />
            <div className="text-sm font-medium text-white">No Watch Folders Added</div>
            <p className="max-w-sm text-xs text-zinc-400">
              Select any folder on the server to watch and browse all log files inside it.
            </p>
            <button
              type="button"
              onClick={() => setShowFolderPicker(true)}
              className="liquid-btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              <FolderPlus className="h-4 w-4" />
              Add Watch Folder
            </button>
          </div>
        ) : loading && lines.length === 0 ? (
          <div className="text-sm text-zinc-400">Loading system logs...</div>
        ) : filteredLines.length === 0 ? (
          <div className="text-sm text-zinc-500">No log entries found for the selected filters.</div>
        ) : (
          filteredLines.map((line, i) => {
            const lower = line.toLowerCase();
            const colorClass =
              lower.includes("error") ||
              lower.includes("fail") ||
              lower.includes("crit") ||
              lower.includes("emerg")
                ? "text-red-300"
                : lower.includes("warn")
                ? "text-amber-300"
                : "text-zinc-300";

            return (
              <div
                key={i}
                className={`flex gap-3 border-b border-white/[0.03] py-0.5 whitespace-pre-wrap break-words ${colorClass}`}
              >
                <span className="w-10 shrink-0 select-none text-right text-zinc-600">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">{line}</span>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Status Bar */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-white/[0.03] px-4 py-2 text-xs text-zinc-300">
        <div className="flex items-center gap-3">
          <span className="font-mono text-zinc-200">{activeSourceLabel}</span>
          <span className="text-zinc-500">·</span>
          <span>{filteredLines.length} entries</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <ToggleSwitch checked={autoRefresh} onChange={setAutoRefresh} label="Live (3s)" />

          <div className="flex items-center overflow-hidden rounded-lg border border-white/10 bg-white/[0.04]">
            <button
              type="button"
              onClick={() => setFontSize((s) => Math.max(11, s - 1))}
              title="Decrease font size"
              className="p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="px-1.5 font-mono text-[11px] text-zinc-300">{fontSize}px</span>
            <button
              type="button"
              onClick={() => setFontSize((s) => Math.min(20, s + 1))}
              title="Increase font size"
              className="p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyAll}
            className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] px-2.5 py-1 text-zinc-200 hover:bg-white/10"
          >
            <Copy className="h-3.5 w-3.5" />
            {copied ? "Copied" : "Copy"}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] px-2.5 py-1 text-zinc-200 hover:bg-white/10"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </button>
        </div>
      </footer>

      {showFolderPicker && (
        <Suspense fallback={null}>
          <PathBrowseModal
            mode="dir"
            initialPath={activeWatchDir || "/var/log"}
            onSelect={handleAddWatchDir}
            onClose={() => setShowFolderPicker(false)}
          />
        </Suspense>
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
