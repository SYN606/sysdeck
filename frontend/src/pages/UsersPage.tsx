import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Search,
  Shield,
  Trash2,
  User,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import ConfirmModal from "../components/ConfirmModal";
import Modal from "../components/Modal";
import type { SystemGroup, SystemUser, UserIdentity } from "../types";

interface UsersPageProps {
  currentUser: UserIdentity;
}

const PINNED_GROUP_NAMES = ["sudo", "wheel", "docker", "adm", "www-data"];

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
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newShell, setNewShell] = useState("");
  const [newHome, setNewHome] = useState("");
  const [newComment, setNewComment] = useState("");
  const [newPrimaryGroup, setNewPrimaryGroup] = useState("");
  const [createPersonalGroup, setCreatePersonalGroup] = useState(true);
  const [selectedExtraGroups, setSelectedExtraGroups] = useState<Set<string>>(new Set());
  const [groupFilter, setGroupFilter] = useState("");
  const [createHome, setCreateHome] = useState(true);
  const [modalError, setModalError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Bottom Edit User Bar state (resizable in Y-axis)
  const [editingUser, setEditingUser] = useState<SystemUser | null>(null);
  const [editBarHeight, setEditBarHeight] = useState(250);
  const draggingRef = useRef(false);
  const [editPassword, setEditPassword] = useState("");
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editShell, setEditShell] = useState("");
  const [editHome, setEditHome] = useState("");
  const [editComment, setEditComment] = useState("");
  const [editPrimaryGroup, setEditPrimaryGroup] = useState("");
  const [editExtraGroups, setEditExtraGroups] = useState<Set<string>>(new Set());
  const [editError, setEditError] = useState("");

  // Searchable Primary Group Picker Modal ("create" | "edit" | null)
  const [primaryPickerTarget, setPrimaryPickerTarget] = useState<"create" | "edit" | null>(null);
  const [primaryPickerSearch, setPrimaryPickerSearch] = useState("");

  // Add Group Modal state
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupGID, setNewGroupGID] = useState("");

  // Delete confirmation state
  const [confirmTarget, setConfirmTarget] = useState<{
    kind: "user" | "group";
    name: string;
  } | null>(null);
  const [removeHomeOnDelete, setRemoveHomeOnDelete] = useState(false);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const newHeight = window.innerHeight - e.clientY - 28;
      setEditBarHeight(Math.max(180, Math.min(560, newHeight)));
    };
    const onMouseUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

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
  }, [newShell]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const resetUserForm = () => {
    setNewUsername("");
    setNewPassword("");
    setShowNewPassword(false);
    setNewHome("");
    setNewComment("");
    setNewPrimaryGroup("");
    setCreatePersonalGroup(true);
    setSelectedExtraGroups(new Set());
    setGroupFilter("");
    setCreateHome(true);
    setModalError("");
  };

  const openEditUser = (u: SystemUser) => {
    const primaryGroupObj = groups.find((g) => g.gid === u.gid);
    setEditingUser(u);
    setEditPassword("");
    setShowEditPassword(false);
    setEditShell(u.shell || (shells.includes("/bin/bash") ? "/bin/bash" : shells[0] ?? ""));
    setEditHome(u.home_dir);
    setEditComment(u.comment ?? "");
    setEditPrimaryGroup(primaryGroupObj?.name ?? "");
    setEditExtraGroups(new Set(u.groups ?? []));
    setEditError("");
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/system/users", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: editingUser.username,
          password: editPassword,
          shell: editShell,
          home_dir: editHome,
          comment: editComment,
          primary_group: editPrimaryGroup,
          groups: Array.from(editExtraGroups),
        }),
      });
      if (!res.ok) {
        setEditError(await res.text());
        return;
      }
      setEditingUser(null);
      loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError("");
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
          no_user_group: !newPrimaryGroup && !createPersonalGroup,
        }),
      });
      if (!res.ok) {
        setModalError(await res.text());
        return;
      }
      setShowAddUser(false);
      resetUserForm();
      loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUser = (username: string) => {
    setRemoveHomeOnDelete(false);
    setConfirmTarget({ kind: "user", name: username });
  };

  const handleDeleteGroup = (name: string) => {
    setConfirmTarget({ kind: "group", name });
  };

  const executeConfirmedDelete = async () => {
    if (!confirmTarget) return;
    setError("");
    setSubmitting(true);
    try {
      const url =
        confirmTarget.kind === "user"
          ? `/api/system/users?username=${encodeURIComponent(confirmTarget.name)}&remove_home=${removeHomeOnDelete}`
          : `/api/system/groups?name=${encodeURIComponent(confirmTarget.name)}`;
      const res = await fetch(url, { method: "DELETE" });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      if (confirmTarget.kind === "user" && editingUser?.username === confirmTarget.name) {
        setEditingUser(null);
      }
      setConfirmTarget(null);
      loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/system/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newGroupName, gid: newGroupGID }),
      });
      if (!res.ok) {
        setModalError(await res.text());
        return;
      }
      setShowAddGroup(false);
      setNewGroupName("");
      setNewGroupGID("");
      setModalError("");
      loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (!showSystem && u.is_system) return false;
      if (!q) return true;
      return (
        (u.username ?? "").toLowerCase().includes(q) ||
        (u.home_dir ?? "").toLowerCase().includes(q) ||
        (u.shell ?? "").toLowerCase().includes(q) ||
        (u.groups ?? []).some((g) => g.toLowerCase().includes(q))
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

  const pinnedGroups = useMemo(
    () =>
      PINNED_GROUP_NAMES.filter((name) => groups.some((g) => g.name === name)),
    [groups]
  );

  const modalGroups = useMemo(() => {
    const q = groupFilter.trim().toLowerCase();
    const sorted = [...groups].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return sorted;
    return sorted.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, groupFilter]);

  const pickerGroups = useMemo(() => {
    const q = primaryPickerSearch.trim().toLowerCase();
    const sorted = [...groups].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return sorted;
    return sorted.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, primaryPickerSearch]);

  return (
    <div className="liquid-glass flex h-[calc(100vh-6.25rem)] flex-col overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab("users")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              tab === "users"
                ? "liquid-btn-primary"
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
                ? "liquid-btn-primary"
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
                className="accent-brand"
              />
              Show system accounts
            </label>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 z-10 h-4 w-4 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter..."
              className="w-44 rounded-lg border border-white/10 bg-black/40 py-1.5 pr-8 pl-8 text-sm text-white placeholder-zinc-500 outline-none focus:border-brand/70"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                title="Clear filter"
                aria-label="Clear filter"
                className="absolute top-2 right-2 z-10 rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {currentUser.is_admin &&
            (tab === "users" ? (
              <button
                onClick={() => {
                  resetUserForm();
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
                  setModalError("");
                  setShowAddGroup(true);
                }}
                className="liquid-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold"
              >
                <Plus className="h-4 w-4" />
                Add Group
              </button>
            ))}
        </div>
      </div>

      {!currentUser.is_admin && (
        <div className="border-b border-white/10 bg-white/[0.02] px-4 py-2 text-xs text-zinc-400">
          Read-only view. Click <strong className="text-zinc-200">Limited Access · Upgrade to sudo</strong> in the top bar to add, edit, or delete users and groups.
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
                <th className="px-3.5 py-2.5 font-medium">Groups</th>
                {currentUser.is_admin && (
                  <th className="px-3.5 py-2.5 text-right font-medium">Actions</th>
                )}
              </tr>
            </thead>
            <tbody>
              {filteredUsers.map((u) => {
                const isSelected = editingUser?.username === u.username;
                const userGroups = u.groups ?? [];
                return (
                  <tr
                    key={`${u.username}-${u.uid}`}
                    onClick={() => {
                      if (currentUser.is_admin) openEditUser(u);
                    }}
                    className={`border-b border-white/[0.05] transition ${
                      currentUser.is_admin
                        ? "cursor-pointer hover:bg-white/[0.07]"
                        : "hover:bg-white/[0.04]"
                    } ${isSelected ? "bg-white/[0.11]" : ""}`}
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
                    <td className="px-3.5 py-2.5">
                      {userGroups.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {userGroups.map((g) => (
                            <span
                              key={g}
                              className={`rounded-md border px-1.5 py-0.5 text-[11px] ${
                                g === "sudo" || g === "wheel"
                                  ? "border-brand/45 bg-brand/15 text-brand"
                                  : "border-white/15 bg-white/[0.06] text-zinc-300"
                              }`}
                            >
                              {g}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-zinc-500">—</span>
                      )}
                    </td>
                    {currentUser.is_admin && (
                      <td className="px-3.5 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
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
                );
              })}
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

      {/* Y-Axis Resizable Bottom Edit User Bar */}
      {tab === "users" && editingUser && currentUser.is_admin && (
        <div
          style={{ height: editBarHeight }}
          className="flex shrink-0 flex-col border-t border-white/15 bg-black/60 backdrop-blur-xl"
        >
          {/* Drag Resize Handle */}
          <div
            onMouseDown={() => {
              draggingRef.current = true;
            }}
            title="Drag vertically to resize"
            className="flex h-2.5 w-full cursor-row-resize items-center justify-center border-b border-white/[0.06] bg-white/[0.02] hover:bg-brand/20"
          >
            <div className="h-1 w-10 rounded-full bg-white/25" />
          </div>

          <form onSubmit={handleUpdateUser} className="min-h-0 flex-1 overflow-y-auto px-5 py-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-brand/35 bg-brand/15 text-brand">
                  <User className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">
                    Edit User: {editingUser.username}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    UID {editingUser.uid} · GID {editingUser.gid}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {editingUser.uid !== 0 && editingUser.username !== currentUser.username && (
                  <button
                    type="button"
                    onClick={() => handleDeleteUser(editingUser.username)}
                    className="flex items-center gap-1 rounded-lg border border-red-400/30 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="liquid-btn-primary rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-60"
                >
                  {submitting ? "Saving..." : "Save Changes"}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                  title="Close edit bar"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {editError && (
              <div className="mb-3 rounded-lg border border-red-400/30 bg-red-500/15 px-3 py-2 text-xs text-red-200">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">New Password</label>
                <div className="relative">
                  <input
                    type={showEditPassword ? "text" : "password"}
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="Keep current"
                    className="w-full rounded-lg border border-white/15 bg-white/[0.06] py-1.5 pr-8 pl-3 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/70"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPassword((v) => !v)}
                    className="absolute top-1.5 right-2 text-zinc-400 hover:text-white"
                  >
                    {showEditPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Login Shell</label>
                <select
                  value={editShell}
                  onChange={(e) => setEditShell(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#0d0d11] px-2.5 py-1.5 text-xs text-white outline-none focus:border-brand/70"
                >
                  {shells.map((sh) => (
                    <option key={sh} value={sh}>
                      {sh}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Home Directory</label>
                <input
                  value={editHome}
                  onChange={(e) => setEditHome(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-brand/70"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Primary Group</label>
                <button
                  type="button"
                  onClick={() => {
                    setPrimaryPickerSearch("");
                    setPrimaryPickerTarget("edit");
                  }}
                  className="flex w-full items-center justify-between rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs text-white transition hover:border-brand/70"
                >
                  <span className="truncate">{editPrimaryGroup || "Select group"}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                </button>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Comment</label>
                <input
                  value={editComment}
                  onChange={(e) => setEditComment(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/70"
                />
              </div>
            </div>

            {pinnedGroups.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] text-zinc-400">Groups:</span>
                {pinnedGroups.map((gName) => {
                  const active = editExtraGroups.has(gName);
                  return (
                    <button
                      key={gName}
                      type="button"
                      onClick={() =>
                        setEditExtraGroups((prev) => {
                          const next = new Set(prev);
                          if (next.has(gName)) next.delete(gName);
                          else next.add(gName);
                          return next;
                        })
                      }
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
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
          </form>
        </div>
      )}

      {/* Add User Modal */}
      {showAddUser && (
        <Modal
          title={
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-brand/40 bg-brand/15 text-brand">
                <UserPlus className="h-5 w-5" />
              </div>
              <div>
                <div className="text-base font-semibold text-white">
                  Create Linux User
                </div>
                <div className="text-xs font-normal text-zinc-400">
                  Configure account credentials, shell, and group access
                </div>
              </div>
            </div>
          }
          onClose={() => setShowAddUser(false)}
          maxWidthClass="max-w-2xl"
        >
          <form onSubmit={handleSaveUser} className="space-y-4 text-sm">
            {modalError && (
              <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-200">
                {modalError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Username *
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute top-3 left-3.5 z-10 h-4 w-4 text-zinc-400" />
                  <input
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="e.g. john"
                    required
                    autoFocus
                    className="w-full rounded-xl border border-white/20 bg-white/[0.06] py-2.5 pr-3.5 pl-10 text-white placeholder-zinc-500 outline-none transition focus:border-brand/80 focus:ring-2 focus:ring-brand/20"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-3 left-3.5 z-10 h-4 w-4 text-zinc-400" />
                  <input
                    type={showNewPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-xl border border-white/20 bg-white/[0.06] py-2.5 pr-10 pl-10 text-white placeholder-zinc-500 outline-none transition focus:border-brand/80 focus:ring-2 focus:ring-brand/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute top-2.5 right-3 z-10 rounded p-0.5 text-zinc-400 hover:text-white"
                    aria-label={showNewPassword ? "Hide password" : "Show password"}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Login Shell
                </label>
                <select
                  value={newShell}
                  onChange={(e) => setNewShell(e.target.value)}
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
                  value={newHome}
                  onChange={(e) => setNewHome(e.target.value)}
                  placeholder={newUsername ? `/home/${newUsername}` : "/home/username"}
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
                  onClick={() => {
                    setPrimaryPickerSearch("");
                    setPrimaryPickerTarget("create");
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 text-sm text-white transition hover:border-brand/80"
                >
                  <span className="truncate">
                    {newPrimaryGroup ||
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
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 text-white placeholder-zinc-500 outline-none focus:border-brand/80"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300">
                  Supplementary Groups
                </span>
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
              {!newPrimaryGroup && (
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
                onClick={() => setShowAddUser(false)}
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
      )}

      {/* Searchable Primary Group Picker Modal */}
      {primaryPickerTarget && (
        <Modal
          title={
            <div className="flex items-center gap-2.5">
              <Shield className="h-5 w-5 text-brand" />
              <span>Select Primary Group</span>
            </div>
          }
          onClose={() => setPrimaryPickerTarget(null)}
          maxWidthClass="max-w-sm"
        >
          <div className="space-y-3 text-sm">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 z-10 h-4 w-4 text-zinc-400" />
              <input
                value={primaryPickerSearch}
                onChange={(e) => setPrimaryPickerSearch(e.target.value)}
                placeholder="Search groups..."
                autoFocus
                className="w-full rounded-xl border border-white/15 bg-black/50 py-2 pr-3 pl-9 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/70"
              />
            </div>

            <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
              {primaryPickerTarget === "create" && (
                <button
                  type="button"
                  onClick={() => {
                    setNewPrimaryGroup("");
                    setPrimaryPickerTarget(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                    newPrimaryGroup === ""
                      ? "border-brand/50 bg-brand/15 text-white"
                      : "border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/10"
                  }`}
                >
                  <span>Auto / Default</span>
                </button>
              )}

              {pickerGroups.map((g) => {
                const active =
                  primaryPickerTarget === "create"
                    ? newPrimaryGroup === g.name
                    : editPrimaryGroup === g.name;
                return (
                  <button
                    key={g.name}
                    type="button"
                    onClick={() => {
                      if (primaryPickerTarget === "create") setNewPrimaryGroup(g.name);
                      else setEditPrimaryGroup(g.name);
                      setPrimaryPickerTarget(null);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                      active
                        ? "border-brand/50 bg-brand/15 text-white"
                        : "border-white/10 bg-white/[0.03] text-zinc-200 hover:bg-white/10"
                    }`}
                  >
                    <span className="font-medium">{g.name}</span>
                    <span className="font-mono text-[11px] text-zinc-400">GID {g.gid}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </Modal>
      )}

      {/* Add Group Modal */}
      {showAddGroup && (
        <Modal
          title={
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-brand/40 bg-brand/15 text-brand">
                <Shield className="h-5 w-5" />
              </div>
              <span className="text-base font-semibold text-white">
                Create Linux Group
              </span>
            </div>
          }
          onClose={() => setShowAddGroup(false)}
          maxWidthClass="max-w-sm"
        >
          <form onSubmit={handleCreateGroup} className="space-y-3 text-sm">
            {modalError && (
              <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-200">
                {modalError}
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Group Name *</label>
              <input
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="e.g. developers"
                required
                autoFocus
                className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 text-white outline-none focus:border-brand/80"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-300">GID (optional)</label>
              <input
                value={newGroupGID}
                onChange={(e) => setNewGroupGID(e.target.value)}
                placeholder="Auto-assigned"
                className="w-full rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2.5 text-white outline-none focus:border-brand/80"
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
                className="liquid-btn-primary rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
              >
                {submitting ? "Creating..." : "Create Group"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmTarget && (
        <ConfirmModal
          title={
            confirmTarget.kind === "user"
              ? `Delete user "${confirmTarget.name}"?`
              : `Delete group "${confirmTarget.name}"?`
          }
          message={
            confirmTarget.kind === "user"
              ? "This will remove the Linux user account from the system."
              : "This will remove the Linux group from the system."
          }
          confirmLabel="Delete"
          loading={submitting}
          extraContent={
            confirmTarget.kind === "user" ? (
              <ToggleSwitch
                checked={removeHomeOnDelete}
                onChange={setRemoveHomeOnDelete}
                label="Also remove home directory"
              />
            ) : undefined
          }
          onConfirm={executeConfirmedDelete}
          onClose={() => setConfirmTarget(null)}
        />
      )}
    </div>
  );
}

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (val: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2.5 text-xs text-zinc-200"
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition ${
          checked
            ? "border-brand/70 bg-brand"
            : "border-white/20 bg-white/10"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
            checked ? "translate-x-4" : "translate-x-1"
          }`}
        />
      </span>
      <span>{label}</span>
    </button>
  );
}
