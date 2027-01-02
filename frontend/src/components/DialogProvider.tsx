import { createContext, useCallback, useContext, useState } from "react";
import AlertModal, { type AlertVariant } from "./AlertModal";
import ConfirmModal from "./ConfirmModal";
import InputModal from "./InputModal";

export interface AlertOptions {
  title: string;
  message: string;
  variant?: AlertVariant;
  confirmLabel?: string;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  extraContent?: React.ReactNode;
}

export interface PromptOptions {
  title: string;
  label?: string;
  initialValue?: string;
  placeholder?: string;
  helperText?: string;
  confirmLabel?: string;
  validate?: (value: string) => string | null;
}

type ActiveDialog =
  | { kind: "alert"; options: AlertOptions; resolve: () => void }
  | { kind: "confirm"; options: ConfirmOptions; resolve: (ok: boolean) => void }
  | { kind: "prompt"; options: PromptOptions; resolve: (value: string | null) => void };

interface DialogContextValue {
  showAlert: (options: AlertOptions) => Promise<void>;
  showConfirm: (options: ConfirmOptions) => Promise<boolean>;
  showPrompt: (options: PromptOptions) => Promise<string | null>;
}

const DialogContext = createContext<DialogContextValue | null>(null);

export function useDialog(): DialogContextValue {
  const ctx = useContext(DialogContext);
  if (!ctx) {
    throw new Error("useDialog must be used within a DialogProvider");
  }
  return ctx;
}

export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [dialog, setDialog] = useState<ActiveDialog | null>(null);

  const showAlert = useCallback((options: AlertOptions) => {
    return new Promise<void>((resolve) => {
      setDialog({ kind: "alert", options, resolve });
    });
  }, []);

  const showConfirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setDialog({ kind: "confirm", options, resolve });
    });
  }, []);

  const showPrompt = useCallback((options: PromptOptions) => {
    return new Promise<string | null>((resolve) => {
      setDialog({ kind: "prompt", options, resolve });
    });
  }, []);

  const closeAlert = () => {
    if (dialog?.kind === "alert") {
      dialog.resolve();
      setDialog(null);
    }
  };

  const closeConfirm = (accepted: boolean) => {
    if (dialog?.kind === "confirm") {
      dialog.resolve(accepted);
      setDialog(null);
    }
  };

  const closePrompt = (value: string | null) => {
    if (dialog?.kind === "prompt") {
      dialog.resolve(value);
      setDialog(null);
    }
  };

  return (
    <DialogContext.Provider value={{ showAlert, showConfirm, showPrompt }}>
      {children}

      {dialog?.kind === "alert" && (
        <AlertModal
          title={dialog.options.title}
          message={dialog.options.message}
          variant={dialog.options.variant}
          confirmLabel={dialog.options.confirmLabel}
          onClose={closeAlert}
        />
      )}

      {dialog?.kind === "confirm" && (
        <ConfirmModal
          title={dialog.options.title}
          message={dialog.options.message}
          confirmLabel={dialog.options.confirmLabel}
          danger={dialog.options.danger}
          extraContent={dialog.options.extraContent}
          onConfirm={() => closeConfirm(true)}
          onClose={() => closeConfirm(false)}
        />
      )}

      {dialog?.kind === "prompt" && (
        <InputModal
          title={dialog.options.title}
          label={dialog.options.label}
          initialValue={dialog.options.initialValue}
          placeholder={dialog.options.placeholder}
          helperText={dialog.options.helperText}
          confirmLabel={dialog.options.confirmLabel}
          validate={dialog.options.validate}
          onSubmit={(val) => closePrompt(val)}
          onClose={() => closePrompt(null)}
        />
      )}
    </DialogContext.Provider>
  );
}
