import { useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Activity,
  Eye,
  EyeOff,
  Flame,
  FolderOpen,
  Lock,
  LogOut,
  Network,
  Server,
  Shield,
  ShieldCheck,
  Terminal,
  User,
  Users,
} from "lucide-react";
import Modal from "./Modal";
import type { UserIdentity } from "../types";

interface LayoutProps {
  user: UserIdentity;
  onUserUpdate: (user: UserIdentity) => void;
  onLogout: () => void;
}

const navItems = [
  { to: "/", label: "Overview", icon: Activity },
  { to: "/files", label: "Files", icon: FolderOpen },
  { to: "/terminal", label: "Terminal", icon: Terminal },
  { to: "/network", label: "Networking", icon: Network },
  { to: "/firewall", label: "Firewall", icon: Flame },
  { to: "/users", label: "Users & Groups", icon: Users },
];

export default function Layout({ user, onUserUpdate, onLogout }: LayoutProps) {
  const location = useLocation();
  const [showSudoModal, setShowSudoModal] = useState(false);
  const [sudoPassword, setSudoPassword] = useState("");
  const [showSudoPassword, setShowSudoPassword] = useState(false);
  const [sudoError, setSudoError] = useState("");
  const [elevating, setElevating] = useState(false);

  const activeNav =
    navItems.find((item) =>
      item.to === "/" ? location.pathname === "/" : location.pathname.startsWith(item.to)
    ) ?? navItems[0];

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

  return (
    <div className="flex min-h-screen gap-4 p-4">
      <aside className="liquid-glass flex w-56 shrink-0 flex-col justify-between rounded-2xl p-4">
        <div>
          <div className="mb-6 flex items-center gap-2.5 px-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-orange-400/35 bg-gradient-to-br from-orange-500/35 via-amber-500/15 to-white/5 text-orange-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_4px_16px_rgba(249,115,22,0.25)]">
              <Server className="h-4 w-4" />
            </div>
            <span className="text-lg font-semibold tracking-tight text-white">
              SysDeck
            </span>
          </div>

          <nav className="flex flex-col gap-1.5">
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? "liquid-btn-active"
                      : "border border-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                {label}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-zinc-200">
              <User className="h-3.5 w-3.5" />
            </div>
            <span className="truncate text-sm font-medium text-white">
              {user.username}
            </span>
          </div>
          <button
            onClick={onLogout}
            title="Sign Out"
            aria-label="Sign Out"
            className="rounded-lg border border-white/10 bg-white/[0.05] p-1.5 text-zinc-300 transition hover:bg-white/15 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {/* Top Navbar with Administrative (sudo) Elevation */}
        <header className="liquid-glass flex items-center justify-between rounded-2xl px-5 py-3">
          <div className="flex items-center gap-2.5">
            <activeNav.icon className="h-4 w-4 text-orange-400" />
            <span className="text-sm font-semibold text-white">
              {activeNav.label}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-zinc-400 sm:inline">
              Signed in as <strong className="text-zinc-100">{user.username}</strong>
            </span>

            {user.is_admin ? (
              <button
                onClick={handleDropAdmin}
                title="Click to return to limited user access"
                className="liquid-btn-primary flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold"
              >
                <ShieldCheck className="h-4 w-4" />
                Admin (sudo) · Drop
              </button>
            ) : (
              <button
                onClick={() => {
                  setSudoError("");
                  setShowSudoModal(true);
                }}
                className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/15 hover:text-white"
              >
                <Shield className="h-4 w-4 text-zinc-400" />
                Limited Access · Upgrade to sudo
              </button>
            )}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>

      {/* Sudo Elevation Modal */}
      {showSudoModal && (
        <Modal
          title={
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-orange-400/35 bg-orange-500/15 text-orange-300 shadow-[0_0_18px_rgba(249,115,22,0.25)]">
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

            {sudoError && (
              <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-200">
                {sudoError}
              </div>
            )}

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
                  className="w-full rounded-xl border border-white/20 bg-white/[0.06] py-3 pr-10 pl-10 text-sm text-white placeholder-zinc-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] outline-none transition focus:border-orange-400/80 focus:bg-white/[0.09] focus:ring-2 focus:ring-orange-400/20"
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
                className="rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-2.5 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_6px_20px_rgba(249,115,22,0.35)] transition hover:brightness-110 disabled:opacity-60"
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
