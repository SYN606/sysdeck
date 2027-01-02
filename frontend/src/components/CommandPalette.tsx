import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  CalendarClock,
  Cog,
  Cpu,
  Flame,
  FolderOpen,
  KeyRound,
  LogOut,
  Network,
  Puzzle,
  RefreshCw,
  ScrollText,
  Search,
  Terminal,
  Users,
  type LucideIcon,
} from "lucide-react";

interface PaletteItem {
  id: string;
  label: string;
  hint: string;
  category: string;
  icon: LucideIcon;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  plugins?: { id: string; name: string }[];
  onClose: () => void;
  onLogout: () => void;
}

export default function CommandPalette({ open, plugins = [], onClose, onLogout }: CommandPaletteProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [serviceNames, setServiceNames] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIdx(0);
    if (serviceNames.length === 0) {
      fetch("/api/services")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (Array.isArray(d?.services)) {
            setServiceNames(d.services.slice(0, 120).map((s: { name: string }) => s.name));
          }
        })
        .catch(() => {});
    }
  }, [open, serviceNames.length]);

  const items = useMemo<PaletteItem[]>(() => {
    const go = (to: string) => () => {
      navigate(to);
      onClose();
    };

    const base: PaletteItem[] = [
      { id: "nav-overview", label: "Overview", hint: "System health & telemetry", category: "Pages", icon: Activity, action: go("/") },
      { id: "nav-processes", label: "Processes & Resources", hint: "Live CPU, memory, disk & tasks", category: "Pages", icon: Cpu, action: go("/processes") },
      { id: "nav-files", label: "Files", hint: "File manager, editor & media", category: "Pages", icon: FolderOpen, action: go("/files") },
      { id: "nav-terminal", label: "Terminal", hint: "Interactive PTY shell", category: "Pages", icon: Terminal, action: go("/terminal") },
      { id: "nav-services", label: "Services", hint: "Systemd units & custom services", category: "Pages", icon: Cog, action: go("/services") },
      { id: "nav-tasks", label: "Scheduled Tasks", hint: "Systemd timers & cron jobs", category: "Pages", icon: CalendarClock, action: go("/tasks") },
      { id: "nav-logs", label: "Logs", hint: "Journal & custom log folders", category: "Pages", icon: ScrollText, action: go("/logs") },
      { id: "nav-network", label: "Networking", hint: "Interfaces, Wi-Fi, bond & team", category: "Pages", icon: Network, action: go("/network") },
      { id: "nav-firewall", label: "Firewall", hint: "Zones, ports & forwarding", category: "Pages", icon: Flame, action: go("/firewall") },
      { id: "nav-access", label: "SSH & Access", hint: "Sessions, keys & sshd config", category: "Pages", icon: KeyRound, action: go("/access") },
      { id: "nav-users", label: "Users & Groups", hint: "Linux accounts & sudo", category: "Pages", icon: Users, action: go("/users") },
      {
        id: "act-reload",
        label: "Reload Application",
        hint: "Refresh browser state",
        category: "Actions",
        icon: RefreshCw,
        action: () => window.location.reload(),
      },
      {
        id: "act-logout",
        label: "Sign Out",
        hint: "End current session",
        category: "Actions",
        icon: LogOut,
        action: () => {
          onClose();
          onLogout();
        },
      },
    ];

    const extItems: PaletteItem[] = plugins.map((p) => ({
      id: `ext-${p.id}`,
      label: p.name,
      hint: "Open extension",
      category: "Extensions",
      icon: Puzzle,
      action: go(`/ext/${p.id}`),
    }));

    const svcItems: PaletteItem[] = serviceNames.map((name) => ({
      id: `svc-${name}`,
      label: name,
      hint: "Open in Services",
      category: "Services",
      icon: Cog,
      action: go("/services"),
    }));

    const q = query.trim().toLowerCase();
    const all = q ? [...base, ...extItems, ...svcItems] : [...base, ...extItems];
    if (!q) return all;
    return all
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.hint.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [query, plugins, serviceNames, navigate, onClose, onLogout]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === "Enter" && items[selectedIdx]) {
      e.preventDefault();
      items[selectedIdx].action();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-4 pt-24 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="liquid-glass w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-[#0b0b10]/95 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
          <Search className="h-4 w-4 text-brand" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page, service, or action..."
            className="w-full bg-transparent text-sm text-white placeholder-zinc-500 outline-none"
          />
          <kbd className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500">No matching commands.</div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === selectedIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={item.action}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs transition ${
                    active ? "bg-brand/20 text-white" : "text-zinc-300 hover:bg-white/[0.05]"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon className={`h-4 w-4 ${active ? "text-brand" : "text-zinc-400"}`} />
                    <div>
                      <div className="font-medium">{item.label}</div>
                      <div className="text-[11px] text-zinc-400">{item.hint}</div>
                    </div>
                  </div>
                  <span className="rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-400">
                    {item.category}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/10 bg-white/[0.02] px-4 py-2 text-[11px] text-zinc-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-white/10 bg-white/[0.05] px-1 py-0.5 font-mono text-[10px] text-zinc-400">
                ↑↓
              </kbd>{" "}
              Navigate
            </span>
            <span>
              <kbd className="rounded border border-white/10 bg-white/[0.05] px-1 py-0.5 font-mono text-[10px] text-zinc-400">
                ↵
              </kbd>{" "}
              Open
            </span>
          </div>
          <span>
            <kbd className="rounded border border-white/10 bg-white/[0.05] px-1 py-0.5 font-mono text-[10px] text-zinc-400">
              Esc
            </kbd>{" "}
            Close
          </span>
        </div>
      </div>
    </div>
  );
}
