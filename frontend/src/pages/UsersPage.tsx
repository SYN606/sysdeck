import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Search, Shield, Trash2, UserPlus, Users } from "lucide-react";
import Modal from "../components/Modal";
import type { SystemGroup, SystemUser, UserIdentity } from "../types";

interface UsersPageProps {
  currentUser: UserIdentity;
}

export default function UsersPage({ currentUser }: UsersPageProps) {
  const [tab, setTab] = useState<"users" | "groups">("users");
  const [users, setUsers] = useState<SystemUser[]>([]);
  const [groups, setGroups] = useState<SystemGroup[]>([]);
  const [shells, setShells] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [showSystem, setShowSystem] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Add User Modal state
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newShell, setNewShell] = useState("");
  const [newHome, setNewHome] = useState("");
  const [newComment, setNewComment] = useState("");
  const [newPrimaryGroup, setNewPrimaryGroup] = useState("");
  const [selectedExtraGroups, setSelectedExtraGroups] = useState<Set<string>>(new Set());
  const [groupFilter, setGroupFilter] = useState("");
  const [createHome, setCreateHome] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Add Group Modal state
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupGID, setNewGroupGID] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/system/users-groups");
      if (res.ok) {
        const d = await res.json();
        setUsers(d.users ?? []);
        setGroups(d.groups ?? []);
        const sysShells: string[] = d.shells ?? [];
        setShells(sysShells);
        if (sysShells.length > 0 && !newShell) {
          setNewShell(sysShells.includes("/bin/bash") ? "/bin/bash" : sysShells[0]);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/system/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          password: newPassword,
          shell: newShell,
          home_dir: newHome || undefined,
          comment: newComment,
          primary_group: newPrimaryGroup,
          groups: Array.from(selectedExtraGroups),
          create_home: createHome,
        }),
      });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      setShowAddUser(false);
      setNewUsername("");
      setNewPassword("");
      setNewHome("");
      setNewComment("");
      setNewPrimaryGroup("");
      setSelectedExtraGroups(new Set());
      setGroupFilter("");
      loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUser = async (username: string) => {
    if (!window.confirm(`Delete user "${username}"?`)) return;
    const removeHome = window.confirm(
      `Also remove home directory for "${username}"?`
    );
    setError("");
    const res = await fetch(
      `/api/system/users?username=${encodeURIComponent(username)}&remove_home=${removeHome}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      setError(await res.text());
      return;
    }
    loadData();
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/system/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newGroupName, gid: newGroupGID }),
      });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      setShowAddGroup(false);
      setNewGroupName("");
      setNewGroupGID("");
      loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteGroup = async (name: string) => {
    if (!window.confirm(`Delete group "${name}"?`)) return;
    setError("");
    const res = await fetch(
      `/api/system/groups?name=${encodeURIComponent(name)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      setError(await res.text());
      return;
    }
    loadData();
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (!showSystem && u.is_system) return false;
      if (!q) return true;
      return (
        (u.username ?? "").toLowerCase().includes(q) ||
        (u.home_dir ?? "").toLowerCase().includes(q) ||
        (u.shell ?? "").toLowerCase().includes(q)
      );
    });
  }, [users, search, showSystem]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        (g.name ?? "").toLowerCase().includes(q) ||
        (g.members ?? []).some((m) => m.toLowerCase().includes(q))
    );
  }, [groups, search]);

  const toggleExtraGroup = (groupName: string) => {
    setSelectedExtraGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupName)) next.delete(groupName);
      else next.add(groupName);
      return next;
    });
  };

  const modalGroups = useMemo(() => {
    const q = groupFilter.trim().toLowerCase();
    const sorted = [...groups].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return sorted;
    return sorted.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, groupFilter]);

  return (
    <div className="liquid-glass flex h-[calc(100vh-6.25rem)] flex-col overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab("users")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              tab === "users"
                ? "bg-white text-black"
                : "border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
            }`}
          >
            <Users className="h-4 w-4" />
            Users ({filteredUsers.length})
          </button>
          <button
            onClick={() => setTab("groups")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              tab === "groups"
                ? "bg-white text-black"
                : "border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
            }`}
          >
            <Shield className="h-4 w-4" />
            Groups ({filteredGroups.length})
          </button>
        </div>

        <div className="flex items-center gap-3">
          {tab === "users" && (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={showSystem}
                onChange={(e) => setShowSystem(e.target.checked)}
                className="accent-white"
              />
              Show system accounts
            </label>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter..."
              className="w-44 rounded-lg border border-white/10 bg-black/40 py-1.5 pr-3 pl-8 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/35"
            />
          </div>

          {currentUser.is_admin && (
            tab === "users" ? (
              <button
                onClick={() => {
                  setError("");
                  setShowAddUser(true);
                }}
                className="liquid-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold"
              >
                <UserPlus className="h-4 w-4" />
                Add User
              </button>
            ) : (
              <button
                onClick={() => {
                  setError("");
                  setShowAddGroup(true);
                }}
                className="liquid-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold"
              >
                <Plus className="h-4 w-4" />
                Add Group
              </button>
            )
          )}
        </div>
      </div>

      {!currentUser.is_admin && (
        <div className="border-b border-white/10 bg-white/[0.02] px-4 py-2 text-xs text-zinc-400">
          Read-only view. Click <strong className="text-zinc-200">Limited Access · Upgrade to sudo</strong> in the top bar to add or delete users and groups.
        </div>
      )}

      {error && (
        <div className="border-b border-red-400/25 bg-red-500/10 px-4 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto p-2">
        {loading ? (
          <div className="p-4 text-sm text-zinc-400">Loading users and groups...</div>
        ) : tab === "users" ? (
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                <th className="px-3.5 py-2.5 font-medium">Username</th>
                <th className="px-3.5 py-2.5 font-medium">UID / GID</th>
                <th className="px-3.5 py-2.5 font-medium">Home Directory</th>
                <th className="px-3.5 py-2.5 font-medium">Shell</th>
                {currentUser.is_admin && (
                  <th className="px-3.5 py-2.5 text-right font-medium">Actions</th>
                )}
              </tr>
            </thead>
            <tbody>
              {filteredUsers.map((u) => (
                <tr
                  key={`${u.username}-${u.uid}`}
                  className="border-b border-white/[0.05] hover:bg-white/[0.05]"
                >
                  <td className="px-3.5 py-2.5 font-medium text-white">
                    {u.username}
                    {u.uid === 0 && (
                      <span className="ml-2 rounded border border-white/20 bg-white/10 px-1.5 py-0.5 text-[11px] text-zinc-200">
                        root
                      </span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[13px] text-zinc-400">
                    {u.uid} : {u.gid}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[13px] text-zinc-300">
                    {u.home_dir}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[13px] text-zinc-400">
                    {u.shell}
                  </td>
                  {currentUser.is_admin && (
                    <td className="px-3.5 py-2.5 text-right">
                      {u.uid !== 0 && u.username !== currentUser.username && (
                        <button
                          onClick={() => handleDeleteUser(u.username)}
                          title="Delete user"
                          className="rounded p-1 text-zinc-400 hover:bg-red-500/20 hover:text-red-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                <th className="px-3.5 py-2.5 font-medium">Group Name</th>
                <th className="px-3.5 py-2.5 font-medium">GID</th>
                <th className="px-3.5 py-2.5 font-medium">Members</th>
                {currentUser.is_admin && (
                  <th className="px-3.5 py-2.5 text-right font-medium">Actions</th>
                )}
              </tr>
            </thead>
            <tbody>
              {filteredGroups.map((g) => (
                <tr
                  key={`${g.name}-${g.gid}`}
                  className="border-b border-white/[0.05] hover:bg-white/[0.05]"
                >
                  <td className="px-3.5 py-2.5 font-medium text-white">{g.name}</td>
                  <td className="px-3.5 py-2.5 font-mono text-[13px] text-zinc-400">
                    {g.gid}
                  </td>
                  <td className="px-3.5 py-2.5 text-zinc-300">
                    {g.members && g.members.length > 0 ? g.members.join(", ") : "—"}
                  </td>
                  {currentUser.is_admin && (
                    <td className="px-3.5 py-2.5 text-right">
                      {g.name !== "root" && g.name !== "sudo" && (
                        <button
                          onClick={() => handleDeleteGroup(g.name)}
                          title="Delete group"
                          className="rounded p-1 text-zinc-400 hover:bg-red-500/20 hover:text-red-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Add User Modal */}
      {showAddUser && (
        <Modal
          title={
            <>
              <UserPlus className="h-5 w-5 text-white" />
              <span>Create Linux User</span>
            </>
          }
          onClose={() => setShowAddUser(false)}
          maxWidthClass="max-w-2xl"
        >
          <form onSubmit={handleCreateUser} className="space-y-4 text-sm">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Username *
                </label>
                <input
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="e.g. devops"
                  required
                  autoFocus
                  className="w-full rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-white outline-none focus:border-white/40"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Password
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-white outline-none focus:border-white/40"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Login Shell (from /etc/shells)
                </label>
                <select
                  value={newShell}
                  onChange={(e) => setNewShell(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#0a0a0d] px-3.5 py-2.5 text-white outline-none focus:border-white/40"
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
                  value={newHome}
                  onChange={(e) => setNewHome(e.target.value)}
                  placeholder={newUsername ? `/home/${newUsername}` : "/home/username"}
                  className="w-full rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-white outline-none focus:border-white/40"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Primary Group
                </label>
                <select
                  value={newPrimaryGroup}
                  onChange={(e) => setNewPrimaryGroup(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#0a0a0d] px-3.5 py-2.5 text-white outline-none focus:border-white/40"
                >
                  <option value="">Default (create user group)</option>
                  {groups.map((g) => (
                    <option key={g.name} value={g.name}>
                      {g.name} (GID {g.gid})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Full Name / Comment
                </label>
                <input
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-white outline-none focus:border-white/40"
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-zinc-300">
                  Supplementary Groups ({selectedExtraGroups.size} selected)
                </label>
                <input
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                  placeholder="Filter groups..."
                  className="w-44 rounded-lg border border-white/15 bg-black/50 px-2.5 py-1 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/35"
                />
              </div>
              <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto rounded-xl border border-white/10 bg-black/40 p-2.5 sm:grid-cols-3">
                {modalGroups.map((g) => {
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
                        className="accent-white"
                      />
                      <span className="truncate">{g.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={createHome}
                onChange={(e) => setCreateHome(e.target.checked)}
                className="accent-white"
              />
              Create home directory (-m)
            </label>

            <div className="flex justify-end gap-2.5 border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => setShowAddUser(false)}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-5 py-2.5 text-sm font-medium text-zinc-300 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="liquid-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-60"
              >
                {submitting ? "Creating..." : "Create User"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Add Group Modal */}
      {showAddGroup && (
        <Modal
          title={
            <>
              <Shield className="h-5 w-5 text-white" />
              <span>Create Linux Group</span>
            </>
          }
          onClose={() => setShowAddGroup(false)}
          maxWidthClass="max-w-sm"
        >
          <form onSubmit={handleCreateGroup} className="space-y-3 text-sm">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Group Name *</label>
              <input
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="e.g. developers"
                required
                autoFocus
                className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-white outline-none focus:border-white/40"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">GID (optional)</label>
              <input
                value={newGroupGID}
                onChange={(e) => setNewGroupGID(e.target.value)}
                placeholder="Auto-assigned"
                className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-white outline-none focus:border-white/40"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddGroup(false)}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                {submitting ? "Creating..." : "Create Group"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
