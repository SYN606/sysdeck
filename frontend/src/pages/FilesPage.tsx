import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowDownAZ,
  ArrowUp,
  ArrowUpAZ,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Home,
  Info,
  LayoutGrid,
  List,
  Pencil,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import ConfirmModal from "../components/ConfirmModal";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import FileEditorPane from "../components/FileEditorPane";
import FileIcon from "../components/FileIcon";
import Modal from "../components/Modal";
import PropertiesModal from "../components/PropertiesModal";
import { formatBytes, formatDate } from "../utils/format";
import type { FileEntry } from "../types";

interface FilesPageProps {
  homeDir: string;
}

interface DiskStats {
  total_bytes: number;
  used_bytes: number;
  free_bytes: number;
}

type SortKey = "name" | "owner" | "size" | "mod_time";

export default function FilesPage({ homeDir }: FilesPageProps) {
  const [path, setPath] = useState(homeDir);
  const [parent, setParent] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [disk, setDisk] = useState<DiskStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "grid">(() =>
    localStorage.getItem("sysdeck_fm_view") === "grid" ? "grid" : "list"
  );
  const [showHidden, setShowHidden] = useState<boolean>(() =>
    localStorage.getItem("sysdeck_fm_hidden") !== "false"
  );
  const [showSettings, setShowSettings] = useState(false);
  const [editingPathBar, setEditingPathBar] = useState(false);
  const [pathInput, setPathInput] = useState(homeDir);
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortAsc, setSortAsc] = useState(true);
  const [propsEntry, setPropsEntry] = useState<FileEntry | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
    localStorage.setItem("sysdeck_fm_view", viewMode);
  }, [viewMode]);

  useEffect(() => {
    localStorage.setItem("sysdeck_fm_hidden", String(showHidden));
  }, [showHidden]);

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
      setPathInput(data.path);
      setParent(data.parent ?? "");
      setEntries(data.entries ?? []);
      setDisk(data.disk ?? null);
      setSelected(new Set());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDir(path);
  }, []);

  const openEntry = async (entry: FileEntry) => {
    if (entry.is_dir) {
      loadDir(entry.path);
      return;
    }
    setError("");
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
    const res = await fetch("/api/files/mkdir", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: target }),
    });
    if (res.ok) loadDir(path);
    else setError(await res.text());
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
    const res = await fetch("/api/files/rename", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: entry.path, to }),
    });
    if (res.ok) loadDir(path);
    else setError(await res.text());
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

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setError("");
    try {
      const form = new FormData();
      form.append("path", path);
      Array.from(fileList).forEach((f) => form.append("files", f));
      const res = await fetch("/api/files/upload", { method: "POST", body: form });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      loadDir(path);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDownload = (entry: FileEntry) => {
    const url = `/api/files/download?path=${encodeURIComponent(entry.path)}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = entry.is_dir ? `${entry.name}.zip` : entry.name;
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
    const res = await fetch("/api/files/compress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paths, output }),
    });
    if (res.ok) loadDir(path);
    else setError(await res.text());
  };

  const handleExtract = async (entry: FileEntry) => {
    const dest = window.prompt("Extract to folder:", path);
    if (!dest?.trim()) return;
    const res = await fetch("/api/files/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: entry.path, dest: dest.trim() }),
    });
    if (res.ok) loadDir(path);
    else setError(await res.text());
  };

  const handleBatchDownloadZip = async () => {
    const paths = Array.from(selected);
    if (paths.length === 0) return;
    const res = await fetch("/api/files/zip-download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paths }),
    });
    if (!res.ok) {
      setError(await res.text());
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sysdeck-selection.zip";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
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

  const breadcrumbs = useMemo(() => {
    const parts = path.split("/").filter(Boolean);
    return parts.map((name, idx) => ({
      name,
      fullPath: "/" + parts.slice(0, idx + 1).join("/"),
    }));
  }, [path]);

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

  const selectedEntries = useMemo(
    () => sortedEntries.filter((e) => selected.has(e.path)),
    [sortedEntries, selected]
  );
  const singleSelected = selectedEntries.length === 1 ? selectedEntries[0] : null;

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

    const items: ContextMenuItem[] = [
      {
        label: entry.is_dir ? "Open Folder" : "Open in Editor",
        icon: FolderOpen,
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
      className="flex h-[calc(100vh-6.25rem)] flex-col gap-3"
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).tagName !== "TEXTAREA") {
          e.preventDefault();
          setMenuState({ x: e.clientX, y: e.clientY, entry: null });
        }
      }}
    >
      <div className="liquid-glass flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
        {/* Top Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => parent && loadDir(parent)}
              disabled={!parent}
              title="Up one folder"
              className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 transition hover:bg-white/10 disabled:opacity-35"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <button
              onClick={() => loadDir(homeDir)}
              title="Home directory"
              className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 transition hover:bg-white/10"
            >
              <Home className="h-4 w-4" />
            </button>
            <button
              onClick={() => loadDir(path)}
              title="Refresh"
              className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 transition hover:bg-white/10"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>

            {editingPathBar ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setEditingPathBar(false);
                  if (pathInput.trim()) loadDir(pathInput.trim());
                }}
                className="ml-2 flex items-center"
              >
                <input
                  value={pathInput}
                  onChange={(e) => setPathInput(e.target.value)}
                  onBlur={() => setEditingPathBar(false)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setPathInput(path);
                      setEditingPathBar(false);
                    }
                  }}
                  autoFocus
                  placeholder="/path/to/folder"
                  className="w-72 rounded-lg border border-orange-400/70 bg-black/60 px-3 py-1.5 font-mono text-sm text-white outline-none focus:ring-2 focus:ring-orange-400/20"
                />
              </form>
            ) : (
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    setPathInput(path);
                    setEditingPathBar(true);
                  }
                }}
                title="Click empty area or pencil to type a custom path"
                className="ml-2 flex items-center gap-1 overflow-x-auto rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-sm"
              >
                <button
                  onClick={() => loadDir("/")}
                  className="rounded px-1 text-zinc-300 hover:bg-white/10"
                >
                  /
                </button>
                {breadcrumbs.map((b) => (
                  <div key={b.fullPath} className="flex items-center gap-1">
                    <ChevronRight className="h-4 w-4 text-zinc-500" />
                    <button
                      onClick={() => loadDir(b.fullPath)}
                      className="rounded px-1.5 py-0.5 text-zinc-100 hover:bg-white/10"
                    >
                      {b.name}
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setPathInput(path);
                    setEditingPathBar(true);
                  }}
                  title="Enter custom path"
                  className="ml-1 rounded p-1 text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 z-10 h-4 w-4 text-zinc-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter..."
                className="w-44 rounded-lg border border-white/10 bg-black/40 py-1.5 pr-8 pl-8 text-sm text-white placeholder-zinc-500 outline-none focus:border-orange-400/70"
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
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              title="Upload files to this folder"
              className="liquid-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-60"
            >
              <Upload className="h-4 w-4" />
              {uploading ? "Uploading..." : "Upload"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => handleUploadFiles(e.target.files)}
            />

            <button
              onClick={handleNewFolder}
              title="New Folder"
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-sm font-medium text-zinc-100 hover:bg-white/15"
            >
              <FolderPlus className="h-4 w-4" />
              Folder
            </button>
            <button
              onClick={handleNewFile}
              title="New File"
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-sm font-medium text-zinc-100 hover:bg-white/15"
            >
              <FilePlus2 className="h-4 w-4" />
              File
            </button>

            <div className="flex overflow-hidden rounded-lg border border-white/15">
              <button
                onClick={() => setViewMode("list")}
                className={`p-2 transition ${viewMode === "list" ? "bg-gradient-to-r from-orange-500 to-amber-500 text-white" : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"}`}
                title="List view"
              >
                <List className="h-4 w-4" />
              </button>
              <button
                onClick={() => setViewMode("grid")}
                className={`p-2 transition ${viewMode === "grid" ? "bg-gradient-to-r from-orange-500 to-amber-500 text-white" : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"}`}
                title="Grid view"
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="border-b border-red-400/25 bg-red-500/10 px-4 py-2 text-sm text-red-300">
            {error}
          </div>
        )}

        {/* Split Body: Directory Listing + Centralized Text Editor */}
        <div className="flex min-h-0 flex-1 divide-x divide-white/10">
          <div
            className={`min-h-0 flex-1 overflow-auto p-2 transition ${
              dragActive ? "ring-2 ring-inset ring-orange-400/60 bg-orange-500/[0.05]" : ""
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
                        className="accent-orange-500"
                        aria-label="Select all"
                      />
                    </th>
                    <th className="px-3.5 py-2.5 font-medium">
                      <button onClick={() => toggleSort("name")} className="flex items-center gap-1 hover:text-white">
                        Name {sortKey === "name" && <SortIcon className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                    <th className="px-3.5 py-2.5 font-medium">
                      <button onClick={() => toggleSort("owner")} className="flex items-center gap-1 hover:text-white">
                        Owner {sortKey === "owner" && <SortIcon className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                    <th className="px-3.5 py-2.5 font-medium">Permissions</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">
                      <button onClick={() => toggleSort("size")} className="ml-auto flex items-center gap-1 hover:text-white">
                        Size {sortKey === "size" && <SortIcon className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                    <th className="px-3.5 py-2.5 font-medium">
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
                        className={`cursor-pointer border-b border-white/[0.05] transition hover:bg-white/[0.07] ${
                          isChecked || editorPath === entry.path ? "bg-white/[0.11]" : ""
                        }`}
                      >
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelect(entry.path)}
                            className="accent-orange-500"
                          />
                        </td>
                        <td className="flex items-center gap-3 px-3.5 py-2.5 text-zinc-100">
                          <FileIcon entry={entry} />
                          <span className="truncate">{entry.name}</span>
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[13px] text-zinc-400">
                          {entry.owner}:{entry.group}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[13px] text-zinc-400">
                          {entry.mode}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-zinc-400">
                          {entry.is_dir ? "—" : formatBytes(entry.size)}
                        </td>
                        <td className="px-3.5 py-2.5 text-zinc-400">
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
                      className={`relative flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-3.5 text-center transition hover:bg-white/[0.08] ${
                        isChecked || editorPath === entry.path
                          ? "border-orange-400/50 bg-white/[0.12]"
                          : "border-white/10 bg-white/[0.02]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelect(entry.path)}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute top-2 left-2 accent-orange-500"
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
            <FileEditorPane
              path={editorPath}
              content={editorContent}
              isDirty={isDirty}
              saving={saving}
              saveNotice={saveNotice}
              onChange={setEditorContent}
              onSave={handleSave}
              onClose={() => setEditorPath(null)}
            />
          )}
        </div>

        {/* Bottom Status Bar */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-white/[0.03] px-4 py-2 text-xs text-zinc-300">
          {/* Left: Item count + Total / Used / Unused (Free) storage */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-medium text-white">
              {sortedEntries.length} items
              {selected.size > 0 && (
                <span className="ml-1.5 text-orange-300">({selected.size} selected)</span>
              )}
            </span>
            {disk && disk.total_bytes > 0 && (
              <span className="flex items-center gap-1.5 border-l border-white/10 pl-3 text-zinc-400">
                <HardDrive className="h-3.5 w-3.5 text-orange-400" />
                <span>Total: <strong className="text-zinc-200">{formatBytes(disk.total_bytes)}</strong></span>
                <span>·</span>
                <span>Used: <strong className="text-zinc-200">{formatBytes(disk.used_bytes)}</strong></span>
                <span>·</span>
                <span>Unused: <strong className="text-emerald-300">{formatBytes(disk.free_bytes)}</strong></span>
              </span>
            )}
          </div>

          {/* Center/Right: Contextual Selection Actions + Settings */}
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedEntries.length > 0 && (
              <div className="mr-2 flex flex-wrap items-center gap-1.5 border-r border-white/10 pr-2.5">
                <button
                  onClick={() =>
                    singleSelected ? handleDownload(singleSelected) : handleBatchDownloadZip()
                  }
                  className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1 font-medium text-white transition hover:bg-white/15"
                >
                  <Download className="h-3.5 w-3.5" />
                  {singleSelected && !singleSelected.is_dir ? "Download" : "Download (.zip)"}
                </button>
                <button
                  onClick={() => handleCompress(Array.from(selected))}
                  className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1 font-medium text-white transition hover:bg-white/15"
                >
                  <Archive className="h-3.5 w-3.5" />
                  Compress
                </button>
                {singleSelected &&
                  !singleSelected.is_dir &&
                  singleSelected.name.toLowerCase().endsWith(".zip") && (
                    <button
                      onClick={() => handleExtract(singleSelected)}
                      className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1 font-medium text-white transition hover:bg-white/15"
                    >
                      <FileArchive className="h-3.5 w-3.5" />
                      Extract
                    </button>
                  )}
                {singleSelected && (
                  <>
                    <button
                      onClick={() => handleRename(singleSelected)}
                      className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1 font-medium text-white transition hover:bg-white/15"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Rename
                    </button>
                    <button
                      onClick={() => setPropsEntry(singleSelected)}
                      className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1 font-medium text-white transition hover:bg-white/15"
                    >
                      <Info className="h-3.5 w-3.5" />
                      Properties
                    </button>
                  </>
                )}
                <button
                  onClick={handleBatchDelete}
                  className="flex items-center gap-1 rounded-lg border border-red-400/30 bg-red-500/15 px-2.5 py-1 font-medium text-red-200 transition hover:bg-red-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
                <button
                  onClick={() => setSelected(new Set())}
                  title="Clear selection"
                  className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <button
              onClick={() => setShowHidden((v) => !v)}
              title="Toggle hidden files (.*)"
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition ${
                showHidden
                  ? "border-orange-400/40 bg-orange-500/15 text-orange-200"
                  : "border-white/10 bg-white/[0.04] text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
              }`}
            >
              {showHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              Hidden
            </button>

            <button
              onClick={() => setShowSettings(true)}
              title="File Manager Settings"
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-zinc-300 transition hover:bg-white/10 hover:text-white"
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>
        </footer>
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
        <Modal
          title={
            <div className="flex items-center gap-2.5">
              <Settings className="h-5 w-5 text-orange-400" />
              <span>File Manager Settings</span>
            </div>
          }
          onClose={() => setShowSettings(false)}
          maxWidthClass="max-w-sm"
        >
          <div className="space-y-4 text-sm text-zinc-300">
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
              <div>
                <div className="font-medium text-white">Show hidden files</div>
                <div className="text-xs text-zinc-400">Display dotfiles starting with &quot;.&quot;</div>
              </div>
              <input
                type="checkbox"
                checked={showHidden}
                onChange={(e) => setShowHidden(e.target.checked)}
                className="h-4 w-4 accent-orange-500"
              />
            </label>

            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
              <div>
                <div className="font-medium text-white">Default layout</div>
                <div className="text-xs text-zinc-400">List table or icon grid</div>
              </div>
              <div className="flex overflow-hidden rounded-lg border border-white/15">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  className={`px-2.5 py-1 text-xs ${
                    viewMode === "list" ? "bg-orange-500 text-white" : "bg-white/[0.04] text-zinc-300"
                  }`}
                >
                  List
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className={`px-2.5 py-1 text-xs ${
                    viewMode === "grid" ? "bg-orange-500 text-white" : "bg-white/[0.04] text-zinc-300"
                  }`}
                >
                  Grid
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
