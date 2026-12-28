import { useMemo, useState } from "react";
import { ChevronDown, Eye, EyeOff, Lock, User, UserPlus, X } from "lucide-react";
import Modal from "../Modal";
import ToggleSwitch from "../ToggleSwitch";
import PrimaryGroupPicker from "./PrimaryGroupPicker";
import type { SystemGroup } from "../../types";

interface CreateUserModalProps {
  groups: SystemGroup[];
  shells: string[];
  pinnedGroups: string[];
  onCreated: () => void;
  onClose: () => void;
}

export default function CreateUserModal({
  groups,
  shells,
  pinnedGroups,
  onCreated,
  onClose,
}: CreateUserModalProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [shell, setShell] = useState(
    () => (shells.includes("/bin/bash") ? "/bin/bash" : shells[0] ?? "")
  );
  const [homeDir, setHomeDir] = useState("");
  const [comment, setComment] = useState("");
  const [primaryGroup, setPrimaryGroup] = useState("");
  const [createPersonalGroup, setCreatePersonalGroup] = useState(true);
  const [selectedExtraGroups, setSelectedExtraGroups] = useState<Set<string>>(new Set());
  const [groupFilter, setGroupFilter] = useState("");
  const [createHome, setCreateHome] = useState(true);
  const [showPrimaryPicker, setShowPrimaryPicker] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const toggleExtraGroup = (groupName: string) => {
    setSelectedExtraGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupName)) next.delete(groupName);
      else next.add(groupName);
      return next;
    });
  };

  const filteredGroups = useMemo(() => {
    const q = groupFilter.trim().toLowerCase();
    const sorted = [...groups].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return sorted;
    return sorted.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, groupFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/system/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          password,
          shell,
          home_dir: homeDir || undefined,
          comment,
          primary_group: primaryGroup,
          groups: Array.from(selectedExtraGroups),
          create_home: createHome,
          no_user_group: !primaryGroup && !createPersonalGroup,
        }),
      });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create user");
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
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-semibold text-white">Create Linux User</div>
              <div className="text-xs font-normal text-zinc-400">
                Configure account credentials, shell, and group access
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
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">Username *</label>
              <div className="relative">
                <User className="pointer-events-none absolute top-3 left-3.5 z-10 h-4 w-4 text-zinc-400" />
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. john"
                  required
                  autoFocus
                  className="w-full rounded-xl border border-white/20 bg-white/[0.06] py-2.5 pr-3.5 pl-10 text-white placeholder-zinc-500 outline-none transition focus:border-brand/80 focus:ring-2 focus:ring-brand/20"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-3 left-3.5 z-10 h-4 w-4 text-zinc-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl border border-white/20 bg-white/[0.06] py-2.5 pr-10 pl-10 text-white placeholder-zinc-500 outline-none transition focus:border-brand/80 focus:ring-2 focus:ring-brand/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute top-2.5 right-3 z-10 rounded p-0.5 text-zinc-400 hover:text-white"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">Login Shell</label>
              <select
                value={shell}
                onChange={(e) => setShell(e.target.value)}
                className="w-full rounded-xl border border-white/20 bg-[#0d0d11] px-3.5 py-2.5 text-white outline-none focus:border-brand/80"
              >
                {shells.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Home Directory
              </label>
              <input
                value={homeDir}
                onChange={(e) => setHomeDir(e.target.value)}
                placeholder={username ? `/home/${username}` : "/home/username"}
                className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 text-white placeholder-zinc-500 outline-none focus:border-brand/80"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Primary Group
              </label>
              <button
                type="button"
                onClick={() => setShowPrimaryPicker(true)}
                className="flex w-full items-center justify-between rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 text-sm text-white transition hover:border-brand/80"
              >
                <span className="truncate">
                  {primaryGroup ||
                    (createPersonalGroup
                      ? "Auto (create personal group)"
                      : "Default (system users group)")}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />
              </button>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Full Name / Comment
              </label>
              <input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 text-white placeholder-zinc-500 outline-none focus:border-brand/80"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-300">Supplementary Groups</span>
              <input
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                placeholder="Filter groups..."
                className="w-44 rounded-lg border border-white/15 bg-black/50 px-2.5 py-1 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/70"
              />
            </div>

            {pinnedGroups.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] text-zinc-400">Quick Roles:</span>
                {pinnedGroups.map((gName) => {
                  const active = selectedExtraGroups.has(gName);
                  return (
                    <button
                      key={gName}
                      type="button"
                      onClick={() => toggleExtraGroup(gName)}
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${
                        active
                          ? "liquid-btn-primary"
                          : "border-white/15 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
                      }`}
                    >
                      {active ? "✓ " : "+ "}
                      {gName}
                    </button>
                  );
                })}
              </div>
            )}

            {selectedExtraGroups.size > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {Array.from(selectedExtraGroups).map((gName) => (
                  <span
                    key={gName}
                    className="inline-flex items-center gap-1 rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-xs text-white"
                  >
                    {gName}
                    <button
                      type="button"
                      onClick={() => toggleExtraGroup(gName)}
                      className="text-zinc-400 hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="grid max-h-32 grid-cols-2 gap-1.5 overflow-y-auto rounded-xl border border-white/10 bg-black/40 p-2.5 sm:grid-cols-3">
              {filteredGroups.map((g) => {
                const checked = selectedExtraGroups.has(g.name);
                return (
                  <label
                    key={g.name}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                      checked
                        ? "border-white/40 bg-white/15 text-white"
                        : "border-white/5 bg-white/[0.02] text-zinc-300 hover:bg-white/[0.07]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleExtraGroup(g.name)}
                      className="accent-brand"
                    />
                    <span className="truncate">{g.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <ToggleSwitch
              checked={createHome}
              onChange={setCreateHome}
              label="Create home directory"
            />
            {!primaryGroup && (
              <ToggleSwitch
                checked={createPersonalGroup}
                onChange={setCreatePersonalGroup}
                label="Create personal primary group"
              />
            )}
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
              {submitting ? "Creating..." : "Create User"}
            </button>
          </div>
        </form>
      </Modal>

      {showPrimaryPicker && (
        <PrimaryGroupPicker
          groups={groups}
          selected={primaryGroup}
          allowAutoDefault
          onSelect={setPrimaryGroup}
          onClose={() => setShowPrimaryPicker(false)}
        />
      )}
    </>
  );
}
