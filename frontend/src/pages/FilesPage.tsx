import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowDownAZ,
  ArrowUpAZ,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  Info,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import ConfirmModal from "../components/ConfirmModal";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import FileIcon from "../components/FileIcon";
import FileDrivesSidebar, { type StorageDevice } from "../components/files/FileDrivesSidebar";
import FileSettingsModal, { type PreferredMediaQuality, type SortKey } from "../components/files/FileSettingsModal";
import FileStatusBar, { type DiskStats } from "../components/files/FileStatusBar";
import FileToolbar from "../components/files/FileToolbar";
import PropertiesModal from "../components/PropertiesModal";

const FileEditorPane = lazy(() => import("../components/FileEditorPane"));
const MediaPlayerModal = lazy(() => import("../components/files/MediaPlayerModal"));
import { getCookie, setCookie } from "../utils/cookies";
import { formatBytes, formatDate } from "../utils/format";
import { getMediaKind } from "../utils/media";
import type { FileEntry } from "../types";

interface FilesPageProps {
  homeDir: string;
}

export default function FilesPage({ homeDir }: FilesPageProps) {
  const [path, setPath] = useState(homeDir);
  const [parent, setParent] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [disk, setDisk] = useState<DiskStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "grid">(() =>
    getCookie("sysdeck_fm_view") === "grid" ? "grid" : "list"
  );
  const [showHidden, setShowHidden] = useState<boolean>(() =>
    getCookie("sysdeck_fm_hidden") === "true"
  );
  const [showDisks, setShowDisks] = useState<boolean>(() =>
    getCookie("sysdeck_fm_disks") !== "false"
  );
  const [editorFontSize, setEditorFontSize] = useState<number>(() => {
    const saved = Number(getCookie("sysdeck_fm_editor_fs"));
    return Number.isFinite(saved) && saved >= 11 && saved <= 22 ? saved : 13;
  });
  const [editorWordWrap, setEditorWordWrap] = useState<boolean>(() =>
    getCookie("sysdeck_fm_editor_wrap") === "true"
  );
  const [mediaQuality, setMediaQuality] = useState<PreferredMediaQuality>(() => {
    const saved = getCookie("sysdeck_fm_media_q");
    return saved === "direct" || saved === "720p" || saved === "480p" ? saved : "auto";
  });
  const [devices, setDevices] = useState<StorageDevice[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>(() => {
    const saved = getCookie("sysdeck_fm_sort_key");
    return saved === "owner" || saved === "size" || saved === "mod_time" ? saved : "name";
  });
  const [sortAsc, setSortAsc] = useState<boolean>(() =>
    getCookie("sysdeck_fm_sort_asc") !== "false"
  );
  const [propsEntry, setPropsEntry] = useState<FileEntry | null>(null);
  const [mediaEntry, setMediaEntry] = useState<FileEntry | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [uploading, setUploading] = useState(false);
  const [transfer, setTransfer] = useState<{
    kind: "upload" | "download";
    label: string;
    loaded: number;
    total: number;
  } | null>(null);
  const transferAbortRef = useRef<(() => void) | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      transferAbortRef.current?.();
    };
  }, []);

  const [menuState, setMenuState] = useState<{
    x: number;
    y: number;
    entry: FileEntry | null;
  } | null>(null);

  const [editorPath, setEditorPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");

  const isDirty = editorPath !== null && editorContent !== savedContent;

  useEffect(() => {
    setCookie("sysdeck_fm_view", viewMode, 7);
  }, [viewMode]);

  useEffect(() => {
    setCookie("sysdeck_fm_hidden", String(showHidden), 7);
  }, [showHidden]);

  useEffect(() => {
    setCookie("sysdeck_fm_sort_key", sortKey, 7);
  }, [sortKey]);

  useEffect(() => {
    setCookie("sysdeck_fm_sort_asc", String(sortAsc), 7);
  }, [sortAsc]);

  useEffect(() => {
    setCookie("sysdeck_fm_disks", String(showDisks), 7);
  }, [showDisks]);

  useEffect(() => {
    setCookie("sysdeck_fm_editor_fs", String(editorFontSize), 7);
  }, [editorFontSize]);

  useEffect(() => {
    setCookie("sysdeck_fm_editor_wrap", String(editorWordWrap), 7);
  }, [editorWordWrap]);

  useEffect(() => {
    setCookie("sysdeck_fm_media_q", mediaQuality, 7);
  }, [mediaQuality]);

  const resetSettings = () => {
    setShowHidden(false);
    setShowDisks(true);
    setViewMode("list");
    setSortKey("name");
    setSortAsc(true);
    setEditorFontSize(13);
    setEditorWordWrap(false);
    setMediaQuality("auto");
  };

  const loadMounts = useCallback(async () => {
    setLoadingDevices(true);
    try {
      const res = await fetch("/api/files/mounts");
      if (res.ok) {
        const data = await res.json();
        setDevices(data.devices ?? []);
      }
    } catch {
      // Non-fatal: directory listing still works if mount scan fails
    } finally {
      setLoadingDevices(false);
    }
  }, []);

  const loadDir = useCallback(async (targetPath: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/files?path=${encodeURIComponent(targetPath)}`);
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      const data = await res.json();
      setPath(data.path);
      setParent(data.parent ?? "");
      setEntries(data.entries ?? []);
      setDisk(data.disk ?? null);
      setSelected(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load directory");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDir(path);
    loadMounts();
  }, []);

  const openEntry = async (entry: FileEntry) => {
    if (entry.is_dir) {
      loadDir(entry.path);
      return;
    }
    if (getMediaKind(entry.name)) {
      setMediaEntry(entry);
      return;
    }
    setError("");
    try {
      const res = await fetch(`/api/files/read?path=${encodeURIComponent(entry.path)}`);
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      const data = await res.json();
      setEditorPath(data.path);
      setEditorContent(data.content);
      setSavedContent(data.content);
      setSaveNotice("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open file");
    }
  };

  const handleSave = useCallback(async () => {
    if (!editorPath) return;
    setSaving(true);
    setSaveNotice("");
    try {
      const res = await fetch("/api/files/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: editorPath, content: editorContent }),
      });
      if (!res.ok) {
        setSaveNotice(`Error: ${await res.text()}`);
        return;
      }
      setSavedContent(editorContent);
      setSaveNotice("Saved");
      loadDir(path);
      setTimeout(() => setSaveNotice(""), 2000);
    } finally {
      setSaving(false);
    }
  }, [editorPath, editorContent, path, loadDir]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && editorPath) {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editorPath, handleSave]);

  const handleNewFolder = async () => {
    const name = window.prompt("New folder name:");
    if (!name?.trim()) return;
    const target = `${path.replace(/\/+$/, "")}/${name.trim()}`;
    try {
      const res = await fetch("/api/files/mkdir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: target }),
      });
      if (res.ok) loadDir(path);
      else setError(await res.text());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create folder");
    }
  };

  const handleNewFile = () => {
    const name = window.prompt("New file name:");
    if (!name?.trim()) return;
    const target = `${path.replace(/\/+$/, "")}/${name.trim()}`;
    setEditorPath(target);
    setEditorContent("");
    setSavedContent("");
    setSaveNotice("New unsaved file");
  };

  const handleRename = async (entry: FileEntry) => {
    const newName = window.prompt("Rename to:", entry.name);
    if (!newName?.trim() || newName === entry.name) return;
    const to = `${path.replace(/\/+$/, "")}/${newName.trim()}`;
    try {
      const res = await fetch("/api/files/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: entry.path, to }),
      });
      if (res.ok) loadDir(path);
      else setError(await res.text());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename item");
    }
  };

  const handleDelete = (entry: FileEntry) => {
    setConfirmDelete([entry.path]);
  };

  const executeConfirmedDelete = async () => {
    if (!confirmDelete || confirmDelete.length === 0) return;
    setDeleting(true);
    try {
      for (const p of confirmDelete) {
        const res = await fetch(`/api/files?path=${encodeURIComponent(p)}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          setError(await res.text());
          break;
        }
        if (editorPath === p) setEditorPath(null);
      }
      setConfirmDelete(null);
      loadDir(path);
    } finally {
      setDeleting(false);
    }
  };

  const handleUploadFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
    const label =
      files.length === 1
        ? `Uploading ${files[0].name}`
        : `Uploading ${files.length} files`;

    setUploading(true);
    setError("");
    setTransfer({ kind: "upload", label, loaded: 0, total: totalBytes });

    const form = new FormData();
    form.append("path", path);
    files.forEach((f) => form.append("files", f));

    const xhr = new XMLHttpRequest();
    transferAbortRef.current = () => xhr.abort();

    xhr.upload.onprogress = (ev) => {
      const total = ev.lengthComputable && ev.total > 0 ? ev.total : totalBytes;
      setTransfer({ kind: "upload", label, loaded: ev.loaded, total });
    };

    xhr.onload = () => {
      transferAbortRef.current = null;
      setUploading(false);
      setTransfer(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (xhr.status >= 200 && xhr.status < 300) {
        loadDir(path);
      } else {
        setError(xhr.responseText || `Upload failed (${xhr.status})`);
      }
    };

    xhr.onerror = () => {
      transferAbortRef.current = null;
      setUploading(false);
      setTransfer(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setError("Network error during upload.");
    };

    xhr.onabort = () => {
      transferAbortRef.current = null;
      setUploading(false);
      setTransfer(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    };

    xhr.open("POST", `/api/files/upload?path=${encodeURIComponent(path)}`);
    xhr.send(form);
  };

  const streamDownload = async (
    url: string,
    init: RequestInit | undefined,
    filename: string,
    knownTotal = 0
  ) => {
    const controller = new AbortController();
    transferAbortRef.current = () => controller.abort();
    setError("");
    setTransfer({
      kind: "download",
      label: `Downloading ${filename}`,
      loaded: 0,
      total: knownTotal,
    });

    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if (!res.ok) {
        setError((await res.text()) || `Download failed (${res.status})`);
        return;
      }

      const headerLen = Number(res.headers.get("Content-Length") || 0);
      const total = headerLen > 0 ? headerLen : knownTotal;
      const reader = res.body?.getReader();

      if (!reader) {
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(blobUrl);
        return;
      }

      const chunks: Uint8Array[] = [];
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          setTransfer({
            kind: "download",
            label: `Downloading ${filename}`,
            loaded,
            total,
          });
        }
      }

      const blob = new Blob(chunks as BlobPart[]);
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof Error ? err.message : "Download failed");
      }
    } finally {
      transferAbortRef.current = null;
      setTransfer(null);
    }
  };

  const handleDownload = (entry: FileEntry) => {
    const url = `/api/files/download?path=${encodeURIComponent(entry.path)}`;
    const filename = entry.is_dir ? `${entry.name}.zip` : entry.name;
    // Stream files up to 256 MB with live progress; use native browser streaming for huge files/folders.
    if (!entry.is_dir && entry.size <= 256 * 1024 * 1024) {
      void streamDownload(url, undefined, filename, entry.size);
      return;
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleCompress = async (paths: string[]) => {
    if (paths.length === 0) return;
    const defaultName =
      paths.length === 1
        ? `${paths[0].split("/").pop()}.zip`
        : "archive.zip";
    const name = window.prompt("Archive name (.zip):", defaultName);
    if (!name?.trim()) return;
    const output = `${path.replace(/\/+$/, "")}/${name.trim()}`;
    try {
      const res = await fetch("/api/files/compress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths, output }),
      });
      if (res.ok) loadDir(path);
      else setError(await res.text());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to compress files");
    }
  };

  const handleExtract = async (entry: FileEntry) => {
    const dest = window.prompt("Extract to folder:", path);
    if (!dest?.trim()) return;
    try {
      const res = await fetch("/api/files/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: entry.path, dest: dest.trim() }),
      });
      if (res.ok) loadDir(path);
      else setError(await res.text());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to extract archive");
    }
  };

  const handleBatchDownloadZip = () => {
    const paths = Array.from(selected);
    if (paths.length === 0) return;
    void streamDownload(
      "/api/files/zip-download",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths }),
      },
      "sysdeck-selection.zip"
    );
  };

  const handleBatchDelete = () => {
    const paths = Array.from(selected);
    if (paths.length === 0) return;
    setConfirmDelete(paths);
  };

  const toggleSelect = (targetPath: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(targetPath)) next.delete(targetPath);
      else next.add(targetPath);
      return next;
    });
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const sortedEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = entries.filter((e) => {
      if (!showHidden && e.name.startsWith(".")) return false;
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });
    list.sort((a, b) => {
      if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;
      let cmp = 0;
      if (sortKey === "name") cmp = a.name.localeCompare(b.name);
      else if (sortKey === "owner") cmp = a.owner.localeCompare(b.owner);
      else if (sortKey === "size") cmp = a.size - b.size;
      else if (sortKey === "mod_time") cmp = a.mod_time - b.mod_time;
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [entries, search, showHidden, sortKey, sortAsc]);

  const mediaEntries = useMemo(
    () => sortedEntries.filter((e) => !e.is_dir && getMediaKind(e.name) !== null),
    [sortedEntries]
  );

  const selectedEntries = useMemo(
    () => sortedEntries.filter((e) => selected.has(e.path)),
    [sortedEntries, selected]
  );

  const allSelected =
    sortedEntries.length > 0 && sortedEntries.every((e) => selected.has(e.path));

  const toggleSelectAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(sortedEntries.map((e) => e.path)));
  };

  const contextItems = useMemo<ContextMenuItem[]>(() => {
    if (!menuState) return [];
    const entry = menuState.entry;
    if (!entry) {
      return [
        { label: "Upload Files", icon: Upload, onClick: () => fileInputRef.current?.click() },
        { label: "New Folder", icon: FolderPlus, onClick: handleNewFolder, dividerBefore: true },
        { label: "New File", icon: FilePlus2, onClick: handleNewFile },
        {
          label: showHidden ? "Hide Hidden Files" : "Show Hidden Files",
          icon: showHidden ? EyeOff : Eye,
          onClick: () => setShowHidden((v) => !v),
          dividerBefore: true,
        },
        { label: "Refresh", icon: RefreshCw, onClick: () => loadDir(path) },
      ];
    }

    const targets = selected.has(entry.path) ? Array.from(selected) : [entry.path];
    const isZip = !entry.is_dir && entry.name.toLowerCase().endsWith(".zip");
    const mediaKind = entry.is_dir ? null : getMediaKind(entry.name);

    const items: ContextMenuItem[] = [
      {
        label: entry.is_dir
          ? "Open Folder"
          : mediaKind === "video"
          ? "Play Video"
          : mediaKind === "audio"
          ? "Play Audio"
          : "Open in Editor",
        icon: mediaKind ? Play : FolderOpen,
        onClick: () => openEntry(entry),
      },
      {
        label: entry.is_dir ? "Download (.zip)" : "Download",
        icon: Download,
        onClick: () => handleDownload(entry),
      },
      {
        label: targets.length > 1 ? `Compress ${targets.length} items (.zip)` : "Compress to .zip",
        icon: Archive,
        onClick: () => handleCompress(targets),
      },
    ];

    if (isZip) {
      items.push({
        label: "Extract Here",
        icon: FileArchive,
        onClick: () => handleExtract(entry),
      });
    }

    items.push(
      {
        label: "Copy Path",
        icon: Copy,
        onClick: () => navigator.clipboard?.writeText(entry.path),
        dividerBefore: true,
      },
      {
        label: "Rename",
        icon: Pencil,
        onClick: () => handleRename(entry),
      },
      {
        label: "Properties",
        icon: Info,
        onClick: () => setPropsEntry(entry),
      },
      {
        label: "Delete",
        icon: Trash2,
        onClick: () => handleDelete(entry),
        danger: true,
        dividerBefore: true,
      }
    );

    return items;
  }, [menuState, path, showHidden, selected, loadDir]);

  const SortIcon = sortAsc ? ArrowUpAZ : ArrowDownAZ;

  return (
    <div
      className="flex h-full min-h-0 flex-col gap-3"
      onContextMenu={(e) => {
        const target = e.target as HTMLElement;
        if (target.tagName !== "TEXTAREA" && !target.closest(".cm-editor")) {
          e.preventDefault();
          e.stopPropagation();
          setMenuState({ x: e.clientX, y: e.clientY, entry: null });
        }
      }}
    >
      <div className="liquid-glass flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
        {/* Top Toolbar */}
        <FileToolbar
          path={path}
          parent={parent}
          homeDir={homeDir}
          loading={loading}
          uploading={uploading}
          search={search}
          viewMode={viewMode}
          showDisks={showDisks}
          onNavigate={loadDir}
          onRefresh={() => {
            loadDir(path);
            loadMounts();
          }}
          onSearchChange={setSearch}
          onUploadClick={() => fileInputRef.current?.click()}
          onNewFolder={handleNewFolder}
          onNewFile={handleNewFile}
          onViewModeChange={setViewMode}
          onToggleDisks={() => setShowDisks((v) => !v)}
        />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => handleUploadFiles(e.target.files)}
        />

        {error && (
          <div className="border-b border-red-400/25 bg-red-500/10 px-4 py-2 text-sm text-red-300">
            {error}
          </div>
        )}

        {transfer && (
          <div className="border-b border-brand/25 bg-brand/[0.08] px-4 py-2.5 text-xs">
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2 font-medium text-white">
                {transfer.kind === "upload" ? (
                  <Upload className="h-3.5 w-3.5 shrink-0 text-brand" />
                ) : (
                  <Download className="h-3.5 w-3.5 shrink-0 text-brand" />
                )}
                <span className="truncate">{transfer.label}</span>
              </div>
              <div className="flex shrink-0 items-center gap-3 font-mono text-zinc-300">
                <span>
                  {transfer.total > 0
                    ? `${Math.min(100, Math.round((transfer.loaded / transfer.total) * 100))}% · ${formatBytes(transfer.loaded)} / ${formatBytes(transfer.total)}`
                    : formatBytes(transfer.loaded)}
                </span>
                <button
                  type="button"
                  onClick={() => transferAbortRef.current?.()}
                  title="Cancel transfer"
                  className="rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              {transfer.total > 0 ? (
                <div
                  className="h-full rounded-full bg-brand transition-all duration-150"
                  style={{
                    width: `${Math.min(100, Math.round((transfer.loaded / transfer.total) * 100))}%`,
                  }}
                />
              ) : (
                <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
              )}
            </div>
          </div>
        )}

        {/* Split Body: Disks Sidebar + Directory Listing + Centralized Text Editor */}
        <div className="relative flex min-h-0 flex-1 divide-x divide-white/10">
          {showDisks && (
            <div className="max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-20 max-md:flex max-md:bg-[#09090d]/95 max-md:backdrop-blur-xl">
              <FileDrivesSidebar
                currentPath={path}
                homeDir={homeDir}
                devices={devices}
                loading={loadingDevices}
                onNavigate={loadDir}
              />
            </div>
          )}
          <div
            className={`min-h-0 min-w-0 flex-1 overflow-auto p-2 transition ${
              dragActive ? "ring-2 ring-inset ring-brand/60 bg-brand/[0.05]" : ""
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              handleUploadFiles(e.dataTransfer.files);
            }}
          >
            {viewMode === "list" ? (
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                    <th className="w-10 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleSelectAll}
                        className="accent-brand"
                        aria-label="Select all"
                      />
                    </th>
                    <th className="px-3.5 py-2.5 font-medium">
                      <button onClick={() => toggleSort("name")} className="flex items-center gap-1 hover:text-white">
                        Name {sortKey === "name" && <SortIcon className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                    <th className="hidden px-3.5 py-2.5 font-medium md:table-cell">
                      <button onClick={() => toggleSort("owner")} className="flex items-center gap-1 hover:text-white">
                        Owner {sortKey === "owner" && <SortIcon className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                    <th className="hidden px-3.5 py-2.5 font-medium md:table-cell">Permissions</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">
                      <button onClick={() => toggleSort("size")} className="ml-auto flex items-center gap-1 hover:text-white">
                        Size {sortKey === "size" && <SortIcon className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                    <th className="hidden px-3.5 py-2.5 font-medium lg:table-cell">
                      <button onClick={() => toggleSort("mod_time")} className="flex items-center gap-1 hover:text-white">
                        Modified {sortKey === "mod_time" && <SortIcon className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedEntries.map((entry) => {
                    const isChecked = selected.has(entry.path);
                    return (
                      <tr
                        key={entry.path}
                        onClick={(e) => {
                          if (e.ctrlKey || e.metaKey) {
                            toggleSelect(entry.path);
                          } else {
                            openEntry(entry);
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setMenuState({ x: e.clientX, y: e.clientY, entry });
                        }}
                        className={`perf-row cursor-pointer border-b border-white/[0.05] transition hover:bg-white/[0.07] ${
                          isChecked || editorPath === entry.path ? "bg-white/[0.11]" : ""
                        }`}
                      >
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelect(entry.path)}
                            className="accent-brand"
                          />
                        </td>
                        <td className="min-w-[160px] max-w-[260px] px-3.5 py-2.5 text-zinc-100">
                          <div className="flex items-center gap-3">
                            <FileIcon entry={entry} />
                            <span className="truncate">{entry.name}</span>
                          </div>
                        </td>
                        <td className="hidden whitespace-nowrap px-3.5 py-2.5 font-mono text-[13px] text-zinc-400 md:table-cell">
                          {entry.owner}:{entry.group}
                        </td>
                        <td className="hidden whitespace-nowrap px-3.5 py-2.5 font-mono text-[13px] text-zinc-400 md:table-cell">
                          {entry.mode}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-right text-zinc-400">
                          {entry.is_dir ? "—" : formatBytes(entry.size)}
                        </td>
                        <td className="hidden whitespace-nowrap px-3.5 py-2.5 text-zinc-400 lg:table-cell">
                          {formatDate(entry.mod_time)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 p-2 sm:grid-cols-4 lg:grid-cols-6">
                {sortedEntries.map((entry) => {
                  const isChecked = selected.has(entry.path);
                  return (
                    <div
                      key={entry.path}
                      onClick={(e) => {
                        if (e.ctrlKey || e.metaKey) toggleSelect(entry.path);
                        else openEntry(entry);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMenuState({ x: e.clientX, y: e.clientY, entry });
                      }}
                      className={`perf-row relative flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-3.5 text-center transition hover:bg-white/[0.08] ${
                        isChecked || editorPath === entry.path
                          ? "border-brand/50 bg-white/[0.12]"
                          : "border-white/10 bg-white/[0.02]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelect(entry.path)}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute top-2 left-2 accent-brand"
                      />
                      <FileIcon entry={entry} className="h-6 w-6" />
                      <span className="w-full truncate text-sm text-zinc-100">
                        {entry.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {editorPath && (
            <Suspense
              fallback={
                <div className="flex w-96 shrink-0 items-center justify-center bg-[#07070a] text-xs text-zinc-400">
                  Loading editor...
                </div>
              }
            >
              <FileEditorPane
                path={editorPath}
                content={editorContent}
                isDirty={isDirty}
                saving={saving}
                saveNotice={saveNotice}
                fontSize={editorFontSize}
                wordWrap={editorWordWrap}
                onFontSizeChange={setEditorFontSize}
                onChange={setEditorContent}
                onSave={handleSave}
                onClose={() => setEditorPath(null)}
              />
            </Suspense>
          )}
        </div>

        {/* Bottom Status Bar */}
        <FileStatusBar
          itemCount={sortedEntries.length}
          selectedEntries={selectedEntries}
          disk={disk}
          showHidden={showHidden}
          onDownload={handleDownload}
          onBatchDownload={handleBatchDownloadZip}
          onCompress={() => handleCompress(Array.from(selected))}
          onExtract={handleExtract}
          onRename={handleRename}
          onProperties={setPropsEntry}
          onDelete={handleBatchDelete}
          onClearSelection={() => setSelected(new Set())}
          onToggleHidden={() => setShowHidden((v) => !v)}
          onOpenSettings={() => setShowSettings(true)}
        />
      </div>

      {menuState && (
        <ContextMenu
          x={menuState.x}
          y={menuState.y}
          items={contextItems}
          onClose={() => setMenuState(null)}
        />
      )}

      {propsEntry && (
        <PropertiesModal
          entry={propsEntry}
          onClose={() => setPropsEntry(null)}
          onUpdated={() => loadDir(path)}
        />
      )}

      {mediaEntry && (() => {
        const kind = getMediaKind(mediaEntry.name);
        if (!kind) return null;
        const idx = mediaEntries.findIndex((e) => e.path === mediaEntry.path);
        return (
          <Suspense fallback={null}>
            <MediaPlayerModal
              entry={mediaEntry}
              kind={kind}
              preferredQuality={mediaQuality}
              hasPrev={idx > 0}
              hasNext={idx >= 0 && idx < mediaEntries.length - 1}
              onPrev={() => idx > 0 && setMediaEntry(mediaEntries[idx - 1])}
              onNext={() => idx >= 0 && idx < mediaEntries.length - 1 && setMediaEntry(mediaEntries[idx + 1])}
              onDownload={handleDownload}
              onClose={() => setMediaEntry(null)}
            />
          </Suspense>
        );
      })()}

      {confirmDelete && (
        <ConfirmModal
          title={
            confirmDelete.length === 1
              ? `Delete "${confirmDelete[0].split("/").pop()}"?`
              : `Delete ${confirmDelete.length} selected items?`
          }
          message="This will permanently remove the selected item(s) from the filesystem and cannot be undone."
          confirmLabel="Delete"
          loading={deleting}
          onConfirm={executeConfirmedDelete}
          onClose={() => setConfirmDelete(null)}
        />
      )}

      {showSettings && (
        <FileSettingsModal
          showHidden={showHidden}
          showDisks={showDisks}
          viewMode={viewMode}
          sortKey={sortKey}
          sortAsc={sortAsc}
          editorFontSize={editorFontSize}
          editorWordWrap={editorWordWrap}
          mediaQuality={mediaQuality}
          onShowHiddenChange={setShowHidden}
          onShowDisksChange={setShowDisks}
          onViewModeChange={setViewMode}
          onSortKeyChange={setSortKey}
          onSortAscChange={setSortAsc}
          onEditorFontSizeChange={setEditorFontSize}
          onEditorWordWrapChange={setEditorWordWrap}
          onMediaQualityChange={setMediaQuality}
          onResetDefaults={resetSettings}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
