import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Flame,
  Network,
  Plus,
  RefreshCw,
  Shield,
  Star,
  Trash2,
  X,
} from "lucide-react";
import CommandBox from "../components/CommandBox";
import ConfirmModal from "../components/ConfirmModal";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import Modal from "../components/Modal";
import ToggleSwitch from "../components/ToggleSwitch";
import { isEditableTarget } from "../utils/contextMenu";
import type { UserIdentity } from "../types";

interface ZoneDetails {
  name: string;
  target: string;
  interfaces: string[];
  services: string[];
  ports: string[];
  protocols: string[];
  masquerade: boolean;
  forward_ports: string[];
}

interface FirewallStatus {
  available: boolean;
  ufw_installed: boolean;
  firewalld_installed: boolean;
  needs_root?: boolean;
  can_start?: boolean;
  reason?: string;
  default_zone?: string;
  selected_zone?: string;
  zones?: string[];
  zone_details?: ZoneDetails;
  system_interfaces?: string[];
}

interface FirewallPageProps {
  currentUser: UserIdentity;
}

const TARGET_POLICIES = [
  { value: "default", label: "default (zone default)" },
  { value: "ACCEPT", label: "ACCEPT" },
  { value: "%%REJECT%%", label: "REJECT" },
  { value: "DROP", label: "DROP" },
];

