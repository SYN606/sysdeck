import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Code2, Cog, FolderSearch } from "lucide-react";
import Modal from "../Modal";
import ToggleSwitch from "../ToggleSwitch";
import type { FileEntry, SystemUser } from "../../types";

const PathBrowseModal = lazy(() => import("./PathBrowseModal"));

interface CreateServiceModalProps {
  existingServices: string[];
  editUnitName?: string;
  editAutostart?: boolean;
  onSaved: (unitName: string) => void;
  onClose: () => void;
}

const TEMPLATES = [
  {
    id: "go",
    label: "Go Binary",
    exec_start: "/usr/local/bin/myapp --listen :8080",
    restart: "on-failure",
    after: "network.target",
  },
  {
    id: "bun",
    label: "Bun / Node App",
    exec_start: "/usr/bin/env bun run start",
    restart: "always",
    after: "network-online.target",
  },
  {
    id: "python",
    label: "Python / Uvicorn",
    exec_start: "/usr/bin/python3 -m uvicorn main:app --host 0.0.0.0 --port 8000",
    restart: "on-failure",
    after: "network.target",
  },
  {
    id: "script",
    label: "Custom Script",
    exec_start: "/bin/bash /opt/scripts/run.sh",
    restart: "on-failure",
    after: "network.target",
  },
];

const BASE_TARGETS = ["network.target", "network-online.target", "multi-user.target"];

