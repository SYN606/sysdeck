import { AlertTriangle } from "lucide-react";
import Modal from "./Modal";

interface ConfirmModalProps {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  extraContent?: React.ReactNode;
  onConfirm: () => void;
  onClose: () => void;
}

export default function ConfirmModal({
  title,
  message,
  confirmLabel = "Confirm",
  danger = true,
  loading = false,
  extraContent,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  return (
    <Modal
      title={
        <div className="flex items-center gap-3">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
              danger
                ? "border-red-400/35 bg-red-500/15 text-red-300"
                : "border-orange-400/35 bg-orange-500/15 text-orange-300"
            }`}
          >
            <AlertTriangle className="h-5 w-5" />
          </div>
          <span className="text-base font-semibold text-white">{title}</span>
        </div>
      }
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4 text-sm">
        <p className="leading-relaxed text-zinc-300">{message}</p>
        {extraContent}
        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/10 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`rounded-xl px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-60 ${
              danger
                ? "border border-red-400/40 bg-gradient-to-r from-red-600 to-rose-600 shadow-[0_6px_20px_rgba(225,29,72,0.35)] hover:brightness-110"
                : "liquid-btn-primary"
            }`}
          >
            {loading ? "Processing..." : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
