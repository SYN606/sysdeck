import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface ContextMenuItem {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  danger?: boolean;
  dividerBefore?: boolean;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

export default function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [activeIdx, setActiveIdx] = useState<number>(-1);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width - 8;
    const maxY = window.innerHeight - rect.height - 8;
    setPos({
      left: Math.max(8, Math.min(x, maxX)),
      top: Math.max(8, Math.min(y, maxY)),
    });
  }, [x, y]);

  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown" && items.length > 0) {
        e.preventDefault();
        setActiveIdx((prev) => (prev + 1) % items.length);
      } else if (e.key === "ArrowUp" && items.length > 0) {
        e.preventDefault();
        setActiveIdx((prev) => (prev <= 0 ? items.length - 1 : prev - 1));
      } else if (e.key === "Enter" && activeIdx >= 0 && items[activeIdx]) {
        e.preventDefault();
        items[activeIdx].onClick();
        onClose();
      }
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, items, activeIdx]);

  return (
    <div
      ref={menuRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: pos.left, top: pos.top }}
      className="liquid-overlay fixed z-50 min-w-52 rounded-xl p-1.5 text-sm"
    >
      {items.map((item, idx) => {
        const Icon = item.icon;
        const active = idx === activeIdx;
        return (
          <div key={idx}>
            {item.dividerBefore && <div className="my-1 border-t border-white/10" />}
            <button
              type="button"
              role="menuitem"
              onMouseEnter={() => setActiveIdx(idx)}
              onClick={() => {
                item.onClick();
                onClose();
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition ${
                item.danger
                  ? active
                    ? "bg-red-500/25 text-red-200"
                    : "text-red-300 hover:bg-red-500/20"
                  : active
                    ? "bg-white/15 text-white"
                    : "text-zinc-100 hover:bg-white/10"
              }`}
            >
              {Icon && <Icon className="h-4 w-4 shrink-0" />}
              <span>{item.label}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
