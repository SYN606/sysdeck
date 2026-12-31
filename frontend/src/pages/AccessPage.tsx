import { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, RefreshCw, Shield, Trash2, Users } from "lucide-react";
import ConfirmModal from "../components/ConfirmModal";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import Modal from "../components/Modal";
import ToggleSwitch from "../components/ToggleSwitch";
import { isEditableTarget } from "../utils/contextMenu";
import type { UserIdentity } from "../types";

interface SessionEntry {
  user: string;
  tty: string;
  time: string;
  from: string;
}

interface AuthKey {
  type: string;
  preview: string;
  comment: string;
  raw: string;
}

interface SSHDSettings {
  port: string;
  password_authentication: string;
  permit_root_login: string;
  pubkey_authentication: string;
  service_active: boolean;
}

export default function AccessPage({ currentUser }: { currentUser: UserIdentity }) {
  const [sessions, setSessions] = useState<SessionEntry[]>([]);
  const [keys, setKeys] = useState<AuthKey[]>([]);
  const [sshd, setSshd] = useState<SSHDSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [showAddKey, setShowAddKey] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<AuthKey | null>(null);
  const [savingSshd, setSavingSshd] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/ssh/status");
      if (!res.ok) {
        setError((await res.text()) || "Failed to load SSH & access status");
        return;
      }
      const data = await res.json();
      setSessions(data.sessions ?? []);
      setKeys(data.authorized_keys ?? []);
      setSshd(data.sshd ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load SSH status");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleAddKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingKey(true);
    setError("");
    setSuccess("");
    try {
      const res = await fetch("/api/ssh/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: newKey }),
      });
      if (!res.ok) {
        setError((await res.text()) || "Failed to add SSH key");
        return;
      }
      setNewKey("");
      setShowAddKey(false);
      setSuccess("SSH public key added.");
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add SSH key");
    } finally {
      setSavingKey(false);
    }
  };

  const executeRemoveKey = async () => {
    if (!confirmRemove) return;
    setSavingKey(true);
    setError("");
    try {
      const res = await fetch("/api/ssh/keys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw: confirmRemove.raw }),
      });
      if (!res.ok) {
        setError((await res.text()) || "Failed to remove SSH key");
        return;
      }
      setConfirmRemove(null);
      setSuccess("SSH public key removed.");
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove SSH key");
    } finally {
      setSavingKey(false);
    }
  };

  const saveSshdSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sshd) return;
    setSavingSshd(true);
    setError("");
    setSuccess("");
    try {
      const res = await fetch("/api/ssh/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          port: sshd.port,
          password_authentication: sshd.password_authentication,
          permit_root_login: sshd.permit_root_login,
          pubkey_authentication: sshd.pubkey_authentication,
        }),
      });
      if (!res.ok) {
        setError((await res.text()) || "Failed to update SSH daemon settings");
        return;
      }
      setSuccess("SSH daemon settings validated and reloaded.");
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update SSH settings");
    } finally {
      setSavingSshd(false);
    }
  };

  const menuItems: ContextMenuItem[] = [
    { label: "Refresh SSH & Sessions", icon: RefreshCw, onClick: loadStatus },
    { label: "Add SSH Public Key", icon: Plus, onClick: () => setShowAddKey(true), dividerBefore: true },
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
      {error && (
        <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-4 py-2.5 text-sm text-red-200">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-4 py-2.5 text-sm text-emerald-200">
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Active Sessions */}
        <div className="liquid-glass rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Users className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-semibold text-white">Active Login Sessions</h2>
            </div>
            <button
              type="button"
              onClick={loadStatus}
              className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 hover:bg-white/10"
              title="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
          <div className="overflow-auto rounded-xl border border-white/10 bg-black/35">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-3 py-2">User</th>
                  <th className="px-3 py-2">TTY</th>
                  <th className="px-3 py-2">From</th>
                  <th className="px-3 py-2">Login Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] font-mono">
                {sessions.map((s, idx) => (
                  <tr key={`${s.user}-${s.tty}-${idx}`}>
                    <td className="px-3 py-2 text-white">{s.user}</td>
                    <td className="px-3 py-2 text-zinc-300">{s.tty}</td>
                    <td className="px-3 py-2 text-brand">{s.from}</td>
                    <td className="px-3 py-2 text-zinc-400">{s.time}</td>
                  </tr>
                ))}
                {sessions.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center font-sans text-zinc-500">
                      No active terminal sessions.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* SSH Daemon Settings */}
        <div className="liquid-glass rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Shield className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-semibold text-white">SSH Daemon Settings</h2>
            </div>
            {sshd && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  sshd.service_active
                    ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-300"
                    : "border-zinc-500/35 bg-zinc-500/15 text-zinc-400"
                }`}
              >
                {sshd.service_active ? "sshd active" : "sshd inactive"}
              </span>
            )}
          </div>

          {sshd && (
            <form onSubmit={saveSshdSettings} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-zinc-400">SSH Port</label>
                  <input
                    value={sshd.port}
                    disabled={!currentUser.is_admin}
                    onChange={(e) => setSshd({ ...sshd, port: e.target.value })}
                    className="w-full rounded-xl border border-white/15 bg-black/45 px-3 py-2 font-mono text-white outline-none focus:border-brand disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Permit Root Login</label>
                  <select
                    value={sshd.permit_root_login}
                    disabled={!currentUser.is_admin}
                    onChange={(e) => setSshd({ ...sshd, permit_root_login: e.target.value })}
                    className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-white outline-none focus:border-brand disabled:opacity-60"
                  >
                    <option value="prohibit-password">prohibit-password</option>
                    <option value="no">no</option>
                    <option value="yes">yes</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                <div>
                  <div className="font-medium text-white">Password Authentication</div>
                  <div className="text-[11px] text-zinc-400">Allow SSH login with user passwords</div>
                </div>
                <ToggleSwitch
                  checked={sshd.password_authentication === "yes"}
                  disabled={!currentUser.is_admin}
                  onChange={(v) => setSshd({ ...sshd, password_authentication: v ? "yes" : "no" })}
                />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                <div>
                  <div className="font-medium text-white">Public Key Authentication</div>
                  <div className="text-[11px] text-zinc-400">Allow SSH login with authorized keys</div>
                </div>
                <ToggleSwitch
                  checked={sshd.pubkey_authentication === "yes"}
                  disabled={!currentUser.is_admin}
                  onChange={(v) => setSshd({ ...sshd, pubkey_authentication: v ? "yes" : "no" })}
                />
              </div>

              {currentUser.is_admin ? (
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingSshd}
                    className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
                  >
                    {savingSshd ? "Validating & Reloading..." : "Apply & Reload sshd"}
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500">Upgrade to sudo to modify sshd settings.</p>
              )}
            </form>
          )}
        </div>
      </div>

      {/* Authorized Keys */}
      <div className="liquid-glass rounded-2xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-brand" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                Authorized SSH Keys ({currentUser.username})
              </h2>
              <p className="text-xs text-zinc-400">~/.ssh/authorized_keys</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAddKey(true)}
            className="liquid-btn-primary flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            Add Public Key
          </button>
        </div>

        <div className="space-y-2">
          {keys.map((k, idx) => (
            <div
              key={`${k.preview}-${idx}`}
              className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/35 px-4 py-3 text-xs"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="rounded border border-brand/35 bg-brand/15 px-2 py-0.5 font-mono text-[11px] text-brand">
                    {k.type}
                  </span>
                  <span className="font-medium text-white">{k.comment || "No comment"}</span>
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-zinc-400">{k.preview}</div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmRemove(k)}
                className="rounded-lg border border-red-400/25 bg-red-500/15 p-1.5 text-red-300 hover:bg-red-500/25"
                title="Remove key"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {!loading && keys.length === 0 && (
            <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">
              No authorized SSH keys found for {currentUser.username}.
            </div>
          )}
        </div>
      </div>

      {showAddKey && (
        <Modal title="Add SSH Public Key" onClose={() => setShowAddKey(false)}>
          <form onSubmit={handleAddKey} className="space-y-4 text-sm">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Public Key (ssh-ed25519 / ssh-rsa / ecdsa)
              </label>
              <textarea
                rows={4}
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                required
                placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI... user@laptop"
                className="w-full rounded-xl border border-white/15 bg-black/50 p-3 font-mono text-xs text-white outline-none focus:border-brand"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddKey(false)}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingKey}
                className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {savingKey ? "Adding..." : "Add Key"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmRemove && (
        <ConfirmModal
          title="Remove SSH Key?"
          message={`Remove "${confirmRemove.comment || confirmRemove.preview}" from ~/.ssh/authorized_keys?`}
          confirmLabel="Remove"
          loading={savingKey}
          onConfirm={executeRemoveKey}
          onClose={() => setConfirmRemove(null)}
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
