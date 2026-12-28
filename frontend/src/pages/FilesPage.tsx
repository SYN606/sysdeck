import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Settings,
  Trash2,
  Upload,
} from "lucide-react";
import ConfirmModal from "../components/ConfirmModal";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import FileEditorPane from "../components/FileEditorPane";
import FileIcon from "../components/FileIcon";
import FileStatusBar, { type DiskStats } from "../components/files/FileStatusBar";
import FileToolbar from "../components/files/FileToolbar";
import MediaPlayerModal from "../components/files/MediaPlayerModal";
import Modal from "../components/Modal";
import PropertiesModal from "../components/PropertiesModal";
import { getCookie, setCookie } from "../utils/cookies";
import { formatBytes, formatDate } from "../utils/format";
import { getMediaKind } from "../utils/media";
import type { FileEntry } from "../types";

interface FilesPageProps {
  homeDir: string;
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
    getCookie("sysdeck_fm_view") === "grid" ? "grid" : "list"
  );
  const [showHidden, setShowHidden] = useState<boolean>(() =>
    getCookie("sysdeck_fm_hidden") === "true"
  );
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
        <FileToolbar
          path={path}
          parent={parent}
          homeDir={homeDir}
          loading={loading}
          uploading={uploading}
          search={search}
          viewMode={viewMode}
          onNavigate={loadDir}
          onRefresh={() => loadDir(path)}
          onSearchChange={setSearch}
          onUploadClick={() => fileInputRef.current?.click()}
          onNewFolder={handleNewFolder}
          onNewFile={handleNewFile}
          onViewModeChange={setViewMode}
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

        {/* Split Body: Directory Listing + Centralized Text Editor */}
        <div className="flex min-h-0 flex-1 divide-x divide-white/10">
          <div
            className={`min-h-0 flex-1 overflow-auto p-2 transition ${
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
                            className="accent-brand"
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
          <MediaPlayerModal
            entry={mediaEntry}
            kind={kind}
            hasPrev={idx > 0}
            hasNext={idx >= 0 && idx < mediaEntries.length - 1}
            onPrev={() => idx > 0 && setMediaEntry(mediaEntries[idx - 1])}
            onNext={() => idx >= 0 && idx < mediaEntries.length - 1 && setMediaEntry(mediaEntries[idx + 1])}
            onDownload={handleDownload}
            onClose={() => setMediaEntry(null)}
          />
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
        <Modal
          title={
            <div className="flex items-center gap-2.5">
              <Settings className="h-5 w-5 text-brand" />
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
                className="h-4 w-4 accent-brand"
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
                    viewMode === "list" ? "bg-brand text-white" : "bg-white/[0.04] text-zinc-300"
                  }`}
                >
                  List
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className={`px-2.5 py-1 text-xs ${
                    viewMode === "grid" ? "bg-brand text-white" : "bg-white/[0.04] text-zinc-300"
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
