import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import Modal from "./Modal";

export type AlertVariant = "error" | "warning" | "info" | "success";

interface AlertModalProps {
  title: string;
  message: string;
  variant?: AlertVariant;
  confirmLabel?: string;
  onClose: () => void;
}

const VARIANT_CONFIG: Record<
  AlertVariant,
  { icon: typeof AlertCircle; badgeClass: string }
> = {
  error: {
    icon: AlertCircle,
    badgeClass: "border-red-400/35 bg-red-500/15 text-red-300",
  },
  warning: {
    icon: AlertTriangle,
    badgeClass: "border-amber-400/35 bg-amber-500/15 text-amber-300",
  },
  info: {
    icon: Info,
    badgeClass: "border-sky-400/35 bg-sky-500/15 text-sky-300",
  },
  success: {
    icon: CheckCircle2,
    badgeClass: "border-emerald-400/35 bg-emerald-500/15 text-emerald-300",
  },
};

export default function AlertModal({
  title,
  message,
  variant = "info",
  confirmLabel = "OK",
  onClose,
}: AlertModalProps) {
  const { icon: Icon, badgeClass } = VARIANT_CONFIG[variant];

  return (
    <Modal
      title={
        <div className="flex items-center gap-3">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl border ${badgeClass}`}
          >
            <Icon className="h-5 w-5" />
          </div>
          <span className="text-base font-semibold text-white">{title}</span>
        </div>
      }
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4 text-sm">
        <p className="leading-relaxed text-zinc-300 break-words">{message}</p>
        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="liquid-btn-primary rounded-xl px-5 py-2 text-xs font-semibold"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
