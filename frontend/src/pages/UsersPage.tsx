import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import ConfirmModal from "../components/ConfirmModal";
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import Modal from "../components/Modal";
import ToggleSwitch from "../components/ToggleSwitch";
import CreateUserModal from "../components/users/CreateUserModal";
import PrimaryGroupPicker from "../components/users/PrimaryGroupPicker";
import UserEditBar from "../components/users/UserEditBar";
import { isEditableTarget } from "../utils/contextMenu";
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
  const [modalError, setModalError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Bottom Edit User Bar state
  const [editingUser, setEditingUser] = useState<SystemUser | null>(null);
  const [editPassword, setEditPassword] = useState("");
  const [editShell, setEditShell] = useState("");
  const [editHome, setEditHome] = useState("");
  const [editComment, setEditComment] = useState("");
  const [editPrimaryGroup, setEditPrimaryGroup] = useState("");
  const [editExtraGroups, setEditExtraGroups] = useState<Set<string>>(new Set());
  const [editError, setEditError] = useState("");
  const [showEditPrimaryPicker, setShowEditPrimaryPicker] = useState(false);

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
  const [menuState, setMenuState] = useState<{
    x: number;
    y: number;
    user?: SystemUser;
    group?: SystemGroup;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/system/users-groups");
      if (!res.ok) {
        setError((await res.text()) || "Failed to load users and groups");
        return;
      }
      const d = await res.json();
      setUsers(d.users ?? []);
      setGroups(d.groups ?? []);
      setShells(d.shells ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load users and groups");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openEditUser = (u: SystemUser) => {
    const primaryGroupObj = groups.find((g) => g.gid === u.gid);
    setEditingUser(u);
    setEditPassword("");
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

  const pinnedGroups = useMemo(
    () =>
      PINNED_GROUP_NAMES.filter((name) => groups.some((g) => g.name === name)),
    [groups]
  );

  const contextItems = useMemo<ContextMenuItem[]>(() => {
    if (!menuState) return [];
    if (menuState.user) {
      const u = menuState.user;
      const items: ContextMenuItem[] = [];
      if (currentUser.is_admin) {
        items.push({ label: "Edit User", icon: Pencil, onClick: () => openEditUser(u) });
      }
      items.push({
        label: "Copy Username",
        icon: Copy,
        onClick: () => navigator.clipboard?.writeText(u.username),
      });
      if (currentUser.is_admin && u.uid !== 0 && u.username !== currentUser.username) {
        items.push({
          label: "Delete User",
          icon: Trash2,
          onClick: () => handleDeleteUser(u.username),
          danger: true,
          dividerBefore: true,
        });
      }
      return items;
    }
    if (menuState.group) {
      const g = menuState.group;
      const items: ContextMenuItem[] = [
        {
          label: "Copy Group Name",
          icon: Copy,
          onClick: () => navigator.clipboard?.writeText(g.name),
        },
      ];
      if (currentUser.is_admin && g.name !== "root" && g.name !== "sudo" && g.name !== "wheel") {
        items.push({
          label: "Delete Group",
          icon: Trash2,
          onClick: () => handleDeleteGroup(g.name),
          danger: true,
          dividerBefore: true,
        });
      }
      return items;
    }
    const items: ContextMenuItem[] = [];
    if (currentUser.is_admin) {
      items.push(
        tab === "users"
          ? { label: "Add User", icon: UserPlus, onClick: () => setShowAddUser(true) }
          : {
              label: "Add Group",
              icon: Plus,
              onClick: () => {
                setModalError("");
                setShowAddGroup(true);
              },
            }
      );
    }
    items.push({ label: "Refresh", icon: RefreshCw, onClick: loadData });
    return items;
  }, [menuState, currentUser.is_admin, currentUser.username, tab, loadData]);

  return (
    <div
      className="liquid-glass flex h-[calc(100vh-6.25rem)] flex-col overflow-hidden rounded-2xl"
      onContextMenu={(e) => {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        setMenuState({ x: e.clientX, y: e.clientY });
      }}
    >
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
                onClick={() => setShowAddUser(true)}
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
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setMenuState({ x: e.clientX, y: e.clientY, user: u });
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
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenuState({ x: e.clientX, y: e.clientY, group: g });
                  }}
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
                      {g.name !== "root" && g.name !== "sudo" && g.name !== "wheel" && (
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
        <UserEditBar
          user={editingUser}
          canDelete={editingUser.uid !== 0 && editingUser.username !== currentUser.username}
          shells={shells}
          pinnedGroups={pinnedGroups}
          password={editPassword}
          shell={editShell}
          homeDir={editHome}
          comment={editComment}
          primaryGroup={editPrimaryGroup}
          extraGroups={editExtraGroups}
          error={editError}
          submitting={submitting}
          onPasswordChange={setEditPassword}
          onShellChange={setEditShell}
          onHomeChange={setEditHome}
          onCommentChange={setEditComment}
          onOpenPrimaryPicker={() => setShowEditPrimaryPicker(true)}
          onToggleGroup={(gName) =>
            setEditExtraGroups((prev) => {
              const next = new Set(prev);
              if (next.has(gName)) next.delete(gName);
              else next.add(gName);
              return next;
            })
          }
          onDelete={() => handleDeleteUser(editingUser.username)}
          onSubmit={handleUpdateUser}
          onClose={() => setEditingUser(null)}
        />
      )}

      {/* Add User Modal */}
      {showAddUser && (
        <CreateUserModal
          groups={groups}
          shells={shells}
          pinnedGroups={pinnedGroups}
          onCreated={loadData}
          onClose={() => setShowAddUser(false)}
        />
      )}

      {/* Searchable Primary Group Picker Modal for Edit Bar */}
      {showEditPrimaryPicker && (
        <PrimaryGroupPicker
          groups={groups}
          selected={editPrimaryGroup}
          allowAutoDefault={false}
          onSelect={setEditPrimaryGroup}
          onClose={() => setShowEditPrimaryPicker(false)}
        />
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

      {menuState && (
        <ContextMenu
          x={menuState.x}
          y={menuState.y}
          items={contextItems}
          onClose={() => setMenuState(null)}
        />
      )}
    </div>
  );
}
