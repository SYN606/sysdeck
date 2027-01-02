import { RefreshCw } from "lucide-react";

interface ToolbarRefreshButtonProps {
  onClick: () => void;
  loading?: boolean;
  label?: string;
  title?: string;
}

export default function ToolbarRefreshButton({
  onClick,
  loading = false,
  label = "Refresh",
  title = "Refresh",
}: ToolbarRefreshButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      title={title}
      aria-label={title}
      className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
      {label && <span className="hidden sm:inline">{label}</span>}
    </button>
  );
}
