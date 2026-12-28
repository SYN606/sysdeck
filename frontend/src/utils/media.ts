export type MediaKind = "video" | "audio";

const NATIVE_VIDEO_EXTS = new Set(["mp4", "webm", "m4v", "ogv"]);
const TRANSCODE_VIDEO_EXTS = new Set(["mkv", "avi", "mov", "flv", "ts", "wmv"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "ogg", "oga", "flac", "aac", "m4a", "opus", "weba"]);

export function getMediaKind(filename: string): MediaKind | null {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (NATIVE_VIDEO_EXTS.has(ext) || TRANSCODE_VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  return null;
}

export function needsTranscodeByDefault(filename: string): boolean {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return TRANSCODE_VIDEO_EXTS.has(ext);
}
