import { AlertCircle, AlertTriangle, Info, X } from "lucide-react";

interface AlertBannerProps {
  message: string;
  variant?: "error" | "warning" | "info";
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_STYLES = {
  error: "border-red-400/30 bg-red-500/15 text-red-200",
  warning: "border-amber-400/30 bg-amber-500/15 text-amber-200",
  info: "border-sky-400/30 bg-sky-500/15 text-sky-200",
} as const;

export default function AlertBanner({
  message,
  variant = "error",
  onDismiss,
  className = "",
}: AlertBannerProps) {
  if (!message) return null;

  const Icon =
    variant === "warning" ? AlertTriangle : variant === "info" ? Info : AlertCircle;

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={`flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm ${VARIANT_STYLES[variant]} ${className}`}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="min-w-0 break-words leading-relaxed">{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 rounded-md p-0.5 opacity-75 transition hover:bg-white/10 hover:opacity-100"
          aria-label="Dismiss message"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
