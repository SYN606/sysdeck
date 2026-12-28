import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Globe,
  Network,
  Pencil,
  Power,
  RefreshCw,
  Wifi,
} from "lucide-react";
import CommandBox from "../components/CommandBox";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import Modal from "../components/Modal";
import { isEditableTarget } from "../utils/contextMenu";
import type { UserIdentity } from "../types";

interface NetworkDevice {
  device: string;
  type: string;
  state: string;
  connection: string;
  ipv4: string;
  gateway: string;
  dns: string;
}

interface NetworkConnection {
  name: string;
  uuid: string;
  type: string;
  device: string;
  active: boolean;
}

interface WifiNetwork {
  ssid: string;
  signal: string;
  security: string;
  active: boolean;
}

interface NetworkStatus {
  available: boolean;
  installed: boolean;
  is_ubuntu?: boolean;
  netplan_needs_nm?: boolean;
  reason?: string;
  devices?: NetworkDevice[];
  connections?: NetworkConnection[];
  wifi?: WifiNetwork[];
}

interface NetworkPageProps {
  currentUser: UserIdentity;
}

export default function NetworkPage({ currentUser }: NetworkPageProps) {
  const [status, setStatus] = useState<NetworkStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [applyingNetplan, setApplyingNetplan] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [error, setError] = useState("");
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  // Edit Connection modal state
  const [editingConn, setEditingConn] = useState<string | null>(null);
  const [connMethod, setConnMethod] = useState<"auto" | "manual">("auto");
  const [connAddresses, setConnAddresses] = useState("");
  const [connGateway, setConnGateway] = useState("");
  const [connDNS, setConnDNS] = useState("");
  const [connAutoconnect, setConnAutoconnect] = useState(true);
  const [connApplyNow, setConnApplyNow] = useState(true);
  const [connError, setConnError] = useState("");
  const [savingConn, setSavingConn] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/network/status");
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

  const handleApplyNetplanNM = async () => {
    setApplyingNetplan(true);
    setError("");
    try {
      const res = await fetch("/api/network/netplan/use-nm", { method: "POST" });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      loadStatus();
    } finally {
      setApplyingNetplan(false);
    }
  };

  const openEditConnection = async (name: string) => {
    setConnError("");
    setEditingConn(name);
    try {
      const res = await fetch(`/api/network/connection?name=${encodeURIComponent(name)}`);
      if (!res.ok) {
        setConnError(await res.text());
        return;
      }
      const d = await res.json();
      setConnMethod(d.method === "manual" ? "manual" : "auto");
      setConnAddresses(d.addresses ?? "");
      setConnGateway(d.gateway ?? "");
      setConnDNS(d.dns ?? "");
      setConnAutoconnect(Boolean(d.autoconnect));
      setConnApplyNow(true);
    } catch (err) {
      setConnError(err instanceof Error ? err.message : "Failed to load connection details");
    }
  };

  const handleSaveConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingConn) return;
    setSavingConn(true);
    setConnError("");
    try {
      const res = await fetch("/api/network/connection", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editingConn,
          method: connMethod,
          addresses: connAddresses,
          gateway: connGateway,
          dns: connDNS,
          autoconnect: connAutoconnect,
          apply_now: connApplyNow,
        }),
      });
      if (!res.ok) {
        setConnError(await res.text());
        return;
      }
      setEditingConn(null);
      loadStatus();
    } finally {
      setSavingConn(false);
    }
  };

  if (loading && !status) {
    return <div className="p-4 text-sm text-zinc-400">Checking NetworkManager (nmcli)...</div>;
  }

  // Setup prompt when nmcli is missing or NetworkManager is stopped
  if (status && !status.available) {
    const installCmd = "sudo apt update && sudo apt install -y network-manager";
    const startCmd = "sudo systemctl enable --now NetworkManager";

    return (
      <div className="grid min-h-[calc(100vh-8rem)] place-items-center p-4">
        <div className="liquid-glass max-w-xl rounded-3xl p-8">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-brand/40 bg-brand/15 text-brand">
              <AlertCircle className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-semibold text-white">
                Set Up NetworkManager (nmcli)
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">
                {status.reason ||
                  "NetworkManager (nmcli) is required to manage interfaces, connections, and Wi-Fi from SysDeck."}
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-3">
            {!status.installed && (
              <CommandBox
                label="1. Install NetworkManager"
                cmd={installCmd}
                copied={copiedCmd === installCmd}
                onCopy={() => copyCommand(installCmd)}
              />
            )}
            <CommandBox
              label={status.installed ? "Start & Enable NetworkManager" : "2. Enable & Start Service"}
              cmd={startCmd}
              copied={copiedCmd === startCmd}
              onCopy={() => copyCommand(startCmd)}
            />
            {status.is_ubuntu && status.netplan_needs_nm && (
              <CommandBox
                label="3. Ubuntu Netplan: Set renderer to NetworkManager"
                cmd={`printf "network:\\n  version: 2\\n  renderer: NetworkManager\\n" | sudo tee /etc/netplan/99-sysdeck-networkmanager.yaml && sudo chmod 600 /etc/netplan/99-sysdeck-networkmanager.yaml && sudo netplan apply`}
                copied={copiedCmd?.startsWith("printf") ?? false}
                onCopy={() =>
                  copyCommand(
                    `printf "network:\\n  version: 2\\n  renderer: NetworkManager\\n" | sudo tee /etc/netplan/99-sysdeck-networkmanager.yaml && sudo chmod 600 /etc/netplan/99-sysdeck-networkmanager.yaml && sudo netplan apply`
                  )
                }
              />
            )}
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-4">
            <span className="text-xs text-zinc-400">
              Run these commands in the Terminal tab or SSH, then click Re-check.
            </span>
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
    );
  }

  const devices = status?.devices ?? [];
  const connections = status?.connections ?? [];
  const wifi = status?.wifi ?? [];

  const menuItems: ContextMenuItem[] = [
    { label: "Refresh Network", icon: RefreshCw, onClick: loadStatus },
    ...(status?.is_ubuntu && status?.netplan_needs_nm && currentUser.is_admin
      ? [
          {
            label: "Fix Netplan (Use NetworkManager)",
            icon: Globe,
            onClick: handleApplyNetplanNM,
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
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <Network className="h-4 w-4 text-brand" />
          <span>Interfaces &amp; Connections</span>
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

      {status?.is_ubuntu && status?.netplan_needs_nm && (
        <div className="liquid-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border-brand/30 bg-brand/10 px-5 py-3.5 text-xs">
          <div className="flex items-center gap-2.5 text-zinc-100">
            <AlertCircle className="h-4 w-4 shrink-0 text-brand" />
            <span>
              Ubuntu Netplan is not configured with <code className="font-mono text-brand">renderer: NetworkManager</code>.
            </span>
          </div>
          {currentUser.is_admin ? (
            <button
              onClick={handleApplyNetplanNM}
              disabled={applyingNetplan}
              className="liquid-btn-primary rounded-xl px-3.5 py-1.5 text-xs font-semibold disabled:opacity-60"
            >
              {applyingNetplan ? "Applying Netplan..." : "Fix Netplan (Use NetworkManager)"}
            </button>
          ) : (
            <span className="text-zinc-300">
              Upgrade to sudo in the top bar to fix automatically.
            </span>
          )}
        </div>
      )}

      {/* Devices Grid */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {devices.map((d) => {
          const isUp = d.state === "connected";
          return (
            <div key={d.device} className="liquid-card rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Globe className="h-4 w-4 text-brand" />
                  <span className="font-semibold text-white">{d.device}</span>
                  <span className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-zinc-300">
                    {d.type}
                  </span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    isUp
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-white/10 text-zinc-400"
                  }`}
                >
                  {d.state}
                </span>
              </div>

              <div className="mt-4 space-y-1.5 font-mono text-xs text-zinc-300">
                <div className="flex justify-between">
                  <span className="text-zinc-500">IPv4</span>
                  <span>{d.ipv4 || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Gateway</span>
                  <span>{d.gateway || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">DNS</span>
                  <span>{d.dns || "—"}</span>
                </div>
              </div>

              {currentUser.is_admin && d.type !== "loopback" && (
                <div className="mt-4 border-t border-white/10 pt-3 text-right">
                  <button
                    onClick={() =>
                      runAction(
                        isUp
                          ? "/api/network/device/disconnect"
                          : "/api/network/device/connect",
                        { device: d.device }
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-medium text-zinc-200 hover:bg-white/15"
                  >
                    <Power className="h-3.5 w-3.5" />
                    {isUp ? "Disconnect" : "Connect"}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Saved Connections */}
      <section className="liquid-glass overflow-hidden rounded-2xl">
        <div className="border-b border-white/10 bg-white/[0.03] px-5 py-3 text-sm font-semibold text-white">
          Saved Connections ({connections.length})
        </div>
        <div className="overflow-auto p-2">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                <th className="px-3.5 py-2.5 font-medium">Name</th>
                <th className="px-3.5 py-2.5 font-medium">Type</th>
                <th className="px-3.5 py-2.5 font-medium">Device</th>
                <th className="px-3.5 py-2.5 font-medium">Status</th>
                {currentUser.is_admin && (
                  <th className="px-3.5 py-2.5 text-right font-medium">Action</th>
                )}
              </tr>
            </thead>
            <tbody>
              {connections.map((c) => (
                <tr key={c.uuid} className="border-b border-white/[0.05] hover:bg-white/[0.04]">
                  <td className="px-3.5 py-2.5 font-medium text-white">{c.name}</td>
                  <td className="px-3.5 py-2.5 font-mono text-xs text-zinc-400">{c.type}</td>
                  <td className="px-3.5 py-2.5 font-mono text-xs text-zinc-300">
                    {c.device || "—"}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        c.active
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-white/10 text-zinc-400"
                      }`}
                    >
                      {c.active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  {currentUser.is_admin && (
                    <td className="px-3.5 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => openEditConnection(c.name)}
                          title="Edit connection details"
                          className="rounded-lg border border-white/15 bg-white/[0.06] p-1.5 text-zinc-200 hover:bg-white/15 hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() =>
                            runAction(
                              c.active
                                ? "/api/network/connection/down"
                                : "/api/network/connection/up",
                              { name: c.name }
                            )
                          }
                          className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/15"
                        >
                          {c.active ? "Bring Down" : "Bring Up"}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Wi-Fi Networks (if available) */}
      {wifi.length > 0 && (
        <section className="liquid-glass overflow-hidden rounded-2xl">
          <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.03] px-5 py-3 text-sm font-semibold text-white">
            <Wifi className="h-4 w-4 text-brand" />
            Wi-Fi Networks ({wifi.length})
          </div>
          <div className="overflow-auto p-2">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                  <th className="px-3.5 py-2.5 font-medium">SSID</th>
                  <th className="px-3.5 py-2.5 font-medium">Signal</th>
                  <th className="px-3.5 py-2.5 font-medium">Security</th>
                </tr>
              </thead>
              <tbody>
                {wifi.map((w, idx) => (
                  <tr key={`${w.ssid}-${idx}`} className="border-b border-white/[0.05]">
                    <td className="px-3.5 py-2.5 font-medium text-white">
                      {w.ssid}
                      {w.active && (
                        <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] text-emerald-300">
                          Connected
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-xs text-zinc-300">
                      {w.signal}%
                    </td>
                    <td className="px-3.5 py-2.5 text-xs text-zinc-400">
                      {w.security || "Open"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {editingConn && (
        <Modal
          title={
            <div className="flex items-center gap-2.5">
              <Pencil className="h-4 w-4 text-brand" />
              <span>Edit Connection: {editingConn}</span>
            </div>
          }
          onClose={() => setEditingConn(null)}
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleSaveConnection} className="space-y-4 text-sm">
            {connError && (
              <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-200">
                {connError}
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                IPv4 Configuration
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConnMethod("auto")}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    connMethod === "auto"
                      ? "liquid-btn-primary"
                      : "border-white/15 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
                  }`}
                >
                  Automatic (DHCP)
                </button>
                <button
                  type="button"
                  onClick={() => setConnMethod("manual")}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    connMethod === "manual"
                      ? "liquid-btn-primary"
                      : "border-white/15 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
                  }`}
                >
                  Manual (Static)
                </button>
              </div>
            </div>

            {connMethod === "manual" && (
              <>
                <div>
                  <label className="mb-1 block text-xs text-zinc-300">
                    IPv4 Address / CIDR *
                  </label>
                  <input
                    value={connAddresses}
                    onChange={(e) => setConnAddresses(e.target.value)}
                    placeholder="e.g. 192.168.1.50/24"
                    required
                    className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2 font-mono text-xs text-white outline-none focus:border-white/40"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-300">Gateway</label>
                  <input
                    value={connGateway}
                    onChange={(e) => setConnGateway(e.target.value)}
                    placeholder="e.g. 192.168.1.1"
                    className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2 font-mono text-xs text-white outline-none focus:border-white/40"
                  />
                </div>
              </>
            )}

            <div>
              <label className="mb-1 block text-xs text-zinc-300">
                DNS Servers (comma-separated)
              </label>
              <input
                value={connDNS}
                onChange={(e) => setConnDNS(e.target.value)}
                placeholder="e.g. 1.1.1.1,8.8.8.8"
                className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2 font-mono text-xs text-white outline-none focus:border-white/40"
              />
            </div>

            <div className="flex flex-wrap gap-5 pt-1 text-xs text-zinc-300">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={connAutoconnect}
                  onChange={(e) => setConnAutoconnect(e.target.checked)}
                  className="accent-brand"
                />
                Connect automatically
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={connApplyNow}
                  onChange={(e) => setConnApplyNow(e.target.checked)}
                  className="accent-brand"
                />
                Apply immediately
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => setEditingConn(null)}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingConn}
                className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                {savingConn ? "Saving..." : "Save Connection"}
              </button>
            </div>
          </form>
        </Modal>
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
