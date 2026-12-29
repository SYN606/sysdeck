import { useState } from "react";
import { AlertCircle, Network } from "lucide-react";
import CommandBox from "../CommandBox";
import Modal from "../Modal";

interface BondTeamModalProps {
  kind: "bond" | "team";
  teamdAvailable: boolean;
  availableInterfaces: string[];
  onCreated: () => void;
  onClose: () => void;
}

const BOND_MODES = [
  { id: "active-backup", label: "Active-Backup (Failover)" },
  { id: "802.3ad", label: "802.3ad (LACP)" },
  { id: "balance-rr", label: "Round-Robin (balance-rr)" },
  { id: "balance-tlb", label: "Adaptive Transmit (balance-tlb)" },
  { id: "balance-alb", label: "Adaptive Load Balancing (balance-alb)" },
  { id: "balance-xor", label: "XOR (balance-xor)" },
  { id: "broadcast", label: "Broadcast" },
];

const TEAM_RUNNERS = [
  { id: "activebackup", label: "Active-Backup (Failover)" },
  { id: "lacp", label: "LACP (802.3ad)" },
  { id: "roundrobin", label: "Round-Robin" },
  { id: "loadbalance", label: "Load Balance" },
  { id: "broadcast", label: "Broadcast" },
];

export default function BondTeamModal({
  kind,
  teamdAvailable,
  availableInterfaces,
  onCreated,
  onClose,
}: BondTeamModalProps) {
  const [name, setName] = useState(kind === "bond" ? "bond0" : "team0");
  const [mode, setMode] = useState(kind === "bond" ? "active-backup" : "activebackup");
  const [miimon, setMiimon] = useState("100");
  const [primary, setPrimary] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const toggleIface = (iface: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(iface)) next.delete(iface);
      else next.add(iface);
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const endpoint = kind === "bond" ? "/api/network/bond" : "/api/network/team";
      const payload =
        kind === "bond"
          ? {
              name,
              mode,
              primary,
              miimon: Number(miimon) || 100,
              interfaces: Array.from(selected),
            }
          : {
              name,
              runner: mode,
              interfaces: Array.from(selected),
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        setError((await res.text()) || `Failed to create ${kind}`);
        return;
      }
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to create ${kind}`);
    } finally {
      setSubmitting(false);
    }
  };

  const installTeamdCmd = "sudo apt install -y teamd   # or: sudo dnf install -y teamd";

  return (
    <Modal
      title={
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-brand/40 bg-brand/15 text-brand">
            <Network className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-semibold text-white">
              {kind === "bond" ? "Create NIC Bond" : "Create NIC Team (teamd)"}
            </div>
            <div className="text-xs font-normal text-zinc-400">
              {kind === "bond"
                ? "Aggregate interfaces for failover or higher throughput"
                : "Optional NetworkManager teaming backed by teamd"}
            </div>
          </div>
        </div>
      }
      onClose={onClose}
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-sm">
        {kind === "team" && !teamdAvailable && (
          <div className="space-y-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Optional: teamd is not installed on this system.</span>
            </div>
            <CommandBox
              label="Install teamd to enable NIC teaming"
              cmd={installTeamdCmd}
              copied={copied}
              onCopy={() => {
                navigator.clipboard?.writeText(installTeamdCmd);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            />
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Interface Name *
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={kind === "bond" ? "bond0" : "team0"}
              required
              className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 font-mono text-white outline-none focus:border-brand/80"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              {kind === "bond" ? "Bond Mode" : "Team Runner"}
            </label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="w-full rounded-xl border border-white/20 bg-[#0d0d11] px-3 py-2.5 text-white outline-none focus:border-brand/80"
            >
              {(kind === "bond" ? BOND_MODES : TEAM_RUNNERS).map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {kind === "bond" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Link Monitoring (miimon ms)
              </label>
              <input
                type="number"
                min={10}
                max={10000}
                value={miimon}
                onChange={(e) => setMiimon(e.target.value)}
                className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2 font-mono text-white outline-none focus:border-brand/80"
              />
            </div>
            {mode === "active-backup" && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Primary Interface (optional)
                </label>
                <select
                  value={primary}
                  onChange={(e) => setPrimary(e.target.value)}
                  className="w-full rounded-xl border border-white/20 bg-[#0d0d11] px-3 py-2 text-white outline-none focus:border-brand/80"
                >
                  <option value="">Automatic</option>
                  {Array.from(selected).map((iface) => (
                    <option key={iface} value={iface}>
                      {iface}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            Member Interfaces *
          </label>
          {availableInterfaces.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs text-zinc-500">
              No physical interfaces detected.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-black/40 p-2.5 sm:grid-cols-3">
              {availableInterfaces.map((iface) => {
                const checked = selected.has(iface);
                return (
                  <label
                    key={iface}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                      checked
                        ? "border-brand/50 bg-brand/15 text-white"
                        : "border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/10"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleIface(iface)}
                      className="accent-brand"
                    />
                    <span className="truncate font-mono">{iface}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2.5 border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || selected.size === 0 || (kind === "team" && !teamdAvailable)}
            className="liquid-btn-primary rounded-xl px-5 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {submitting ? "Creating..." : kind === "bond" ? "Create Bond" : "Create Team"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