export default function FirewallPage({ currentUser }: FirewallPageProps) {
  const [status, setStatus] = useState<FirewallStatus | null>(null);
  const [selectedZone, setSelectedZone] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  // Forms state
  const [newPort, setNewPort] = useState("");
  const [newProto, setNewProto] = useState<"tcp" | "udp">("tcp");
  const [newService, setNewService] = useState("");
  const [newProtocol, setNewProtocol] = useState("");
  const [newIface, setNewIface] = useState("");

  // Port forwarding form
  const [fwdPort, setFwdPort] = useState("");
  const [fwdProto, setFwdProto] = useState<"tcp" | "udp">("tcp");
  const [fwdToPort, setFwdToPort] = useState("");
  const [fwdToAddr, setFwdToAddr] = useState("");

  // Create / Delete zone state
  const [showNewZone, setShowNewZone] = useState(false);
  const [newZoneName, setNewZoneName] = useState("");
  const [confirmDeleteZone, setConfirmDeleteZone] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const selectedZoneRef = useRef(selectedZone);
  selectedZoneRef.current = selectedZone;
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const loadStatus = useCallback(async (zoneOverride?: string) => {
    setLoading(true);
    setError("");
    try {
      const z = zoneOverride ?? selectedZoneRef.current;
      const query = z ? `?zone=${encodeURIComponent(z)}` : "";
      const res = await fetch(`/api/firewall/status${query}`);
      if (res.ok) {
        const data: FirewallStatus = await res.json();
        setStatus(data);
        if (data.selected_zone) {
          setSelectedZone(data.selected_zone);
        }
      } else {
        setError(await res.text());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load firewall status");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus("");
  }, [loadStatus]);

  const copyCommand = (cmd: string) => {
    navigator.clipboard?.writeText(cmd);
    setCopiedCmd(cmd);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedCmd(null);
      copyTimerRef.current = null;
    }, 1800);
  };

  const runAction = async (
    url: string,
    body: Record<string, unknown>,
    method: "POST" | "DELETE" = "POST",
    nextZone?: string
  ) => {
    setError("");
    try {
      const res = await fetch(url, {
        method,
        headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
        body: method === "POST" ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        setError(await res.text());
        return false;
      }
      loadStatus(nextZone);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Firewall action failed");
      return false;
    }
  };

  if (loading && !status) {
    return <div className="p-4 text-sm text-zinc-400">Checking firewall status...</div>;
  }

  // Setup / UFW conflict prompt
  if (status && !status.available) {
    const removeUfwCmd = "sudo ufw disable && sudo apt purge -y ufw";
    const installFwCmd = "sudo apt update && sudo apt install -y firewalld";
    const startFwCmd = "sudo systemctl enable --now firewalld";

    return (
      <div className="grid min-h-full place-items-center p-4">
        <div className="liquid-glass max-w-xl rounded-3xl p-8">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-brand/40 bg-brand/15 text-brand">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-semibold text-white">
                {status.ufw_installed
                  ? "Replace UFW with firewalld"
                  : "Set Up Firewall Service"}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">
                {status.reason ||
                  "firewalld is required to manage firewall zones, ports, and services."}
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-3">
            {status.needs_root && (
              <CommandBox
                label="Run SysDeck with sudo for firewall management"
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
                : "Run these commands in Terminal or SSH, then click Re-check."}
            </span>
            <div className="flex items-center gap-2">
              {status.can_start && currentUser.is_admin && (
                <button
                  onClick={() => runAction("/api/firewall/start", {})}
                  className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  Start Service
                </button>
              )}
              <button
                onClick={() => loadStatus("")}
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

  const zones = status?.zones ?? [];
  const defaultZone = status?.default_zone ?? "";
  const activeZone = status?.selected_zone ?? defaultZone;
  const details = status?.zone_details;
  const services = details?.services ?? [];
  const ports = details?.ports ?? [];
  const protocols = details?.protocols ?? [];
  const interfaces = details?.interfaces ?? [];
  const forwardPorts = details?.forward_ports ?? [];
  const sysIfaces = status?.system_interfaces ?? [];

  const menuItems: ContextMenuItem[] = [
    { label: "Refresh Firewall", icon: RefreshCw, onClick: () => loadStatus(activeZone) },
    ...(currentUser.is_admin
      ? [
          {
            label: "New Zone",
            icon: Plus,
            onClick: () => setShowNewZone(true),
            dividerBefore: true,
          },
        ]
      : []),
  ];

  return (
    <div
      className="space-y-4"
      onContextMenu={(e) => {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <Flame className="h-4 w-4 text-brand" />
          <span>Zone-Based Firewall · Default: <strong className="text-white">{defaultZone}</strong></span>
        </div>
        <div className="flex items-center gap-2">
          {currentUser.is_admin && (
            <button
              onClick={() => {
                setNewZoneName("");
                setShowNewZone(true);
              }}
              className="liquid-btn-primary flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              New Zone
            </button>
          )}
          <button
            onClick={() => loadStatus(activeZone)}
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/15"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-4 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* All Zones Bar */}
      <section className="liquid-glass rounded-2xl p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            All Zones ({zones.length})
          </span>
          {currentUser.is_admin && activeZone && (
            <div className="flex items-center gap-2">
              {activeZone !== defaultZone && (
                <>
                  <button
                    onClick={() => runAction("/api/firewall/zone", { zone: activeZone }, "POST", activeZone)}
                    className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/15"
                  >
                    <Star className="h-3.5 w-3.5 text-brand" />
                    Set as Default
                  </button>
                  <button
                    onClick={() => setConfirmDeleteZone(activeZone)}
                    className="flex items-center gap-1 rounded-lg border border-red-400/30 bg-red-500/15 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Zone
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {zones.map((z) => {
            const isSelected = z === activeZone;
            const isDef = z === defaultZone;
            return (
              <button
                key={z}
                onClick={() => loadStatus(z)}
                className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-medium transition ${
                  isSelected
                    ? "liquid-btn-primary"
                    : "border-white/15 bg-white/[0.04] text-zinc-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>{z}</span>
                {isDef && (
                  <span className="rounded bg-black/30 px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
                    default
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Selected Zone Policy, Masquerade & Interfaces */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="liquid-card rounded-2xl p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            Zone Target Policy ({activeZone})
          </div>
          <div className="mt-3">
            {currentUser.is_admin ? (
              <select
                value={details?.target ?? "default"}
                onChange={(e) =>
                  runAction("/api/firewall/zone/target", {
                    zone: activeZone,
                    target: e.target.value,
                  })
                }
                className="w-full rounded-xl border border-white/20 bg-[#0d0d11] px-3 py-2 text-sm font-medium text-white outline-none focus:border-brand/80"
              >
                {TARGET_POLICIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-lg font-semibold text-white">
                {details?.target || "default"}
              </span>
            )}
          </div>
        </div>

        <div className="liquid-card flex flex-col justify-between rounded-2xl p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            NAT Masquerading
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-sm text-zinc-200">
              {details?.masquerade ? "Enabled" : "Disabled"}
            </span>
            {currentUser.is_admin && (
              <ToggleSwitch
                checked={Boolean(details?.masquerade)}
                onChange={(enabled) =>
                  runAction("/api/firewall/zone/masquerade", {
                    zone: activeZone,
                    enabled,
                  })
                }
              />
            )}
          </div>
        </div>

        <div className="liquid-card rounded-2xl p-5">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-zinc-400">
              <Network className="h-3.5 w-3.5 text-brand" />
              Zone Interfaces ({interfaces.length})
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {interfaces.length > 0 ? (
              interfaces.map((iface) => (
                <span
                  key={iface}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 font-mono text-xs text-zinc-100"
                >
                  {iface}
                  {currentUser.is_admin && (
                    <button
                      onClick={() =>
                        runAction("/api/firewall/interface/remove", {
                          zone: activeZone,
                          iface,
                        })
                      }
                      title={`Remove ${iface}`}
                      className="rounded p-0.5 text-zinc-400 hover:bg-red-500/20 hover:text-red-300"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))
            ) : (
              <span className="text-xs text-zinc-400">No interfaces assigned</span>
            )}
          </div>
          {currentUser.is_admin && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newIface.trim()) return;
                runAction("/api/firewall/interface/add", {
                  zone: activeZone,
                  iface: newIface.trim(),
                });
                setNewIface("");
              }}
              className="mt-3 flex gap-2"
            >
              <select
                value={newIface}
                onChange={(e) => setNewIface(e.target.value)}
                className="flex-1 rounded-lg border border-white/15 bg-[#0d0d11] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-brand/80"
              >
                <option value="">Select interface...</option>
                {sysIfaces
                  .filter((i) => !interfaces.includes(i))
                  .map((i) => (
                    <option key={i} value={i}>
                      {i}
                    </option>
                  ))}
              </select>
              <button
                type="submit"
                className="liquid-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                Add
              </button>
            </form>
          )}
        </div>
      </section>

      {/* Services & Protocols */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="liquid-glass rounded-2xl p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Allowed Services ({services.length})
            </h2>
            {currentUser.is_admin && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newService.trim()) return;
                  runAction("/api/firewall/service/add", {
                    zone: activeZone,
                    service: newService.trim(),
                  });
                  setNewService("");
                }}
                className="flex w-full items-center gap-2 sm:w-auto"
              >
                <input
                  value={newService}
                  onChange={(e) => setNewService(e.target.value)}
                  placeholder="e.g. http, https, ssh"
                  className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/45 px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/80 sm:w-40 sm:flex-none"
                />
                <button
                  type="submit"
                  className="liquid-btn-primary flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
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
                      onClick={() =>
                        runAction("/api/firewall/service/remove", {
                          zone: activeZone,
                          service: svc,
                        })
                      }
                      className="rounded p-0.5 text-zinc-400 hover:bg-red-500/20 hover:text-red-300"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))
            ) : (
              <span className="text-xs text-zinc-400">No services allowed in this zone.</span>
            )}
          </div>
        </div>

        <div className="liquid-glass rounded-2xl p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Allowed Protocols ({protocols.length})
            </h2>
            {currentUser.is_admin && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newProtocol.trim()) return;
                  runAction("/api/firewall/protocol/add", {
                    zone: activeZone,
                    protocol: newProtocol.trim(),
                  });
                  setNewProtocol("");
                }}
                className="flex w-full items-center gap-2 sm:w-auto"
              >
                <input
                  value={newProtocol}
                  onChange={(e) => setNewProtocol(e.target.value)}
                  placeholder="e.g. icmp, gre, esp"
                  className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/45 px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/80 sm:w-40 sm:flex-none"
                />
                <button
                  type="submit"
                  className="liquid-btn-primary flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </form>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {protocols.length > 0 ? (
              protocols.map((proto) => (
                <span
                  key={proto}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 font-mono text-xs font-medium text-white"
                >
                  {proto}
                  {currentUser.is_admin && (
                    <button
                      onClick={() =>
                        runAction("/api/firewall/protocol/remove", {
                          zone: activeZone,
                          protocol: proto,
                        })
                      }
                      className="rounded p-0.5 text-zinc-400 hover:bg-red-500/20 hover:text-red-300"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))
            ) : (
              <span className="text-xs text-zinc-400">No extra protocols allowed in this zone.</span>
            )}
          </div>
        </div>
      </section>

      {/* Open Ports & Port Forwarding */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="liquid-glass overflow-hidden rounded-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-5 py-3">
            <h2 className="text-sm font-semibold text-white">
              Open Ports ({ports.length})
            </h2>
            {currentUser.is_admin && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newPort.trim()) return;
                  runAction("/api/firewall/port/add", {
                    zone: activeZone,
                    port: `${newPort.trim()}/${newProto}`,
                  });
                  setNewPort("");
                }}
                className="flex w-full items-center gap-2 sm:w-auto"
              >
                <input
                  value={newPort}
                  onChange={(e) => setNewPort(e.target.value)}
                  placeholder="9090 or 8000-8010"
                  className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/45 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/80 sm:w-36 sm:flex-none"
                />
                <select
                  value={newProto}
                  onChange={(e) => setNewProto(e.target.value as "tcp" | "udp")}
                  className="rounded-lg border border-white/15 bg-[#0d0d11] px-2 py-1.5 text-xs text-white outline-none"
                >
                  <option value="tcp">TCP</option>
                  <option value="udp">UDP</option>
                </select>
                <button
                  type="submit"
                  className="liquid-btn-primary flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Open
                </button>
              </form>
            )}
          </div>
          <div className="p-2">
            {ports.length > 0 ? (
              <table className="w-full border-collapse text-left text-sm">
                <tbody>
                  {ports.map((p) => (
                    <tr key={p} className="border-b border-white/[0.05] hover:bg-white/[0.04]">
                      <td className="px-3.5 py-2.5 font-mono text-xs text-white">{p}</td>
                      {currentUser.is_admin && (
                        <td className="px-3.5 py-2.5 text-right">
                          <button
                            onClick={() =>
                              runAction("/api/firewall/port/remove", {
                                zone: activeZone,
                                port: p,
                              })
                            }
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
        </div>

        {/* Port Forwarding */}
        <div className="liquid-glass overflow-hidden rounded-2xl">
          <div className="border-b border-white/10 bg-white/[0.03] px-5 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ArrowRightLeft className="h-4 w-4 text-brand" />
              Port Forwarding ({forwardPorts.length})
            </div>
            {currentUser.is_admin && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!fwdPort.trim()) return;
                  runAction("/api/firewall/forward/add", {
                    zone: activeZone,
                    port: fwdPort.trim(),
                    proto: fwdProto,
                    toport: fwdToPort.trim(),
                    toaddr: fwdToAddr.trim(),
                  });
                  setFwdPort("");
                  setFwdToPort("");
                  setFwdToAddr("");
                }}
                className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5"
              >
                <input
                  value={fwdPort}
                  onChange={(e) => setFwdPort(e.target.value)}
                  placeholder="From port (e.g. 80)"
                  required
                  className="min-w-0 rounded-lg border border-white/15 bg-black/45 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/80"
                />
                <select
                  value={fwdProto}
                  onChange={(e) => setFwdProto(e.target.value as "tcp" | "udp")}
                  className="min-w-0 rounded-lg border border-white/15 bg-[#0d0d11] px-2 py-1.5 text-xs text-white outline-none"
                >
                  <option value="tcp">TCP</option>
                  <option value="udp">UDP</option>
                </select>
                <input
                  value={fwdToPort}
                  onChange={(e) => setFwdToPort(e.target.value)}
                  placeholder="To port (e.g. 8080)"
                  className="min-w-0 rounded-lg border border-white/15 bg-black/45 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/80"
                />
                <input
                  value={fwdToAddr}
                  onChange={(e) => setFwdToAddr(e.target.value)}
                  placeholder="To IP (optional)"
                  className="min-w-0 rounded-lg border border-white/15 bg-black/45 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/80"
                />
                <button
                  type="submit"
                  className="liquid-btn-primary col-span-2 flex items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold sm:col-span-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Forward
                </button>
              </form>
            )}
          </div>
          <div className="p-2">
            {forwardPorts.length > 0 ? (
              <table className="w-full border-collapse text-left text-sm">
                <tbody>
                  {forwardPorts.map((rule) => (
                    <tr key={rule} className="border-b border-white/[0.05] hover:bg-white/[0.04]">
                      <td className="px-3.5 py-2.5 font-mono text-xs text-white">{rule}</td>
                      {currentUser.is_admin && (
                        <td className="px-3.5 py-2.5 text-right">
                          <button
                            onClick={() =>
                              runAction("/api/firewall/forward/remove", {
                                zone: activeZone,
                                rule,
                              })
                            }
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
              <div className="p-4 text-xs text-zinc-400">No port forwarding rules in this zone.</div>
            )}
          </div>
        </div>
      </section>

      {/* New Zone Modal */}
      {showNewZone && (
        <Modal
          title={
            <div className="flex items-center gap-2.5">
              <Shield className="h-5 w-5 text-brand" />
              <span>Create Firewall Zone</span>
            </div>
          }
          onClose={() => setShowNewZone(false)}
          maxWidthClass="max-w-sm"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newZoneName.trim()) return;
              const ok = await runAction(
                "/api/firewall/zone/create",
                { name: newZoneName.trim() },
                "POST",
                newZoneName.trim()
              );
              if (ok) setShowNewZone(false);
            }}
            className="space-y-4 text-sm"
          >
            <div>
              <label className="mb-1.5 block text-xs text-zinc-300">Zone Name *</label>
              <input
                value={newZoneName}
                onChange={(e) => setNewZoneName(e.target.value)}
                placeholder="e.g. web-dmz"
                required
                autoFocus
                className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 text-white outline-none focus:border-brand/80"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewZone(false)}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Create Zone
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmDeleteZone && (
        <ConfirmModal
          title={`Delete zone "${confirmDeleteZone}"?`}
          message="This will permanently remove the custom firewall zone and reload firewall rules."
          confirmLabel="Delete Zone"
          onConfirm={async () => {
            const name = confirmDeleteZone;
            setConfirmDeleteZone(null);
            await runAction(
              `/api/firewall/zone?name=${encodeURIComponent(name)}`,
              {},
              "DELETE",
              defaultZone
            );
          }}
          onClose={() => setConfirmDeleteZone(null)}
        />
      )}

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
