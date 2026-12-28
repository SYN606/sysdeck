export type MediaKind = "video" | "audio";

const VIDEO_EXTS = new Set(["mp4", "webm", "mkv", "mov", "m4v", "ogv", "avi"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "ogg", "oga", "flac", "aac", "m4a", "opus", "weba"]);

export function getMediaKind(filename: string): MediaKind | null {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  return null;
}
