import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Flame,
  Plus,
  RefreshCw,
  Shield,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type { UserIdentity } from "../types";

interface FirewallStatus {
  available: boolean;
  ufw_installed: boolean;
  firewalld_installed: boolean;
  needs_root?: boolean;
  can_start?: boolean;
  reason?: string;
  default_zone?: string;
  zones?: string[];
  services?: string[];
  ports?: string[];
  interfaces?: string[];
}

interface FirewallPageProps {
  currentUser: UserIdentity;
}

export default function FirewallPage({ currentUser }: FirewallPageProps) {
  const [status, setStatus] = useState<FirewallStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const [newPort, setNewPort] = useState("");
  const [newProto, setNewProto] = useState<"tcp" | "udp">("tcp");
  const [newService, setNewService] = useState("");

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/firewall/status");
      if (res.ok) {
        setStatus(await res.json());
      } else {
        setError(await res.text());
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const copyCommand = (cmd: string) => {
    navigator.clipboard?.writeText(cmd);
    setCopiedCmd(cmd);
    setTimeout(() => setCopiedCmd(null), 1800);
  };

  const runAction = async (url: string, body: Record<string, string>) => {
    setError("");
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setError(await res.text());
      return;
    }
    loadStatus();
  };

  if (loading && !status) {
    return <div className="p-4 text-sm text-zinc-400">Checking firewalld (firewall-cmd)...</div>;
  }

  // Setup / UFW conflict prompt
  if (status && !status.available) {
    const removeUfwCmd = "sudo ufw disable && sudo apt purge -y ufw";
    const installFwCmd = "sudo apt update && sudo apt install -y firewalld";
    const startFwCmd = "sudo systemctl enable --now firewalld";

    return (
      <div className="grid min-h-[calc(100vh-8rem)] place-items-center p-4">
        <div className="liquid-glass max-w-xl rounded-3xl p-8">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-brand/40 bg-brand/15 text-brand">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-semibold text-white">
                {status.ufw_installed
                  ? "Replace UFW with firewalld"
                  : "Set Up firewalld (firewall-cmd)"}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">
                {status.reason ||
                  "firewalld (firewall-cmd) is required to manage firewall zones, ports, and services from SysDeck."}
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-3">
            {status.needs_root && (
              <CommandBox
                label="Run SysDeck with sudo for firewalld access"
                cmd="sudo ./bin/sysdeck --listen :9090 --pam-service login"
                copied={copiedCmd === "sudo ./bin/sysdeck --listen :9090 --pam-service login"}
                onCopy={() => copyCommand("sudo ./bin/sysdeck --listen :9090 --pam-service login")}
              />
            )}
            {status.ufw_installed && (
              <CommandBox
                label="1. Disable & Uninstall UFW"
                cmd={removeUfwCmd}
                copied={copiedCmd === removeUfwCmd}
                onCopy={() => copyCommand(removeUfwCmd)}
              />
            )}
            {!status.firewalld_installed && (
              <CommandBox
                label={status.ufw_installed ? "2. Install firewalld" : "1. Install firewalld"}
                cmd={installFwCmd}
                copied={copiedCmd === installFwCmd}
                onCopy={() => copyCommand(installFwCmd)}
              />
            )}
            {!status.needs_root && (
              <CommandBox
                label={
                  status.firewalld_installed
                    ? "Start & Enable firewalld"
                    : status.ufw_installed
                    ? "3. Enable & Start firewalld"
                    : "2. Enable & Start firewalld"
                }
                cmd={startFwCmd}
                copied={copiedCmd === startFwCmd}
                onCopy={() => copyCommand(startFwCmd)}
              />
            )}
          </div>

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-white/10 pt-4">
            <span className="text-xs text-zinc-400">
              {status.needs_root
                ? "Restart SysDeck with sudo, then click Re-check."
                : "Run these commands in the Terminal tab or SSH, then click Re-check."}
            </span>
            <div className="flex items-center gap-2">
              {status.can_start && currentUser.is_admin && (
                <button
                  onClick={() => runAction("/api/firewall/start", {})}
                  className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  Start firewalld
                </button>
              )}
              <button
                onClick={loadStatus}
                className="liquid-btn-primary flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Re-check
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const services = status?.services ?? [];
  const ports = status?.ports ?? [];
  const zones = status?.zones ?? [];
  const interfaces = status?.interfaces ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <Flame className="h-4 w-4 text-brand" />
          <span>Zones, Services &amp; Open Ports</span>
        </div>
        <button
          onClick={loadStatus}
          className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/15"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-4 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Default Zone & Active Interfaces */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="liquid-card rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
              Default Zone
            </span>
            <Shield className="h-4 w-4 text-brand" />
          </div>
          <div className="mt-2.5 flex items-center gap-3">
            {currentUser.is_admin && zones.length > 0 ? (
              <select
                value={status?.default_zone ?? ""}
                onChange={(e) => runAction("/api/firewall/zone", { zone: e.target.value })}
                className="rounded-xl border border-white/20 bg-[#0d0d11] px-3 py-2 text-sm font-semibold text-white outline-none focus:border-brand/80"
              >
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xl font-semibold text-white">
                {status?.default_zone || "public"}
              </span>
            )}
          </div>
        </div>

        <div className="liquid-card rounded-2xl p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            Active Interfaces
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {interfaces.length > 0 ? (
              interfaces.map((iface) => (
                <span
                  key={iface}
                  className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 font-mono text-xs text-zinc-200"
                >
                  {iface}
                </span>
              ))
            ) : (
              <span className="text-sm text-zinc-400">Default zone interfaces</span>
            )}
          </div>
        </div>
      </section>

      {/* Allowed Services */}
      <section className="liquid-glass rounded-2xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white">
            Allowed Services ({services.length})
          </h2>
          {currentUser.is_admin && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newService.trim()) return;
                runAction("/api/firewall/service/add", { service: newService.trim() });
                setNewService("");
              }}
              className="flex items-center gap-2"
            >
              <input
                value={newService}
                onChange={(e) => setNewService(e.target.value)}
                placeholder="e.g. http, https, ssh"
                className="w-44 rounded-lg border border-white/15 bg-black/45 px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/80"
              />
              <button
                type="submit"
                className="liquid-btn-primary flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                Allow Service
              </button>
            </form>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {services.length > 0 ? (
            services.map((svc) => (
              <span
                key={svc}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white"
              >
                {svc}
                {currentUser.is_admin && (
                  <button
                    onClick={() => runAction("/api/firewall/service/remove", { service: svc })}
                    title={`Remove ${svc}`}
                    className="rounded p-0.5 text-zinc-400 hover:bg-red-500/20 hover:text-red-300"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))
          ) : (
            <span className="text-xs text-zinc-400">No services explicitly allowed.</span>
          )}
        </div>
      </section>

      {/* Open Ports */}
      <section className="liquid-glass overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-white/[0.03] px-5 py-3">
          <h2 className="text-sm font-semibold text-white">
            Open Ports ({ports.length})
          </h2>
          {currentUser.is_admin && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newPort.trim()) return;
                runAction("/api/firewall/port/add", {
                  port: `${newPort.trim()}/${newProto}`,
                });
                setNewPort("");
              }}
              className="flex items-center gap-2"
            >
              <input
                value={newPort}
                onChange={(e) => setNewPort(e.target.value)}
                placeholder="e.g. 9090 or 8000-8010"
                className="w-40 rounded-lg border border-white/15 bg-black/45 px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/80"
              />
              <select
                value={newProto}
                onChange={(e) => setNewProto(e.target.value as "tcp" | "udp")}
                className="rounded-lg border border-white/15 bg-[#0d0d11] px-2.5 py-1.5 text-xs text-white outline-none"
              >
                <option value="tcp">TCP</option>
                <option value="udp">UDP</option>
              </select>
              <button
                type="submit"
                className="liquid-btn-primary flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                Open Port
              </button>
            </form>
          )}
        </div>

        <div className="p-2">
          {ports.length > 0 ? (
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                  <th className="px-3.5 py-2.5 font-medium">Port / Protocol</th>
                  {currentUser.is_admin && (
                    <th className="px-3.5 py-2.5 text-right font-medium">Action</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {ports.map((p) => (
                  <tr key={p} className="border-b border-white/[0.05] hover:bg-white/[0.04]">
                    <td className="px-3.5 py-2.5 font-mono text-xs text-white">{p}</td>
                    {currentUser.is_admin && (
                      <td className="px-3.5 py-2.5 text-right">
                        <button
                          onClick={() => runAction("/api/firewall/port/remove", { port: p })}
                          title={`Close ${p}`}
                          className="rounded p-1 text-zinc-400 hover:bg-red-500/20 hover:text-red-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-4 text-xs text-zinc-400">No custom ports opened.</div>
          )}
        </div>
      </section>
    </div>
  );
}

function CommandBox({
  label,
  cmd,
  copied,
  onCopy,
}: {
  label: string;
  cmd: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/45 p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
        <Terminal className="h-3.5 w-3.5 text-brand" />
        {label}
      </div>
      <div className="flex items-center justify-between gap-2">
        <code className="overflow-x-auto font-mono text-xs text-zinc-100">{cmd}</code>
        <button
          type="button"
          onClick={onCopy}
          className="shrink-0 rounded-lg border border-white/15 bg-white/[0.06] p-1.5 text-zinc-300 hover:bg-white/15 hover:text-white"
          title="Copy command"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}
