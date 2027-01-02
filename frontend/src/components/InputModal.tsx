import { useEffect, useRef, useState } from "react";
import Modal from "./Modal";

interface InputModalProps {
  title: string;
  label?: string;
  initialValue?: string;
  placeholder?: string;
  helperText?: string;
  confirmLabel?: string;
  validate?: (value: string) => string | null;
  onSubmit: (value: string) => void | Promise<void>;
  onClose: () => void;
}

export default function InputModal({
  title,
  label,
  initialValue = "",
  placeholder,
  helperText,
  confirmLabel = "Save",
  validate,
  onSubmit,
  onClose,
}: InputModalProps) {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const dotIdx = initialValue.lastIndexOf(".");
    if (dotIdx > 0) {
      el.setSelectionRange(0, dotIdx);
    } else {
      el.select();
    }
  }, [initialValue]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setError("Please enter a value.");
      return;
    }
    if (validate) {
      const validationError = validate(trimmed);
      if (validationError) {
        setError(validationError);
        return;
      }
    }
    setError("");
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operation failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title={title} onClose={onClose} maxWidthClass="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4 text-sm">
        <div>
          {label && (
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              {label}
            </label>
          )}
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError("");
            }}
            placeholder={placeholder}
            className="w-full rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-brand/70"
          />
          {helperText && !error && (
            <p className="mt-1.5 text-xs text-zinc-400">{helperText}</p>
          )}
          {error && <p className="mt-1.5 text-xs text-red-300">{error}</p>}
        </div>

        <div className="flex justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/10 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
          >
            {submitting ? "Working..." : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
