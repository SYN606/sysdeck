import { useEffect, useRef, useState } from "react";
import { ArrowUpCircle, ExternalLink, RefreshCw } from "lucide-react";
import Modal from "./Modal";

export interface UpdateInfo {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  release_url: string;
  release_notes: string;
  published_at: string;
  asset_name?: string;
  can_self_update: boolean;
  error?: string;
}

interface UpdateModalProps {
  info: UpdateInfo;
  isAdmin: boolean;
  onRefresh: () => void;
  onClose: () => void;
}

export default function UpdateModal({ info, isAdmin, onRefresh, onClose }: UpdateModalProps) {
  const [updating, setUpdating] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
      }
    };
  }, []);

  const handleApply = async () => {
    setUpdating(true);
    setError("");
    setStatusMsg("Downloading and verifying SHA-256 checksum...");
    try {
      const res = await fetch("/api/system/update/apply", { method: "POST" });
      if (!res.ok) {
        setError((await res.text()) || "Update failed");
        setStatusMsg("");
        setUpdating(false);
        return;
      }
      setStatusMsg("Restarting SysDeck... Waiting for new version to respond.");
      const startedAt = Date.now();
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
      }
      pollRef.current = window.setInterval(async () => {
        if (Date.now() - startedAt > 45000) {
          if (pollRef.current !== null) {
            window.clearInterval(pollRef.current);
            pollRef.current = null;
          }
          setError("Restart timed out. Reload the page manually.");
          setUpdating(false);
          return;
        }
        try {
          const r = await fetch("/api/auth/host", { cache: "no-store" });
          if (r.ok) {
            if (pollRef.current !== null) {
              window.clearInterval(pollRef.current);
              pollRef.current = null;
            }
            window.location.reload();
          }
        } catch {
          // Server is restarting
        }
      }, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
      setStatusMsg("");
      setUpdating(false);
    }
  };

  return (
    <Modal
      title={
        <div className="flex items-center gap-2.5">
          <ArrowUpCircle className="h-5 w-5 text-brand" />
          <span>SysDeck Update</span>
        </div>
      }
      onClose={updating ? () => {} : onClose}
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-black/40 p-3.5">
          <div>
            <div className="text-zinc-400">Installed</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-white">
              v{info.current_version}
            </div>
          </div>
          <div>
            <div className="text-zinc-400">Latest GitHub Release</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-brand">
              {info.latest_version ? `v${info.latest_version}` : "Unavailable"}
            </div>
          </div>
        </div>

        {info.release_notes && (
          <div className="max-h-48 overflow-y-auto rounded-xl border border-white/10 bg-black/40 p-3">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Release Notes
            </div>
            <pre className="whitespace-pre-wrap font-sans leading-relaxed text-zinc-300">
              {info.release_notes}
            </pre>
          </div>
        )}

        {statusMsg && (
          <div className="rounded-xl border border-brand/35 bg-brand/15 px-3 py-2 text-brand">
            {statusMsg}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-3 py-2 text-red-200">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            {info.release_url && (
              <a
                href={info.release_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-2 text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                GitHub Release
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              type="button"
              disabled={updating}
              onClick={onRefresh}
              className="rounded-xl border border-white/15 bg-white/[0.05] p-2 text-zinc-300 hover:bg-white/10 disabled:opacity-50"
              title="Re-check GitHub"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={updating}
              onClick={onClose}
              className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-zinc-300 disabled:opacity-50"
            >
              Close
            </button>
            {info.update_available && info.can_self_update && isAdmin && (
              <button
                type="button"
                disabled={updating}
                onClick={handleApply}
                className="liquid-btn-primary rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-60"
              >
                {updating ? "Updating..." : `Update to v${info.latest_version}`}
              </button>
            )}
          </div>
        </div>
        {info.update_available && !isAdmin && (
          <p className="text-[11px] text-zinc-400">
            Upgrade to sudo in the top bar to install updates directly from SysDeck.
          </p>
        )}
      </div>
    </Modal>
  );
}
