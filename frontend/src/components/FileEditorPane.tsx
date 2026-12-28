import { useEffect, useMemo, useRef, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { vscodeDark } from "@uiw/codemirror-theme-vscode";
import { EditorView } from "@codemirror/view";
import { FileCode2, Maximize2, Minimize2, Minus, Plus, Save, X } from "lucide-react";
import { getCookie, setCookie } from "../utils/cookies";
import { detectEditorLanguage } from "../utils/editorLanguage";

interface FileEditorPaneProps {
  path: string;
  content: string;
  isDirty: boolean;
  saving: boolean;
  saveNotice: string;
  fontSize: number;
  wordWrap: boolean;
  onFontSizeChange: (size: number) => void;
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
  fontSize,
  wordWrap,
  onFontSizeChange,
  onChange,
  onSave,
  onClose,
}: FileEditorPaneProps) {
  const [width, setWidth] = useState<number>(() => {
    const saved = Number(getCookie("sysdeck_fm_editor_w"));
    return Number.isFinite(saved) && saved >= 340 ? saved : 560;
  });
  const [fullscreen, setFullscreen] = useState(false);
  const draggingRef = useRef(false);

  useEffect(() => {
    setCookie("sysdeck_fm_editor_w", String(width), 7);
  }, [width]);

  // X-axis drag resize
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const next = window.innerWidth - e.clientX - 24;
      const maxW = Math.max(420, window.innerWidth - 320);
      setWidth(Math.max(340, Math.min(maxW, next)));
    };
    const onMouseUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  // Escape exits fullscreen
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  const langInfo = useMemo(() => detectEditorLanguage(path), [path]);

  const editorFontFamily =
    '"FiraCode Nerd Font Mono", "FiraCode Nerd Font", "Fira Code", monospace';

  const editorTheme = useMemo(
    () =>
      EditorView.theme({
        "&": {
          height: "100%",
          fontSize: `${fontSize}px`,
          backgroundColor: "#07070a",
          fontFamily: editorFontFamily,
        },
        ".cm-scroller": {
          fontFamily: editorFontFamily,
          fontVariantLigatures: "contextual",
          lineHeight: "1.6",
        },
        ".cm-content, .cm-line": {
          fontFamily: editorFontFamily,
          fontVariantLigatures: "contextual",
        },
        ".cm-gutters": {
          fontFamily: editorFontFamily,
          backgroundColor: "#0b0b10",
          borderRight: "1px solid rgba(255,255,255,0.08)",
          color: "#6b7280",
        },
        ".cm-activeLineGutter": {
          backgroundColor: "rgba(255,255,255,0.06)",
          color: "#e4e4e7",
        },
        ".cm-activeLine": {
          backgroundColor: "rgba(255,255,255,0.035)",
        },
      }),
    [fontSize]
  );

  const lineCount = useMemo(() => content.split("\n").length, [content]);

  return (
    <div
      style={fullscreen ? undefined : { width }}
      className={
        fullscreen
          ? "fixed inset-4 z-40 flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#07070a]/95 shadow-2xl backdrop-blur-xl"
          : "relative flex min-h-0 shrink-0 flex-col bg-[#07070a]"
      }
    >
      {/* X-axis Drag Resize Handle */}
      {!fullscreen && (
        <div
          onMouseDown={() => {
            draggingRef.current = true;
          }}
          title="Drag horizontally to resize editor"
          className="absolute top-0 bottom-0 left-0 z-20 flex w-1.5 cursor-col-resize items-center justify-center bg-transparent transition hover:bg-brand/45"
        >
          <div className="h-10 w-0.5 rounded-full bg-white/20" />
        </div>
      )}

      {/* Editor Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2 pl-1">
          <FileCode2 className="h-4 w-4 shrink-0 text-brand" />
          <span className="truncate font-mono text-xs font-medium text-white" title={path}>
            {path}
          </span>
          {isDirty && (
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-amber-400"
              title="Unsaved changes"
            />
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {saveNotice && <span className="mr-1 text-xs text-zinc-300">{saveNotice}</span>}

          <div className="flex items-center overflow-hidden rounded-lg border border-white/10 bg-white/[0.04]">
            <button
              type="button"
              onClick={() => onFontSizeChange(Math.max(11, fontSize - 1))}
              title="Decrease font size"
              className="p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="px-1.5 font-mono text-[11px] text-zinc-300">{fontSize}px</span>
            <button
              type="button"
              onClick={() => onFontSizeChange(Math.min(22, fontSize + 1))}
              title="Increase font size"
              className="p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen editor"}
            className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 transition hover:bg-white/10 hover:text-white"
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="liquid-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save"}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            title="Close editor"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* CodeMirror 6 Editor */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <CodeMirror
          value={content}
          height="100%"
          theme={vscodeDark}
          extensions={[
            ...langInfo.extensions,
            editorTheme,
            ...(wordWrap ? [EditorView.lineWrapping] : []),
          ]}
          onChange={(val) => onChange(val)}
          basicSetup={{
            lineNumbers: true,
            highlightActiveLineGutter: true,
            highlightSpecialChars: true,
            foldGutter: true,
            bracketMatching: true,
            closeBrackets: true,
            autocompletion: true,
            highlightActiveLine: true,
            searchKeymap: true,
          }}
          className="h-full"
        />
      </div>

      {/* Editor Status Strip */}
      <div className="flex items-center justify-between border-t border-white/10 bg-white/[0.02] px-3.5 py-1 text-[11px] text-zinc-400">
        <span>{langInfo.label}</span>
        <span>
          {lineCount} lines · {content.length} chars · Ctrl+S to save
        </span>
      </div>
    </div>
  );
}
