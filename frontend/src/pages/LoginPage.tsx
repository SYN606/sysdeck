import { useEffect, useState } from "react";
import {
  Activity,
  Eye,
  EyeOff,
  FolderOpen,
  Heart,
  Lock,
  Server,
  Sparkles,
  Terminal,
  User,
  Users,
} from "lucide-react";
import OsLogo from "../components/OsLogo";
import type { UserIdentity } from "../types";

interface LoginPageProps {
  onSuccess: (user: UserIdentity) => void;
}

interface HostBanner {
  hostname: string;
  distribution: string;
  os_id?: string;
  os_id_like?: string;
}

export default function LoginPage({ onSuccess }: LoginPageProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [host, setHost] = useState<HostBanner>({
    hostname: "Linux Host",
    distribution: "Ubuntu / Linux",
  });

  useEffect(() => {
    fetch("/api/auth/host")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setHost(d);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        setError("Incorrect user name or password.");
        return;
      }
      const user: UserIdentity = await res.json();
      onSuccess(user);
    } finally {
      setLoading(false);
    }
  };

  const features = [
    {
      icon: Activity,
      label: "Live System Health",
      desc: "See performance, memory, and uptime at a glance.",
    },
    {
      icon: FolderOpen,
      label: "Effortless Files",
      desc: "Browse, edit, upload, and archive anything in seconds.",
    },
    {
      icon: Terminal,
      label: "Instant Terminal",
      desc: "Full command-line power right in your browser.",
    },
    {
      icon: Users,
      label: "Team & Access",
      desc: "Manage accounts, permissions, and admin access cleanly.",
    },
  ];

  return (
    <div className="relative flex min-h-screen w-full flex-col justify-between overflow-hidden bg-[#050507] p-6 sm:p-10 lg:px-14 lg:py-10">
      {/* Ambient light orbs that refract through the liquid glass */}
      <div className="pointer-events-none absolute -top-28 -left-28 h-[560px] w-[560px] rounded-full bg-orange-500/20 blur-[150px]" />
      <div className="pointer-events-none absolute top-1/3 right-1/4 h-[440px] w-[440px] rounded-full bg-amber-400/10 blur-[150px]" />
      <div className="pointer-events-none absolute -bottom-32 left-1/3 h-[500px] w-[500px] rounded-full bg-sky-500/14 blur-[160px]" />

      {/* Top Bar: Brand left, Distro badge in top-right corner */}
      <header className="relative z-10 flex w-full items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/25 bg-gradient-to-br from-orange-500/35 via-amber-500/15 to-white/5 text-orange-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_24px_rgba(249,115,22,0.25)] backdrop-blur-xl">
            <Server className="h-5 w-5" />
          </div>
          <span className="text-lg font-semibold tracking-tight text-white">
            SysDeck
          </span>
        </div>

        <div className="liquid-card flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-zinc-200">
          <OsLogo osId={host.os_id} osIdLike={host.os_id_like} className="h-4 w-4" />
          <span>{host.distribution}</span>
        </div>
      </header>

      {/* Main Content: Hero left, Liquid-Glass Sign-In Card right */}
      <main className="relative z-10 my-10 flex w-full flex-1 flex-col items-center justify-between gap-12 lg:flex-row">
        <section className="max-w-2xl space-y-6">
          <div className="liquid-card inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-medium text-orange-200">
            <Sparkles className="h-3.5 w-3.5 text-orange-300" />
            Your server, effortlessly controlled.
          </div>

          <h1 className="bg-gradient-to-b from-white via-white to-zinc-400 bg-clip-text text-4xl font-semibold tracking-tight text-transparent sm:text-5xl">
            {host.hostname}
          </h1>
          <p className="text-base leading-relaxed text-zinc-300/85 sm:text-lg">
            Everything you need to run your machine—files, terminal, health, and
            access—in one calm, responsive workspace.
          </p>

          <div className="grid grid-cols-1 gap-3.5 pt-2 sm:grid-cols-2">
            {features.map(({ icon: Icon, label, desc }) => (
              <div
                key={label}
                className="liquid-card flex items-start gap-3.5 rounded-2xl p-4 transition duration-200 hover:border-white/25 hover:bg-white/[0.06]"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-orange-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]">
                  <Icon className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">{label}</div>
                  <div className="mt-0.5 text-xs leading-relaxed text-zinc-400">
                    {desc}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="w-full max-w-md shrink-0">
          <div className="liquid-glass rounded-3xl p-8 sm:p-10 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_24px_64px_rgba(0,0,0,0.75)]">
            <div className="mb-8">
              <p className="text-xs font-semibold uppercase tracking-widest text-orange-400">
                Welcome Back
              </p>
              <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-white">
                Sign in to {host.hostname}
              </h2>
              <p className="mt-1.5 text-sm text-zinc-400">
                Enter your account credentials to continue.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-4 py-3 text-sm text-red-200 backdrop-blur-md">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  User name
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute top-3.5 left-3.5 z-10 h-4 w-4 text-zinc-400" />
                  <input
                    className="w-full rounded-xl border border-white/20 bg-white/[0.06] py-3 pr-4 pl-10 text-sm text-white placeholder-zinc-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] outline-none backdrop-blur-md transition focus:border-orange-400/80 focus:bg-white/[0.09] focus:ring-2 focus:ring-orange-400/20"
                    placeholder="e.g. john"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoFocus
                    required
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-3.5 left-3.5 z-10 h-4 w-4 text-zinc-400" />
                  <input
                    type={showPassword ? "text" : "password"}
                    className="w-full rounded-xl border border-white/20 bg-white/[0.06] py-3 pr-10 pl-10 text-sm text-white placeholder-zinc-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] outline-none backdrop-blur-md transition focus:border-orange-400/80 focus:bg-white/[0.09] focus:ring-2 focus:ring-orange-400/20"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute top-3 right-3 rounded p-0.5 text-zinc-400 hover:text-white"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="mt-2 w-full rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-3 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_28px_rgba(249,115,22,0.4)] transition hover:brightness-110 disabled:opacity-60"
              >
                {loading ? "Signing in..." : "Sign In"}
              </button>
            </form>
          </div>
        </section>
      </main>

      {/* Bottom Bar: Link in bottom-left corner, Built with ❤️ by syn + privacy in bottom-right corner */}
      <footer className="relative z-10 flex w-full flex-wrap items-center justify-between gap-3 text-xs text-zinc-500">
        <a
          href="https://syn606.wtf"
          target="_blank"
          rel="noopener noreferrer"
          className="text-zinc-400 transition hover:text-orange-300"
        >
          https://syn606.wtf
        </a>
        <div className="flex items-center gap-3 text-zinc-400">
          <span className="inline-flex items-center gap-1">
            Built with <Heart className="h-3.5 w-3.5 fill-orange-400 text-orange-400" /> by syn
          </span>
          <span className="text-zinc-600">·</span>
          <span>Built for speed and privacy</span>
        </div>
      </footer>
    </div>
  );
}
