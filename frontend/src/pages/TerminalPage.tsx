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
  const [connected, setConnected] = useState(false);
  const [reconnectSeq, setReconnectSeq] = useState(0);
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
      cursorStyle: "bar",
      cursorWidth: 2,
      fontSize,
      lineHeight: 1.32,
      letterSpacing: 0,
      scrollback: 5000,
      smoothScrollDuration: 100,
      macOptionIsMeta: true,
      allowProposedApi: true,
      fontFamily:
        '"FiraCode Nerd Font Mono", "FiraCode Nerd Font", "Fira Code", monospace',
      theme: {
        background: "#070709",
        foreground: "#f4f4f5",
        cursor: brandCursor,
        selectionBackground: "rgba(255, 255, 255, 0.22)",
        black: "#18181b",
        red: "#f87171",
        green: "#4ade80",
        yellow: "#facc15",
        blue: "#60a5fa",
        magenta: "#c084fc",
        cyan: "#22d3ee",
        white: "#e4e4e7",
        brightBlack: "#52525b",
        brightRed: "#fca5a5",
        brightGreen: "#86efac",
        brightYellow: "#fde047",
        brightBlue: "#93c5fd",
        brightMagenta: "#d8b4fe",
        brightCyan: "#67e8f9",
        brightWhite: "#ffffff",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);

    term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      if (e.type !== "keydown") return true;

      const key = e.key.toLowerCase();
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;

      // Copy selection: Ctrl+Shift+C (or Cmd+C on macOS when text is selected)
      if ((e.ctrlKey && e.shiftKey && key === "c") || (e.metaKey && !e.ctrlKey && !e.shiftKey && key === "c" && term.hasSelection())) {
        const sel = term.getSelection();
        if (sel) {
          void navigator.clipboard?.writeText(sel);
        }
        e.preventDefault();
        return false;
      }

      // Paste: Ctrl+Shift+V (or Cmd+V on macOS)
      if ((e.ctrlKey && e.shiftKey && key === "v") || (e.metaKey && !e.ctrlKey && !e.shiftKey && key === "v")) {
        e.preventDefault();
        void navigator.clipboard?.readText().then((text) => {
          if (text) term.paste(text);
        }).catch(() => {});
        return false;
      }

      // Font zoom: Ctrl+= / Ctrl++ / Ctrl+- / Ctrl+0
      if (isCtrlOrMeta && !e.altKey) {
        if (key === "=" || key === "+") {
          e.preventDefault();
          setFontSize((prev) => Math.min(28, prev + 1));
          return false;
        }
        if (key === "-") {
          e.preventDefault();
          setFontSize((prev) => Math.max(10, prev - 1));
          return false;
        }
        if (key === "0") {
          e.preventDefault();
          setFontSize(14);
          return false;
        }
      }

      // Allow browser DevTools (F12, Ctrl+Shift+I/J) and fullscreen (F11)
      if (e.key === "F11" || e.key === "F12" || (e.ctrlKey && e.shiftKey && (key === "i" || key === "j"))) {
        return false;
      }

      // Prevent browser defaults (Ctrl+K/L/R/W/T/P/S/F/D, Alt+..., etc.) so xterm handles them
      if (e.ctrlKey || e.altKey) {
        e.preventDefault();
      }
      return true;
    });

    term.open(containerRef.current);
    fit.fit();

    termRef.current = term;
    fitRef.current = fit;

    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/api/ws/terminal`);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
    };
    ws.onclose = () => {
      setConnected(false);
    };
    ws.onerror = () => {
      setConnected(false);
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

    const sendResize = () => {
      fit.fit();
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
      }
    };
    window.addEventListener("resize", sendResize);
    const observer = new ResizeObserver(() => sendResize());
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sendResize);
      ws.close();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      wsRef.current = null;
    };
  }, [reconnectSeq]);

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
          if (text && termRef.current) {
            termRef.current.paste(text);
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
      className="liquid-glass flex h-full min-h-0 flex-col overflow-hidden rounded-2xl"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <h1 className="text-sm font-semibold text-white">Web Terminal</h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              connected
                ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-300"
                : "border-red-400/35 bg-red-500/15 text-red-300"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-emerald-400" : "bg-red-400"}`} />
            {connected ? "Connected" : "Disconnected"}
          </span>
          {!connected && (
            <button
              type="button"
              onClick={() => setReconnectSeq((s) => s + 1)}
              className="rounded-lg border border-brand/45 bg-brand/20 px-2.5 py-0.5 text-[11px] font-semibold text-brand hover:bg-brand/30"
            >
              Reconnect
            </button>
          )}
        </div>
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
