import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowUpCircle,
  Box,
  CalendarClock,
  Cog,
  Cpu,
  Eye,
  EyeOff,
  Flame,
  FolderOpen,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  Network,
  Puzzle,
  RefreshCw,
  ScrollText,
  Search,
  Server,
  Shield,
  ShieldCheck,
  Terminal,
  User,
  Users,
  X,
} from "lucide-react";
import AlertBanner from "./AlertBanner";
import CommandPalette from "./CommandPalette";
import ContextMenu, { type ContextMenuItem } from "./ContextMenu";
import Modal from "./Modal";
import UpdateModal, { type UpdateInfo } from "./UpdateModal";
import { isEditableTarget } from "../utils/contextMenu";
import type { UserIdentity } from "../types";

interface LayoutProps {
  user: UserIdentity;
  onUserUpdate: (user: UserIdentity) => void;
  onLogout: () => void;
}

const navGroups = [
  {
    title: "Workspace",
    items: [
      { to: "/", label: "Overview", icon: Activity },
      { to: "/processes", label: "Processes", icon: Cpu },
      { to: "/files", label: "Files", icon: FolderOpen },
      { to: "/terminal", label: "Terminal", icon: Terminal },
    ],
  },
  {
    title: "System",
    items: [
      { to: "/services", label: "Services", icon: Cog },
      { to: "/tasks", label: "Scheduled Tasks", icon: CalendarClock },
      { to: "/logs", label: "Logs", icon: ScrollText },
      { to: "/network", label: "Networking", icon: Network },
      { to: "/firewall", label: "Firewall", icon: Flame },
      { to: "/access", label: "SSH & Access", icon: KeyRound },
      { to: "/users", label: "Users & Groups", icon: Users },
    ],
  },
];

interface PluginItem {
  id: string;
  name: string;
  icon: string;
  section: string;
}