export default function CreateServiceModal({
  existingServices,
  editUnitName,
  editAutostart = true,
  onSaved,
  onClose,
}: CreateServiceModalProps) {
  const isEdit = Boolean(editUnitName);

  const [name, setName] = useState(editUnitName ?? "");
  const [description, setDescription] = useState("");
  const [execStart, setExecStart] = useState("");
  const [workingDirectory, setWorkingDirectory] = useState("");
  const [user, setUser] = useState("");
  const [restart, setRestart] = useState("on-failure");
  const [after, setAfter] = useState("network.target");
  const [environment, setEnvironment] = useState("");
  const [autostart, setAutostart] = useState(editAutostart);
  const [startNow, setStartNow] = useState(true);
  const [showPreview, setShowPreview] = useState(false);

  const [systemUsers, setSystemUsers] = useState<SystemUser[]>([]);
  const [dirSuggestions, setDirSuggestions] = useState<string[]>([]);
  const [execSuggestions, setExecSuggestions] = useState<string[]>([]);
  const [browseMode, setBrowseMode] = useState<"dir" | "file" | null>(null);
  const dirCacheRef = useRef<Map<string, FileEntry[]>>(new Map());

  const [validation, setValidation] = useState<{
    name_exists: boolean;
    dir_exists: boolean;
    exec_valid: boolean;
    exec_message: string;
  } | null>(null);

  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Load real system users for Run As User dropdown
  useEffect(() => {
    fetch("/api/system/users-groups")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.users) setSystemUsers(d.users);
      })
      .catch(() => {});
  }, []);

  // Load existing unit fields in Edit mode
  useEffect(() => {
    if (!editUnitName) return;
    fetch(`/api/services/unit?name=${encodeURIComponent(editUnitName)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setDescription(d.description ?? "");
        setExecStart(d.exec_start ?? "");
        setWorkingDirectory(d.working_directory ?? "");
        setUser(d.user ?? "");
        setRestart(d.restart || "on-failure");
        setAfter(d.after || "network.target");
        setEnvironment(d.environment ?? "");
      })
      .catch(() => {});
  }, [editUnitName]);

  // Folder path autocomplete for Working Directory (cached + abortable)
  useEffect(() => {
    const val = workingDirectory.trim();
    if (!val.startsWith("/")) {
      setDirSuggestions([]);
      return;
    }
    const lastSlash = val.lastIndexOf("/");
    const parentDir = lastSlash === 0 ? "/" : val.slice(0, lastSlash);
    const prefix = val.slice(lastSlash + 1).toLowerCase();

    const cached = dirCacheRef.current.get(parentDir);
    if (cached) {
      setDirSuggestions(
        cached
          .filter((e) => e.is_dir && e.name.toLowerCase().startsWith(prefix) && e.path !== val)
          .slice(0, 6)
          .map((e) => e.path)
      );
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/files?path=${encodeURIComponent(parentDir)}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        const list = (data.entries ?? []) as FileEntry[];
        dirCacheRef.current.set(parentDir, list);
        setDirSuggestions(
          list
            .filter((e) => e.is_dir && e.name.toLowerCase().startsWith(prefix) && e.path !== val)
            .slice(0, 6)
            .map((e) => e.path)
        );
      } catch {
        // Aborted or unavailable
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [workingDirectory]);

  // Executable suggestions from WorkingDirectory or typed directory (cached + abortable)
  useEffect(() => {
    const cmd = execStart.trim();
    const firstToken = cmd.split(/\s+/)[0] ?? "";
    const targetDir = firstToken.startsWith("/")
      ? firstToken.slice(0, firstToken.lastIndexOf("/")) || "/"
      : workingDirectory.trim().startsWith("/")
      ? workingDirectory.trim()
      : "/usr/local/bin";
    const prefix = firstToken.startsWith("/")
      ? firstToken.slice(firstToken.lastIndexOf("/") + 1).toLowerCase()
      : firstToken.toLowerCase();

    const cached = dirCacheRef.current.get(targetDir);
    if (cached) {
      setExecSuggestions(
        cached
          .filter((e) => !e.is_dir && (!prefix || e.name.toLowerCase().startsWith(prefix)))
          .slice(0, 6)
          .map((e) => e.path)
      );
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/files?path=${encodeURIComponent(targetDir)}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        const list = (data.entries ?? []) as FileEntry[];
        dirCacheRef.current.set(targetDir, list);
        setExecSuggestions(
          list
            .filter((e) => !e.is_dir && (!prefix || e.name.toLowerCase().startsWith(prefix)))
            .slice(0, 6)
            .map((e) => e.path)
        );
      } catch {
        // Aborted or unavailable
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [execStart, workingDirectory]);

  // Instant pre-flight validation (abortable)
  useEffect(() => {
    if (!name.trim() && !workingDirectory.trim() && !execStart.trim()) {
      setValidation(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/services/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            name: isEdit ? "" : name,
            working_directory: workingDirectory,
            exec_start: execStart,
          }),
        });
        if (res.ok) {
          setValidation(await res.json());
        }
      } catch {
        // Aborted or transient validation error
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [name, workingDirectory, execStart, isEdit]);

  const afterSuggestions = useMemo(() => {
    const commonServices = existingServices.filter((s) =>
      /^(docker|postgresql|mysql|mariadb|redis|mongod|nginx|caddy|traefik)\.service$/i.test(s)
    );
    return Array.from(new Set([...BASE_TARGETS, ...commonServices])).slice(0, 7);
  }, [existingServices]);

  const unitPreview = useMemo(() => {
    const cleanName = (name.trim() || "myapp").replace(/\.service$/, "");
    const lines = [
      "[Unit]",
      `Description=${description.trim() || `${cleanName} service`}`,
      `After=${after.trim() || "network.target"}`,
      "",
      "[Service]",
      "Type=simple",
    ];
    if (user.trim()) lines.push(`User=${user.trim()}`);
    if (workingDirectory.trim()) lines.push(`WorkingDirectory=${workingDirectory.trim()}`);
    for (const rawLine of environment.split("\n")) {
      const kv = rawLine.trim();
      if (kv && kv.includes("=")) {
        lines.push(`Environment="${kv.replace(/"/g, '\\"')}"`);
      }
    }
    lines.push(`ExecStart=${execStart.trim() || "/usr/local/bin/myapp"}`);
    lines.push(`Restart=${restart}`);
    lines.push("RestartSec=3");
    lines.push("");
    lines.push("[Install]");
    lines.push("WantedBy=multi-user.target");
    return lines.join("\n");
  }, [name, description, after, user, workingDirectory, environment, execStart, restart]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/services", {
        method: isEdit ? "PUT" : "POST",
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
        setError((await res.text()) || `Failed to ${isEdit ? "update" : "create"} service`);
        return;
      }
      const data = await res.json();
      onSaved(data.name ?? name);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save service");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Modal
        title={
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-brand/40 bg-brand/15 text-brand">
              <Cog className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-semibold text-white">
                {isEdit ? `Edit Service: ${editUnitName}` : "Create System Service"}
              </div>
              <div className="text-xs font-normal text-zinc-400">
                Managed systemd unit in /etc/systemd/system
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

          {/* One-Click Templates */}
          {!isEdit && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-medium text-zinc-400">Templates:</span>
              {TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setExecStart(tpl.exec_start);
                    setRestart(tpl.restart);
                    setAfter(tpl.after);
                  }}
                  className="rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-xs text-zinc-200 transition hover:border-brand/50 hover:bg-brand/15 hover:text-white"
                >
                  {tpl.label}
                </button>
              ))}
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
                disabled={isEdit}
                autoFocus={!isEdit}
                className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 font-mono text-white placeholder-zinc-500 outline-none focus:border-brand/80 disabled:opacity-60"
              />
              {!isEdit && validation?.name_exists && (
                <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-300">
                  <AlertTriangle className="h-3 w-3" />
                  A service with this name already exists.
                </p>
              )}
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

          {/* Working Directory with Autocomplete + Browse */}
          <div className="relative">
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Working Directory
            </label>
            <div className="flex gap-2">
              <input
                value={workingDirectory}
                onChange={(e) => setWorkingDirectory(e.target.value)}
                placeholder="e.g. /opt/myapp"
                className="min-w-0 flex-1 rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 font-mono text-white placeholder-zinc-500 outline-none focus:border-brand/80"
              />
              <button
                type="button"
                onClick={() => setBrowseMode("dir")}
                className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/15"
              >
                <FolderSearch className="h-4 w-4 text-brand" />
                Browse
              </button>
            </div>
            {dirSuggestions.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1.5">
                {dirSuggestions.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setWorkingDirectory(d)}
                    className="rounded-lg border border-white/10 bg-black/50 px-2 py-0.5 font-mono text-[11px] text-zinc-300 hover:border-brand/50 hover:text-white"
                  >
                    {d}
                  </button>
                ))}
              </div>
            )}
            {workingDirectory.trim() && validation && !validation.dir_exists && (
              <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                Directory does not exist on disk yet.
              </p>
            )}
          </div>

          {/* ExecStart with Suggestions + Browse + Validation */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Command (ExecStart) *
            </label>
            <div className="flex gap-2">
              <input
                value={execStart}
                onChange={(e) => setExecStart(e.target.value)}
                placeholder="e.g. /usr/local/bin/myapp --port 8080"
                required
                className="min-w-0 flex-1 rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 font-mono text-white placeholder-zinc-500 outline-none focus:border-brand/80"
              />
              <button
                type="button"
                onClick={() => setBrowseMode("file")}
                className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/15"
              >
                <FolderSearch className="h-4 w-4 text-brand" />
                Browse
              </button>
            </div>
            {execSuggestions.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1.5">
                {execSuggestions.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setExecStart(f)}
                    className="rounded-lg border border-white/10 bg-black/50 px-2 py-0.5 font-mono text-[11px] text-zinc-300 hover:border-brand/50 hover:text-white"
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}
            {execStart.trim() && validation && (
              validation.exec_valid ? (
                <p className="mt-1 flex items-center gap-1 text-[11px] text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Executable verified
                </p>
              ) : (
                <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-300">
                  <AlertTriangle className="h-3 w-3" />
                  {validation.exec_message}
                </p>
              )
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Real System User Picker */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Run As User
              </label>
              <select
                value={user}
                onChange={(e) => setUser(e.target.value)}
                className="w-full rounded-xl border border-white/20 bg-[#0d0d11] px-3.5 py-2.5 text-white outline-none focus:border-brand/80"
              >
                <option value="">Default (root)</option>
                {systemUsers.map((u) => (
                  <option key={u.username} value={u.username}>
                    {u.username} (UID {u.uid})
                  </option>
                ))}
              </select>
            </div>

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
          </div>

          {/* Start After with Quick Chips */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Start After
            </label>
            <input
              value={after}
              onChange={(e) => setAfter(e.target.value)}
              placeholder="network.target"
              className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2 font-mono text-white placeholder-zinc-500 outline-none focus:border-brand/80"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {afterSuggestions.map((target) => (
                <button
                  key={target}
                  type="button"
                  onClick={() => setAfter(target)}
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition ${
                    after === target
                      ? "border-brand/50 bg-brand/15 text-brand"
                      : "border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {target}
                </button>
              ))}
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

          {/* Live Unit Preview Toggle */}
          <div>
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
            >
              <Code2 className="h-3.5 w-3.5" />
              {showPreview ? "Hide .service unit preview" : "Preview generated .service unit"}
            </button>
            {showPreview && (
              <pre className="mt-2 max-h-44 overflow-auto rounded-xl border border-white/10 bg-black/60 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
                {unitPreview}
              </pre>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <ToggleSwitch checked={autostart} onChange={setAutostart} label="Enable on boot (autostart)" />
            <ToggleSwitch
              checked={startNow}
              onChange={setStartNow}
              label={isEdit ? "Restart service after saving" : "Start service immediately"}
            />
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
              {submitting ? "Saving..." : isEdit ? "Save Changes" : "Create Service"}
            </button>
          </div>
        </form>
      </Modal>

      {browseMode && (
        <Suspense fallback={null}>
          <PathBrowseModal
            mode={browseMode}
            initialPath={workingDirectory.trim().startsWith("/") ? workingDirectory.trim() : "/"}
            onSelect={(selected) => {
              if (browseMode === "dir") setWorkingDirectory(selected);
              else setExecStart(selected);
            }}
            onClose={() => setBrowseMode(null)}
          />
        </Suspense>
      )}
    </>
  );
}
