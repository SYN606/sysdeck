import { useState } from "react";
import { Cog } from "lucide-react";
import Modal from "../Modal";
import ToggleSwitch from "../ToggleSwitch";

interface CreateServiceModalProps {
  onCreated: (unitName: string) => void;
  onClose: () => void;
}

export default function CreateServiceModal({ onCreated, onClose }: CreateServiceModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [execStart, setExecStart] = useState("");
  const [workingDirectory, setWorkingDirectory] = useState("");
  const [user, setUser] = useState("");
  const [restart, setRestart] = useState("on-failure");
  const [after, setAfter] = useState("network.target");
  const [environment, setEnvironment] = useState("");
  const [autostart, setAutostart] = useState(true);
  const [startNow, setStartNow] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          exec_start: execStart,
          working_directory: workingDirectory,
          user,
          restart,
          after,
          environment,
          autostart,
          start_now: startNow,
        }),
      });
      if (!res.ok) {
        setError((await res.text()) || "Failed to create service");
        return;
      }
      const data = await res.json();
      onCreated(data.name ?? name);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create service");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-brand/40 bg-brand/15 text-brand">
            <Cog className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-semibold text-white">Create System Service</div>
            <div className="text-xs font-normal text-zinc-400">
              Register a managed background unit in /etc/systemd/system
            </div>
          </div>
        </div>
      }
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-sm">
        {error && (
          <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Service Name *
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. myapp (or myapp.service)"
              required
              autoFocus
              className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 font-mono text-white placeholder-zinc-500 outline-none focus:border-brand/80"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Description
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. My Background API"
              className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 text-white placeholder-zinc-500 outline-none focus:border-brand/80"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            Command (ExecStart) *
          </label>
          <input
            value={execStart}
            onChange={(e) => setExecStart(e.target.value)}
            placeholder="e.g. /usr/local/bin/myapp --port 8080"
            required
            className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 font-mono text-white placeholder-zinc-500 outline-none focus:border-brand/80"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Working Directory
            </label>
            <input
              value={workingDirectory}
              onChange={(e) => setWorkingDirectory(e.target.value)}
              placeholder="e.g. /opt/myapp"
              className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 font-mono text-white placeholder-zinc-500 outline-none focus:border-brand/80"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Run As User
            </label>
            <input
              value={user}
              onChange={(e) => setUser(e.target.value)}
              placeholder="Default (root)"
              className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 font-mono text-white placeholder-zinc-500 outline-none focus:border-brand/80"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Restart Policy
            </label>
            <select
              value={restart}
              onChange={(e) => setRestart(e.target.value)}
              className="w-full rounded-xl border border-white/20 bg-[#0d0d11] px-3.5 py-2.5 text-white outline-none focus:border-brand/80"
            >
              <option value="on-failure">on-failure</option>
              <option value="always">always</option>
              <option value="no">no</option>
              <option value="on-abnormal">on-abnormal</option>
              <option value="on-abort">on-abort</option>
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Start After
            </label>
            <input
              value={after}
              onChange={(e) => setAfter(e.target.value)}
              placeholder="network.target"
              className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 font-mono text-white placeholder-zinc-500 outline-none focus:border-brand/80"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            Environment Variables (one KEY=VALUE per line)
          </label>
          <textarea
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
            rows={2}
            placeholder={"PORT=8080\nNODE_ENV=production"}
            className="w-full resize-none rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/80"
          />
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-1">
          <ToggleSwitch checked={autostart} onChange={setAutostart} label="Enable on boot (autostart)" />
          <ToggleSwitch checked={startNow} onChange={setStartNow} label="Start service immediately" />
        </div>

        <div className="flex justify-end gap-2.5 border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/15 bg-white/[0.05] px-5 py-2.5 text-xs font-medium text-zinc-300 transition hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="liquid-btn-primary rounded-xl px-5 py-2.5 text-xs font-semibold transition disabled:opacity-60"
          >
            {submitting ? "Creating..." : "Create Service"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