export default function Layout({ user, onUserUpdate, onLogout }: LayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [showSudoModal, setShowSudoModal] = useState(false);
  const [sudoPassword, setSudoPassword] = useState("");
  const [showSudoPassword, setShowSudoPassword] = useState(false);
  const [sudoError, setSudoError] = useState("");
  const [elevating, setElevating] = useState(false);
  const [globalMenu, setGlobalMenu] = useState<{ x: number; y: number } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const checkUpdates = (force = false) => {
    fetch(`/api/system/update/check${force ? "?force=1" : ""}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: UpdateInfo | null) => {
        if (d) setUpdateInfo(d);
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetch("/api/plugins")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.plugins)) setPlugins(d.plugins);
      })
      .catch(() => {});
    checkUpdates(false);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.(".xterm")) {
          return;
        }
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const dynamicGroups = plugins.length
    ? [
        ...navGroups,
        {
          title: "Extensions",
          items: plugins.map((p) => ({
            to: `/ext/${p.id}`,
            label: p.name,
            icon: p.icon === "box" ? Box : Puzzle,
          })),
        },
      ]
    : navGroups;

  const combinedNavItems = dynamicGroups.flatMap((g) => g.items);

  const activeNav =
    combinedNavItems.find((item) =>
      item.to === "/" ? location.pathname === "/" : location.pathname.startsWith(item.to)
    ) ?? combinedNavItems[0];

  const handleElevate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSudoError("");
    setElevating(true);
    try {
      const res = await fetch("/api/auth/elevate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: sudoPassword }),
      });
      if (!res.ok) {
        setSudoError(await res.text());
        return;
      }
      const updated: UserIdentity = await res.json();
      onUserUpdate(updated);
      setSudoPassword("");
      setShowSudoModal(false);
    } finally {
      setElevating(false);
    }
  };

  const handleDropAdmin = async () => {
    const res = await fetch("/api/auth/drop-admin", { method: "POST" });
    if (res.ok) {
      onUserUpdate(await res.json());
    }
  };

  const globalMenuItems: ContextMenuItem[] = [
    ...combinedNavItems.map((item) => ({
      label: item.label,
      icon: item.icon,
      onClick: () => navigate(item.to),
    })),
    {
      label: "Reload App",
      icon: RefreshCw,
      onClick: () => window.location.reload(),
      dividerBefore: true,
    },
    {
      label: "Sign Out",
      icon: LogOut,
      onClick: onLogout,
      danger: true,
    },
  ];

  const sidebarBody = (
    <>
      <div className="space-y-6">
        {/* Brand Header */}
        <div className="flex items-center justify-between gap-2 px-2 pt-1">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand/45 bg-brand/20 text-brand shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]">
              <Server className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xl font-bold tracking-tight text-white">SysDeck</div>
              <div className="text-[11px] font-medium tracking-wide text-zinc-400">
                {updateInfo?.current_version ? `v${updateInfo.current_version} · ` : ""}System Console
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="rounded-xl p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="space-y-5">
          {dynamicGroups.map((group) => (
            <div key={group.title} className="space-y-1.5">
              <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {group.title}
              </div>
              <div className="flex flex-col gap-1">
                {group.items.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === "/"}
                    onClick={() => setMobileNavOpen(false)}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3.5 rounded-xl px-3.5 py-2.5 text-[15px] font-medium transition ${
                        isActive
                          ? "liquid-btn-active font-semibold"
                          : "border border-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span className="absolute left-1.5 h-5 w-1 rounded-full bg-brand" />
                        )}
                        <Icon
                          className={`h-[18px] w-[18px] shrink-0 transition ${
                            isActive ? "text-brand" : "text-zinc-400 group-hover:text-zinc-200"
                          }`}
                        />
                        <span className="truncate">{label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* User Footer Card */}
      <div className="mt-4 flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.035] px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
              user.is_admin
                ? "border-brand/40 bg-brand/15 text-brand"
                : "border-white/15 bg-white/10 text-zinc-200"
            }`}
          >
            <User className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold text-white">
              {user.username}
            </div>
            <div className="text-[11px] text-zinc-400">
              {user.is_admin ? "Administrator" : "Standard User"}
            </div>
          </div>
        </div>
        <button
          onClick={onLogout}
          title="Sign Out"
          aria-label="Sign Out"
          className="rounded-xl border border-white/10 bg-white/[0.05] p-2 text-zinc-300 transition hover:bg-white/15 hover:text-white"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </>
  );

  return (
    <div
      className="flex h-screen gap-2 overflow-hidden p-2 sm:gap-4 sm:p-4"
      onContextMenu={(e) => {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        setGlobalMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {/* Desktop Fixed Sidebar */}
      <aside className="liquid-glass hidden h-full w-64 shrink-0 flex-col justify-between overflow-y-auto rounded-2xl p-4 lg:flex">
        {sidebarBody}
      </aside>

      {/* Mobile / Tablet Slide-Over Sidebar */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/65 p-2 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="liquid-glass flex h-full w-72 max-w-[85vw] flex-col justify-between overflow-y-auto rounded-2xl p-4"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarBody}
          </aside>
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 sm:gap-3">
        {/* Top Navbar with Administrative (sudo) Elevation */}
        <header className="liquid-glass flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 sm:px-5 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-xl border border-white/10 bg-white/[0.05] p-1.5 text-zinc-200 hover:bg-white/10 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <activeNav.icon className="h-4 w-4 shrink-0 text-brand" />
            <span className="truncate text-sm font-semibold text-white">
              {activeNav.label}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {updateInfo?.update_available && (
              <button
                type="button"
                onClick={() => setShowUpdateModal(true)}
                className="flex items-center gap-1.5 rounded-xl border border-brand/45 bg-brand/20 px-2.5 py-1.5 text-xs font-semibold text-brand transition hover:bg-brand/30 sm:px-3"
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Update</span> v{updateInfo.latest_version}
              </button>
            )}

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Quick Jump (Ctrl+K)"
              className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-2 text-xs text-zinc-400 transition hover:bg-white/10 hover:text-white md:px-3 md:py-1.5"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Quick Jump</span>
              <kbd className="hidden rounded border border-white/15 bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 md:inline">
                Ctrl+K
              </kbd>
            </button>

            <span className="hidden text-xs text-zinc-400 sm:inline">
              Signed in as <strong className="text-zinc-100">{user.username}</strong>
            </span>

            {user.is_admin ? (
              <button
                onClick={handleDropAdmin}
                title="Lock admin access (drop sudo)"
                className="liquid-btn-primary flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold sm:px-3.5"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span className="sm:hidden">Admin</span>
                <span className="hidden sm:inline">Admin Mode · Lock</span>
              </button>
            ) : (
              <button
                onClick={() => {
                  setSudoError("");
                  setShowSudoModal(true);
                }}
                title="Unlock administrator privileges (sudo)"
                className="flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/15 hover:text-white sm:px-3.5"
              >
                <Shield className="h-4 w-4 shrink-0 text-zinc-400" />
                <span className="sm:hidden">Unlock</span>
                <span className="hidden sm:inline">Standard Mode · Unlock Admin</span>
              </button>
            )}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>

      {globalMenu && (
        <ContextMenu
          x={globalMenu.x}
          y={globalMenu.y}
          items={globalMenuItems}
          onClose={() => setGlobalMenu(null)}
        />
      )}

      <CommandPalette
        open={paletteOpen}
        plugins={plugins}
        onClose={() => setPaletteOpen(false)}
        onLogout={onLogout}
      />

      {showUpdateModal && updateInfo && (
        <UpdateModal
          info={updateInfo}
          isAdmin={user.is_admin}
          onRefresh={() => checkUpdates(true)}
          onClose={() => setShowUpdateModal(false)}
        />
      )}

      {/* Sudo Elevation Modal */}
      {showSudoModal && (
        <Modal
          title={
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-brand/40 bg-brand/15 text-brand">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="text-base font-semibold text-white">
                  Administrative Access
                </div>
                <div className="text-xs font-normal text-zinc-400">
                  Authenticate as <span className="font-medium text-zinc-200">{user.username}</span>
                </div>
              </div>
            </div>
          }
          onClose={() => {
            setShowSudoModal(false);
            setShowSudoPassword(false);
          }}
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleElevate} className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs leading-relaxed text-zinc-400">
              Unlocks creating/deleting users &amp; groups, editing protected files, and changing system permissions.
            </div>

            {sudoError && <AlertBanner message={sudoError} onDismiss={() => setSudoError("")} />}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Password for {user.username}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-3.5 left-3.5 z-10 h-4 w-4 text-zinc-400" />
                <input
                  type={showSudoPassword ? "text" : "password"}
                  value={sudoPassword}
                  onChange={(e) => setSudoPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoFocus
                  required
                  className="w-full rounded-xl border border-white/20 bg-white/[0.06] py-3 pr-10 pl-10 text-sm text-white placeholder-zinc-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] outline-none transition focus:border-brand/80 focus:bg-white/[0.09] focus:ring-2 focus:ring-brand/20"
                />
                <button
                  type="button"
                  onClick={() => setShowSudoPassword((v) => !v)}
                  className="absolute top-3 right-3 z-10 rounded p-0.5 text-zinc-400 hover:text-white"
                  aria-label={showSudoPassword ? "Hide password" : "Show password"}
                >
                  {showSudoPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowSudoModal(false);
                  setShowSudoPassword(false);
                }}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2.5 text-xs font-medium text-zinc-300 transition hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={elevating}
                className="liquid-btn-primary rounded-xl px-5 py-2.5 text-xs font-semibold transition disabled:opacity-60"
              >
                {elevating ? "Verifying..." : "Unlock Admin"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
