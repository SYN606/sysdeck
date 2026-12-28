import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Film, Music } from "lucide-react";
import Modal from "../Modal";
import { formatBytes } from "../../utils/format";
import type { MediaKind } from "../../utils/media";
import type { FileEntry } from "../../types";

interface MediaPlayerModalProps {
  entry: FileEntry;
  kind: MediaKind;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onDownload: (entry: FileEntry) => void;
  onClose: () => void;
}

export default function MediaPlayerModal({
  entry,
  kind,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onDownload,
  onClose,
}: MediaPlayerModalProps) {
  const [playbackError, setPlaybackError] = useState(false);

  useEffect(() => {
    setPlaybackError(false);
  }, [entry.path]);

  const streamUrl = `/api/files/stream?path=${encodeURIComponent(entry.path)}`;

  return (
    <Modal
      title={
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-brand/40 bg-brand/15 text-brand">
            {kind === "video" ? <Film className="h-4 w-4" /> : <Music className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{entry.name}</div>
            <div className="text-[11px] font-normal text-zinc-400">
              {kind === "video" ? "Video" : "Audio"} · {formatBytes(entry.size)}
            </div>
          </div>
        </div>
      }
      onClose={onClose}
      maxWidthClass={kind === "video" ? "max-w-4xl" : "max-w-lg"}
    >
      <div className="space-y-4">
        {playbackError ? (
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-center text-sm text-amber-200">
            <p className="mb-3">
              This browser cannot play <span className="font-mono">{entry.name}</span> directly.
            </p>
            <button
              type="button"
              onClick={() => onDownload(entry)}
              className="liquid-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              Download File
            </button>
          </div>
        ) : kind === "video" ? (
          <video
            key={entry.path}
            src={streamUrl}
            controls
            autoPlay
            playsInline
            onError={() => setPlaybackError(true)}
            className="max-h-[68vh] w-full rounded-xl border border-white/10 bg-black"
          />
        ) : (
          <div className="flex flex-col items-center gap-4 rounded-xl border border-white/10 bg-black/40 p-5">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-brand/35 bg-brand/15 text-brand">
              <Music className="h-8 w-8" />
            </div>
            <div className="w-full text-center">
              <div className="truncate text-sm font-medium text-white">{entry.name}</div>
              <div className="mt-0.5 text-xs text-zinc-400">{formatBytes(entry.size)}</div>
            </div>
            <audio
              key={entry.path}
              src={streamUrl}
              controls
              autoPlay
              onError={() => setPlaybackError(true)}
              className="w-full"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPrev}
              disabled={!hasPrev}
              className="flex items-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Previous
            </button>
            <button
              type="button"
              onClick={onNext}
              disabled={!hasNext}
              className="flex items-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-35"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onDownload(entry)}
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/15"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </button>
        </div>
      </div>
    </Modal>
  );
}
