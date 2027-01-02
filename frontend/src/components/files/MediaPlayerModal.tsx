import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  Film,
  Maximize2,
  Music,
  PictureInPicture2,
  Repeat,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import Modal from "../Modal";
import { formatBytes } from "../../utils/format";
import { needsTranscodeByDefault, type MediaKind } from "../../utils/media";
import type { FileEntry } from "../../types";

type QualityMode = "direct" | "720p" | "480p" | "audio";

interface MediaCapabilities {
  ffmpeg: boolean;
  hw_accel: "vaapi" | "nvenc" | "qsv" | "software" | "none";
}

interface MediaPlayerModalProps {
  entry: FileEntry;
  kind: MediaKind;
  preferredQuality?: "auto" | "direct" | "720p" | "480p";
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onDownload: (entry: FileEntry) => void;
  onClose: () => void;
}

const SPEEDS = [0.5, 1, 1.25, 1.5, 2];

export default function MediaPlayerModal({
  entry,
  kind,
  preferredQuality = "auto",
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onDownload,
  onClose,
}: MediaPlayerModalProps) {
  const resolveInitialMode = (): QualityMode => {
    if (kind === "audio") return "direct";
    if (preferredQuality !== "auto") return preferredQuality;
    return needsTranscodeByDefault(entry.name) ? "720p" : "direct";
  };

  const [caps, setCaps] = useState<MediaCapabilities | null>(null);
  const [mode, setMode] = useState<QualityMode>(resolveInitialMode);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  const [startingHLS, setStartingHLS] = useState(false);
  const [playbackError, setPlaybackError] = useState("");
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/files/media/capabilities", { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: MediaCapabilities | null) => {
        if (d) {
          setCaps(d);
          if (!d.ffmpeg) {
            setMode((prev) => (prev !== "direct" ? "direct" : prev));
          }
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    setPlaybackError("");
    setSpeed(1);
    setMode(resolveInitialMode());
  }, [entry.path, entry.name, kind, preferredQuality]);

  // Attach Direct Play or HLS.js stream
  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;

    let cancelled = false;
    let hls: Hls | null = null;

    const stopActiveSession = () => {
      if (sessionIdRef.current) {
        const id = sessionIdRef.current;
        sessionIdRef.current = null;
        fetch(`/api/files/media/hls/${id}`, { method: "DELETE" }).catch(() => {});
      }
    };

    setPlaybackError("");

    if (mode === "direct" || !caps?.ffmpeg) {
      stopActiveSession();
      el.src = `/api/files/stream?path=${encodeURIComponent(entry.path)}`;
      el.playbackRate = speed;
      el.play().catch(() => {});
      return () => {
        el.pause();
        el.removeAttribute("src");
        el.load();
      };
    }

    // HLS Transcode via ffmpeg + hls.js
    const startHLS = async () => {
      stopActiveSession();
      setStartingHLS(true);
      try {
        const res = await fetch("/api/files/media/hls", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: entry.path, quality: mode }),
        });
        if (!res.ok) {
          if (!cancelled) setPlaybackError(await res.text());
          return;
        }
        const data = await res.json();
        if (cancelled) {
          fetch(`/api/files/media/hls/${data.id}`, { method: "DELETE" }).catch(() => {});
          return;
        }
        sessionIdRef.current = data.id;

        if (Hls.isSupported()) {
          hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            maxBufferLength: 12,
            maxMaxBufferLength: 24,
            maxBufferSize: 20 * 1000 * 1000,
            backBufferLength: 10,
          });
          hls.loadSource(data.playlist);
          hls.attachMedia(el);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            el.playbackRate = speed;
            el.play().catch(() => {});
          });
          hls.on(Hls.Events.ERROR, (_evt, errData) => {
            if (errData.fatal && !cancelled) {
              setPlaybackError("HLS playback failed. Try Direct Play or Download.");
            }
          });
        } else if (el.canPlayType("application/vnd.apple.mpegurl")) {
          el.src = data.playlist;
          el.playbackRate = speed;
          el.play().catch(() => {});
        } else {
          setPlaybackError("HLS is not supported in this browser.");
        }
      } catch (err) {
        if (!cancelled) {
          setPlaybackError(err instanceof Error ? err.message : "Failed to start media stream");
        }
      } finally {
        if (!cancelled) setStartingHLS(false);
      }
    };

    startHLS();

    return () => {
      cancelled = true;
      if (hls) hls.destroy();
      el.pause();
      el.removeAttribute("src");
      el.load();
      stopActiveSession();
    };
  }, [entry.path, mode, caps?.ffmpeg]);

  // Keep playback rate and loop synced without restarting stream
  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.playbackRate = speed;
      mediaRef.current.loop = loop;
    }
  }, [speed, loop]);

  // Audio Web Audio API frequency spectrum visualizer
  useEffect(() => {
    if (kind !== "audio" || mode !== "direct") return;
    const el = mediaRef.current;
    const canvas = canvasRef.current;
    if (!el || !canvas) return;

    let ctx: AudioContext | null = null;
    let raf = 0;
    const stopLoop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    try {
      ctx = new AudioContext();
      const src = ctx.createMediaElementSource(el);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      analyser.connect(ctx.destination);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const g = canvas.getContext("2d");

      const draw = () => {
        if (el.paused || el.ended) {
          raf = 0;
          return;
        }
        raf = requestAnimationFrame(draw);
        if (!g) return;
        analyser.getByteFrequencyData(data);
        g.clearRect(0, 0, canvas.width, canvas.height);
        const barW = canvas.width / data.length;
        for (let i = 0; i < data.length; i++) {
          const h = (data[i] / 255) * canvas.height;
          g.fillStyle = "rgba(255,255,255,0.65)";
          g.fillRect(i * barW + 1, canvas.height - h, Math.max(2, barW - 3), h);
        }
      };

      const onPlay = () => {
        if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
        if (!raf) draw();
      };
      el.addEventListener("play", onPlay);
      el.addEventListener("pause", stopLoop);
      el.addEventListener("ended", stopLoop);
      if (!el.paused) draw();

      return () => {
        el.removeEventListener("play", onPlay);
        el.removeEventListener("pause", stopLoop);
        el.removeEventListener("ended", stopLoop);
        stopLoop();
        if (ctx) ctx.close().catch(() => {});
      };
    } catch {
      // Fallback gracefully if AudioContext is blocked or unsupported
    }

    return () => {
      stopLoop();
      if (ctx) ctx.close().catch(() => {});
    };
  }, [kind, mode, entry.path]);

  // Keyboard shortcuts (Space, Left/Right seek, M mute, F fullscreen)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = mediaRef.current;
      if (!el || (e.target as HTMLElement)?.tagName === "BUTTON") return;
      if (e.code === "Space") {
        e.preventDefault();
        if (el.paused) el.play().catch(() => {});
        else el.pause();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        el.currentTime = Math.min(el.duration || el.currentTime + 5, el.currentTime + 5);
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        el.currentTime = Math.max(0, el.currentTime - 5);
      } else if (e.key.toLowerCase() === "m") {
        el.muted = !el.muted;
      } else if (e.key.toLowerCase() === "j") {
        e.preventDefault();
        el.currentTime = Math.max(0, el.currentTime - 10);
      } else if (e.key.toLowerCase() === "l") {
        e.preventDefault();
        el.currentTime = Math.min(el.duration || el.currentTime + 10, el.currentTime + 10);
      } else if (e.key.toLowerCase() === "f" && kind === "video") {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else el.requestFullscreen?.().catch(() => {});
      } else if (e.key.toLowerCase() === "p" && kind === "video") {
        const videoEl = el as HTMLVideoElement;
        if (document.pictureInPictureElement) {
          document.exitPictureInPicture?.().catch(() => {});
        } else {
          videoEl.requestPictureInPicture?.().catch(() => {});
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [kind]);

  const hwBadge =
    mode === "direct" || !caps?.ffmpeg
      ? "Direct · Zero Server CPU"
      : caps.hw_accel === "vaapi"
      ? "HLS · VAAPI GPU"
      : caps.hw_accel === "nvenc"
      ? "HLS · NVENC GPU"
      : caps.hw_accel === "qsv"
      ? "HLS · QSV GPU"
      : "HLS · CPU (2 threads)";

  return (
    <Modal
      title={
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-brand/40 bg-brand/15 text-brand">
            {kind === "video" ? <Film className="h-4 w-4" /> : <Music className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{entry.name}</div>
            <div className="flex items-center gap-2 text-[11px] font-normal text-zinc-400">
              <span>
                {kind === "video" ? "Video" : "Audio"} · {formatBytes(entry.size)}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 text-brand">
                <Cpu className="h-3 w-3" />
                {hwBadge}
              </span>
            </div>
          </div>
        </div>
      }
      onClose={onClose}
      maxWidthClass={kind === "video" ? "max-w-4xl" : "max-w-lg"}
    >
      <div className="space-y-3.5">
        {playbackError ? (
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-center text-sm text-amber-200">
            <p className="mb-3">{playbackError}</p>
            {!caps?.ffmpeg && (
              <p className="mb-3 text-xs text-zinc-300">
                Tip: Install <code className="rounded bg-black/40 px-1.5 py-0.5">ffmpeg</code> on the server for adaptive HLS transcoding of MKV/AVI/MOV files.
              </p>
            )}
            <button
              type="button"
              onClick={() => onDownload(entry)}
              className="liquid-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              Download File
            </button>
          </div>
        ) : (
          <div className="relative">
            {startingHLS && (
              <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-black/75 text-xs text-zinc-200 backdrop-blur-sm">
                Preparing adaptive stream...
              </div>
            )}
            {kind === "video" ? (
              <video
                ref={(el) => {
                  mediaRef.current = el;
                }}
                controls
                playsInline
                onError={() => {
                  if (mode === "direct" && caps?.ffmpeg) {
                    setMode("720p");
                  } else {
                    setPlaybackError(`This browser cannot play ${entry.name} directly.`);
                  }
                }}
                className="max-h-[65vh] w-full rounded-xl border border-white/10 bg-black"
              />
            ) : (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-white/10 bg-black/40 p-5">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-brand/35 bg-brand/15 text-brand">
                  <Music className="h-7 w-7" />
                </div>
                <canvas
                  ref={canvasRef}
                  width={360}
                  height={48}
                  className="h-12 w-full max-w-sm rounded-lg bg-white/[0.03]"
                />
                <audio
                  ref={(el) => {
                    mediaRef.current = el;
                  }}
                  controls
                  onError={() => setPlaybackError(`This browser cannot play ${entry.name} directly.`)}
                  className="w-full"
                />
              </div>
            )}
          </div>
        )}

        {/* Controls Bar: Prev/Next + Quality/Load Mode + Speed + Download */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onPrev}
              disabled={!hasPrev}
              className="flex items-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              onClick={onNext}
              disabled={!hasNext}
              className="flex items-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-35"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const el = mediaRef.current;
                  if (el) el.currentTime = Math.max(0, el.currentTime - 10);
                }}
                title="Rewind 10s (J)"
                className="rounded-xl border border-white/15 bg-white/[0.05] p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const el = mediaRef.current;
                  if (el) el.currentTime = Math.min(el.duration || el.currentTime + 10, el.currentTime + 10);
                }}
                title="Forward 10s (L)"
                className="rounded-xl border border-white/15 bg-white/[0.05] p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLoop((v) => !v)}
                title="Toggle Loop"
                className={`rounded-xl border p-1.5 transition ${
                  loop
                    ? "border-brand/50 bg-brand/20 text-brand"
                    : "border-white/15 bg-white/[0.05] text-zinc-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Repeat className="h-3.5 w-3.5" />
              </button>
              {kind === "video" && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const videoEl = mediaRef.current as HTMLVideoElement | null;
                      if (!videoEl) return;
                      if (document.pictureInPictureElement) {
                        document.exitPictureInPicture?.().catch(() => {});
                      } else {
                        videoEl.requestPictureInPicture?.().catch(() => {});
                      }
                    }}
                    title="Picture-in-Picture (P)"
                    className="rounded-xl border border-white/15 bg-white/[0.05] p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
                  >
                    <PictureInPicture2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const el = mediaRef.current;
                      if (!el) return;
                      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
                      else el.requestFullscreen?.().catch(() => {});
                    }}
                    title="Fullscreen (F)"
                    className="rounded-xl border border-white/15 bg-white/[0.05] p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>

            {caps?.ffmpeg && (
              <div className="flex overflow-hidden rounded-xl border border-white/15 text-[11px]">
                {(kind === "video"
                  ? ([
                      { id: "direct", label: "Direct" },
                      { id: "720p", label: "720p" },
                      { id: "480p", label: "480p" },
                    ] as const)
                  : ([
                      { id: "direct", label: "Direct" },
                      { id: "audio", label: "HLS AAC" },
                    ] as const)
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    className={`px-2.5 py-1.5 font-medium transition ${
                      mode === opt.id
                        ? "liquid-btn-primary"
                        : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              title="Playback speed"
              className="rounded-xl border border-white/15 bg-[#0d0d11] px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-brand/70"
            >
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}x
                </option>
              ))}
            </select>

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

        <div className="hidden flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px] text-zinc-500 sm:flex">
          <span>Shortcuts: <kbd className="font-mono text-zinc-400">Space</kbd> Play/Pause · <kbd className="font-mono text-zinc-400">J</kbd>/<kbd className="font-mono text-zinc-400">L</kbd> ±10s · <kbd className="font-mono text-zinc-400">←</kbd>/<kbd className="font-mono text-zinc-400">→</kbd> ±5s</span>
          <span><kbd className="font-mono text-zinc-400">M</kbd> Mute · <kbd className="font-mono text-zinc-400">F</kbd> Fullscreen · <kbd className="font-mono text-zinc-400">P</kbd> PiP</span>
        </div>
      </div>
    </Modal>
  );
}
