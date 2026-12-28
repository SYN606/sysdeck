import { Check, Copy, Terminal } from "lucide-react";

interface CommandBoxProps {
  label: string;
  cmd: string;
  copied: boolean;
  onCopy: () => void;
}

export default function CommandBox({ label, cmd, copied, onCopy }: CommandBoxProps) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/45 p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
        <Terminal className="h-3.5 w-3.5 text-brand" />
        {label}
      </div>
      <div className="flex items-center justify-between gap-2">
        <code className="overflow-x-auto font-mono text-xs text-zinc-100">{cmd}</code>
        <button
          type="button"
          onClick={onCopy}
          className="shrink-0 rounded-lg border border-white/15 bg-white/[0.06] p-1.5 text-zinc-300 hover:bg-white/15 hover:text-white"
          title="Copy command"
          aria-label="Copy command"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </div>
  );
}
