import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { ClipboardPaste, Copy, Eraser, Minus, Plus, RotateCcw } from "lucide-react";
import "@xterm/xterm/css/xterm.css";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";

export default function TerminalPage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const [fontSize, setFontSize] = useState<number>(() => {
    const saved = localStorage.getItem("sysdeck_term_font_size");
    const parsed = saved ? parseInt(saved, 10) : 14;
    return Number.isFinite(parsed) && parsed >= 10 && parsed <= 28 ? parsed : 14;
  });
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    localStorage.setItem("sysdeck_term_font_size", String(fontSize));
    if (termRef.current && fitRef.current) {
      termRef.current.options.fontSize = fontSize;
      fitRef.current.fit();
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: "resize",
            cols: termRef.current.cols,
            rows: termRef.current.rows,
          })
        );
      }
    }
  }, [fontSize]);

  useEffect(() => {
    if (!containerRef.current) return;
    const brandCursor =
      getComputedStyle(document.documentElement).getPropertyValue("--brand-1").trim() ||
      "#f97316";
    const term = new Terminal({
      cursorBlink: true,
      fontSize,
      fontFamily:
        '"FiraCode Nerd Font Mono", "FiraCode Nerd Font", "Fira Code", monospace',
      theme: {
        background: "#07070a",
        foreground: "#f4f4f5",
        cursor: brandCursor,
        selectionBackground: "rgba(255, 255, 255, 0.22)",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(containerRef.current);
    fit.fit();

    termRef.current = term;
    fitRef.current = fit;

    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/api/ws/terminal`);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        term.write(ev.data);
      } else {
        term.write(new Uint8Array(ev.data));
      }
    };
    term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(data);
    });

    const onResize = () => {
      fit.fit();
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
      }
    };
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      ws.close();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      wsRef.current = null;
    };
  }, []);

  const adjustFont = (delta: number) =>
    setFontSize((prev) => Math.min(28, Math.max(10, prev + delta)));

  const menuItems: ContextMenuItem[] = [
    {
      label: "Copy Selection",
      icon: Copy,
      onClick: () => {
        const sel = termRef.current?.getSelection();
        if (sel) navigator.clipboard?.writeText(sel);
      },
    },
    {
      label: "Paste",
      icon: ClipboardPaste,
      onClick: async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(text);
          }
        } catch {
          // Clipboard read permission denied
        }
      },
    },
    {
      label: "Clear Terminal",
      icon: Eraser,
      onClick: () => termRef.current?.clear(),
      dividerBefore: true,
    },
    { label: "Increase Font Size", icon: Plus, onClick: () => adjustFont(1), dividerBefore: true },
    { label: "Decrease Font Size", icon: Minus, onClick: () => adjustFont(-1) },
    { label: "Reset Font Size", icon: RotateCcw, onClick: () => setFontSize(14) },
  ];

  return (
    <div
      className="liquid-glass flex h-[calc(100vh-6.25rem)] flex-col overflow-hidden rounded-2xl"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
        <h1 className="text-sm font-semibold text-white">Web Terminal</h1>
        <div className="flex items-center gap-1.5 text-xs">
          <span className="mr-1 text-zinc-400">Font Size</span>
          <button
            type="button"
            onClick={() => adjustFont(-1)}
            className="rounded-md border border-white/10 bg-white/[0.05] p-1.5 text-zinc-200 hover:bg-white/15"
            aria-label="Decrease terminal font size"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="w-10 text-center font-mono text-white">{fontSize}px</span>
          <button
            type="button"
            onClick={() => adjustFont(1)}
            className="rounded-md border border-white/10 bg-white/[0.05] p-1.5 text-zinc-200 hover:bg-white/15"
            aria-label="Increase terminal font size"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFontSize(14)}
            className="ml-1 rounded-md border border-white/10 bg-white/[0.05] p-1.5 text-zinc-300 hover:bg-white/15 hover:text-white"
            title="Reset font size"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div ref={containerRef} className="min-h-0 flex-1 bg-[#070709] p-3" />

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
