import { File, FileCode2, FileText, Film, Folder, Music } from "lucide-react";
import { getMediaKind } from "../utils/media";
import type { FileEntry } from "../types";

const CODE_EXTS = new Set([
  "go", "ts", "tsx", "js", "jsx", "json", "toml", "yaml", "yml",
  "sh", "bash", "fish", "py", "rs", "c", "h", "css", "html", "md", "conf",
]);

interface FileIconProps {
  entry: Pick<FileEntry, "name" | "is_dir">;
  className?: string;
}

export default function FileIcon({ entry, className = "h-[18px] w-[18px]" }: FileIconProps) {
  if (entry.is_dir) return <Folder className={`${className} shrink-0 text-brand`} />;
  const media = getMediaKind(entry.name);
  if (media === "video") return <Film className={`${className} shrink-0 text-brand`} />;
  if (media === "audio") return <Music className={`${className} shrink-0 text-brand`} />;
  const ext = entry.name.split(".").pop()?.toLowerCase() ?? "";
  if (CODE_EXTS.has(ext)) return <FileCode2 className={`${className} shrink-0 text-zinc-200`} />;
  if (ext === "txt" || ext === "log") return <FileText className={`${className} shrink-0 text-zinc-300`} />;
  return <File className={`${className} shrink-0 text-zinc-400`} />;
}
