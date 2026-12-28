import { useMemo, useState } from "react";
import {
  ArrowUp,
  ChevronRight,
  FilePlus2,
  FolderPlus,
  HardDrive,
  Home,
  LayoutGrid,
  List,
  Pencil,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";

interface FileToolbarProps {
  path: string;
  parent: string;
  homeDir: string;
  loading: boolean;
  uploading: boolean;
  search: string;
  viewMode: "list" | "grid";
  showDisks: boolean;
  onNavigate: (target: string) => void;
  onRefresh: () => void;
  onSearchChange: (val: string) => void;
  onUploadClick: () => void;
  onNewFolder: () => void;
  onNewFile: () => void;
  onViewModeChange: (mode: "list" | "grid") => void;
  onToggleDisks: () => void;
}

export default function FileToolbar({
  path,
  parent,
  homeDir,
  loading,
  uploading,
  search,
  viewMode,
  showDisks,
  onNavigate,
  onRefresh,
  onSearchChange,
  onUploadClick,
  onNewFolder,
  onNewFile,
  onViewModeChange,
  onToggleDisks,
}: FileToolbarProps) {
  const [editingPath, setEditingPath] = useState(false);
  const [pathInput, setPathInput] = useState(path);

  const breadcrumbs = useMemo(() => {
    const parts = path.split("/").filter(Boolean);
    return parts.map((name, idx) => ({
      name,
      fullPath: "/" + parts.slice(0, idx + 1).join("/"),
    }));
  }, [path]);

  const startEditPath = () => {
    setPathInput(path);
    setEditingPath(true);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => parent && onNavigate(parent)}
          disabled={!parent}
          title="Up one folder"
          className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 transition hover:bg-white/10 disabled:opacity-35"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
        <button
          onClick={() => onNavigate(homeDir)}
          title="Home directory"
          className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 transition hover:bg-white/10"
        >
          <Home className="h-4 w-4" />
        </button>
        <button
          onClick={onRefresh}
          title="Refresh"
          className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 transition hover:bg-white/10"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </button>
        <button
          onClick={onToggleDisks}
          title="Toggle Disks & Partitions sidebar"
          className={`rounded-lg border p-2 transition ${
            showDisks
              ? "border-brand/45 bg-brand/15 text-brand"
              : "border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/10"
          }`}
        >
          <HardDrive className="h-4 w-4" />
        </button>

        {editingPath ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setEditingPath(false);
              if (pathInput.trim()) onNavigate(pathInput.trim());
            }}
            className="ml-2 flex items-center"
          >
            <input
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              onBlur={() => setEditingPath(false)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setPathInput(path);
                  setEditingPath(false);
                }
              }}
              autoFocus
              placeholder="/path/to/folder"
              className="w-72 rounded-lg border border-brand/70 bg-black/60 px-3 py-1.5 font-mono text-sm text-white outline-none focus:ring-2 focus:ring-brand/20"
            />
          </form>
        ) : (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) startEditPath();
            }}
            title="Click empty area or pencil to type a custom path"
            className="ml-2 flex items-center gap-1 overflow-x-auto rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-sm"
          >
            <button
              onClick={() => onNavigate("/")}
              className="rounded px-1 text-zinc-300 hover:bg-white/10"
            >
              /
            </button>
            {breadcrumbs.map((b) => (
              <div key={b.fullPath} className="flex items-center gap-1">
                <ChevronRight className="h-4 w-4 text-zinc-500" />
                <button
                  onClick={() => onNavigate(b.fullPath)}
                  className="rounded px-1.5 py-0.5 text-zinc-100 hover:bg-white/10"
                >
                  {b.name}
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={startEditPath}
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
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter..."
            className="w-44 rounded-lg border border-white/10 bg-black/40 py-1.5 pr-8 pl-8 text-sm text-white placeholder-zinc-500 outline-none focus:border-brand/70"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              title="Clear filter"
              aria-label="Clear filter"
              className="absolute top-2 right-2 z-10 rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          onClick={onUploadClick}
          disabled={uploading}
          title="Upload files to this folder"
          className="liquid-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-60"
        >
          <Upload className="h-4 w-4" />
          {uploading ? "Uploading..." : "Upload"}
        </button>

        <button
          onClick={onNewFolder}
          title="New Folder"
          className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-sm font-medium text-zinc-100 hover:bg-white/15"
        >
          <FolderPlus className="h-4 w-4" />
          Folder
        </button>
        <button
          onClick={onNewFile}
          title="New File"
          className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-sm font-medium text-zinc-100 hover:bg-white/15"
        >
          <FilePlus2 className="h-4 w-4" />
          File
        </button>

        <div className="flex overflow-hidden rounded-lg border border-white/15">
          <button
            onClick={() => onViewModeChange("list")}
            className={`p-2 transition ${viewMode === "list" ? "liquid-btn-primary" : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"}`}
            title="List view"
          >
            <List className="h-4 w-4" />
          </button>
          <button
            onClick={() => onViewModeChange("grid")}
            className={`p-2 transition ${viewMode === "grid" ? "liquid-btn-primary" : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"}`}
            title="Grid view"
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
