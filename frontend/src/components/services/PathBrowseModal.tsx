import { useCallback, useEffect, useState } from "react";
import { ArrowUp, Check, FileCode2, Folder, FolderOpen, Home } from "lucide-react";
import Modal from "../Modal";
import type { FileEntry } from "../../types";

interface PathBrowseModalProps {
  mode: "dir" | "file";
  initialPath?: string;
  onSelect: (selectedPath: string) => void;
  onClose: () => void;
}

export default function PathBrowseModal({
  mode,
  initialPath = "/",
  onSelect,
  onClose,
}: PathBrowseModalProps) {
  const [path, setPath] = useState(initialPath || "/");
  const [parent, setParent] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (target: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/files?path=${encodeURIComponent(target)}`);
      if (!res.ok) {
        setError((await res.text()) || "Unable to open folder");
        return;
      }
      const data = await res.json();
      setPath(data.path);
      setParent(data.parent ?? "");
      setEntries(data.entries ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to open folder");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(initialPath || "/");
  }, [initialPath, load]);

  const visible = entries.filter((e) => (mode === "dir" ? e.is_dir : true));

  return (
    <Modal
      title={
        <div className="flex items-center gap-2.5">
          <FolderOpen className="h-5 w-5 text-brand" />
          <span>{mode === "dir" ? "Select Working Directory" : "Select Executable or Script"}</span>
        </div>
      }
      onClose={onClose}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-3 text-sm">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!parent}
            onClick={() => parent && load(parent)}
            title="Up"
            className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 hover:bg-white/10 disabled:opacity-35"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => load("/")}
            title="Root (/)"
            className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 hover:bg-white/10"
          >
            <Home className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1 truncate rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 font-mono text-xs text-zinc-200">
            {path}
          </div>
          {mode === "dir" && (
            <button
              type="button"
              onClick={() => {
                onSelect(path);
                onClose();
              }}
              className="liquid-btn-primary flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              <Check className="h-3.5 w-3.5" />
              Select
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        <div className="max-h-72 space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-black/40 p-2">
          {loading ? (
            <div className="p-3 text-xs text-zinc-400">Loading...</div>
          ) : visible.length === 0 ? (
            <div className="p-3 text-xs text-zinc-500">
              {mode === "dir" ? "No subfolders here." : "Empty folder."}
            </div>
          ) : (
            visible.map((e) => (
              <button
                key={e.path}
                type="button"
                onClick={() => {
                  if (e.is_dir) load(e.path);
                  else {
                    onSelect(e.path);
                    onClose();
                  }
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-zinc-200 transition hover:bg-white/10"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {e.is_dir ? (
                    <Folder className="h-4 w-4 shrink-0 text-brand" />
                  ) : (
                    <FileCode2 className="h-4 w-4 shrink-0 text-zinc-400" />
                  )}
                  <span className="truncate font-mono">{e.name}</span>
                </span>
                {e.is_dir && <span className="text-[11px] text-zinc-500">Open</span>}
              </button>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
}
