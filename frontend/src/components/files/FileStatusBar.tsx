import {
  Archive,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  HardDrive,
  Info,
  Pencil,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { formatBytes } from "../../utils/format";
import type { FileEntry } from "../../types";

export interface DiskStats {
  total_bytes: number;
  used_bytes: number;
  free_bytes: number;
}

interface FileStatusBarProps {
  itemCount: number;
  selectedEntries: FileEntry[];
  disk: DiskStats | null;
  showHidden: boolean;
  onDownload: (entry: FileEntry) => void;
  onBatchDownload: () => void;
  onCompress: () => void;
  onExtract: (entry: FileEntry) => void;
  onRename: (entry: FileEntry) => void;
  onProperties: (entry: FileEntry) => void;
  onDelete: () => void;
  onClearSelection: () => void;
  onToggleHidden: () => void;
  onOpenSettings: () => void;
}

export default function FileStatusBar({
  itemCount,
  selectedEntries,
  disk,
  showHidden,
  onDownload,
  onBatchDownload,
  onCompress,
  onExtract,
  onRename,
  onProperties,
  onDelete,
  onClearSelection,
  onToggleHidden,
  onOpenSettings,
}: FileStatusBarProps) {
  const single = selectedEntries.length === 1 ? selectedEntries[0] : null;
  const isSingleZip = single !== null && !single.is_dir && single.name.toLowerCase().endsWith(".zip");

  return (
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-white/[0.03] px-4 py-2 text-xs text-zinc-300">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium text-white">
          {itemCount} items
          {selectedEntries.length > 0 && (
            <span className="ml-1.5 text-brand">({selectedEntries.length} selected)</span>
          )}
        </span>
        {disk && disk.total_bytes > 0 && (
          <span className="flex items-center gap-1.5 border-l border-white/10 pl-3 text-zinc-400">
            <HardDrive className="h-3.5 w-3.5 text-brand" />
            <span>
              Total: <strong className="text-zinc-200">{formatBytes(disk.total_bytes)}</strong>
            </span>
            <span>·</span>
            <span>
              Used: <strong className="text-zinc-200">{formatBytes(disk.used_bytes)}</strong>
            </span>
            <span>·</span>
            <span>
              Unused: <strong className="text-emerald-300">{formatBytes(disk.free_bytes)}</strong>
            </span>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {selectedEntries.length > 0 && (
          <div className="mr-2 flex flex-wrap items-center gap-1.5 border-r border-white/10 pr-2.5">
            <button
              onClick={() => (single ? onDownload(single) : onBatchDownload())}
              className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1 font-medium text-white transition hover:bg-white/15"
            >
              <Download className="h-3.5 w-3.5" />
              {single && !single.is_dir ? "Download" : "Download (.zip)"}
            </button>
            <button
              onClick={onCompress}
              className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1 font-medium text-white transition hover:bg-white/15"
            >
              <Archive className="h-3.5 w-3.5" />
              Compress
            </button>
            {isSingleZip && single && (
              <button
                onClick={() => onExtract(single)}
                className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1 font-medium text-white transition hover:bg-white/15"
              >
                <FileArchive className="h-3.5 w-3.5" />
                Extract
              </button>
            )}
            {single && (
              <>
                <button
                  onClick={() => onRename(single)}
                  className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1 font-medium text-white transition hover:bg-white/15"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Rename
                </button>
                <button
                  onClick={() => onProperties(single)}
                  className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1 font-medium text-white transition hover:bg-white/15"
                >
                  <Info className="h-3.5 w-3.5" />
                  Properties
                </button>
              </>
            )}
            <button
              onClick={onDelete}
              className="flex items-center gap-1 rounded-lg border border-red-400/30 bg-red-500/15 px-2.5 py-1 font-medium text-red-200 transition hover:bg-red-500/25"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
            <button
              onClick={onClearSelection}
              title="Clear selection"
              className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <button
          onClick={onToggleHidden}
          title="Toggle hidden files (.*)"
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition ${
            showHidden
              ? "border-brand/45 bg-brand/15 text-brand"
              : "border-white/10 bg-white/[0.04] text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
          }`}
        >
          {showHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          Hidden
        </button>

        <button
          onClick={onOpenSettings}
          title="File Manager Settings"
          className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-zinc-300 transition hover:bg-white/10 hover:text-white"
        >
          <Settings className="h-3.5 w-3.5" />
          Settings
        </button>
      </div>
    </footer>
  );
}
