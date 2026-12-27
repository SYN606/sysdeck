import { FileCode2, Save, X } from "lucide-react";

interface FileEditorPaneProps {
  path: string;
  content: string;
  isDirty: boolean;
  saving: boolean;
  saveNotice: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onClose: () => void;
}

export default function FileEditorPane({
  path,
  content,
  isDirty,
  saving,
  saveNotice,
  onChange,
  onSave,
  onClose,
}: FileEditorPaneProps) {
  return (
    <div className="flex min-h-0 w-1/2 flex-col bg-black/35">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <FileCode2 className="h-4 w-4 shrink-0 text-zinc-200" />
          <span className="truncate text-sm font-medium text-white">{path}</span>
          {isDirty && (
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-amber-400"
              title="Unsaved changes"
            />
          )}
        </div>
        <div className="flex items-center gap-2">
          {saveNotice && (
            <span className="text-xs text-zinc-300">{saveNotice}</span>
          )}
          <button
            onClick={onSave}
            disabled={saving}
            className="liquid-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save"}
          </button>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            title="Close editor"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <textarea
        value={content}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        style={{
          fontFamily:
            '"FiraCode Nerd Font Mono", "FiraCode Nerd Font", "Fira Code", monospace',
        }}
        className="flex-1 resize-none bg-[#070709] p-4 text-sm leading-relaxed text-zinc-100 outline-none"
      />
    </div>
  );
}
