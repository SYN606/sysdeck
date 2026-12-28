import { useEffect, useRef, useState } from "react";
import { ChevronDown, Eye, EyeOff, Trash2, User, X } from "lucide-react";
import type { SystemUser } from "../../types";

interface UserEditBarProps {
  user: SystemUser;
  canDelete: boolean;
  shells: string[];
  pinnedGroups: string[];
  password: string;
  shell: string;
  homeDir: string;
  comment: string;
  primaryGroup: string;
  extraGroups: Set<string>;
  error: string;
  submitting: boolean;
  onPasswordChange: (val: string) => void;
  onShellChange: (val: string) => void;
  onHomeChange: (val: string) => void;
  onCommentChange: (val: string) => void;
  onOpenPrimaryPicker: () => void;
  onToggleGroup: (groupName: string) => void;
  onDelete: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export default function UserEditBar({
  user,
  canDelete,
  shells,
  pinnedGroups,
  password,
  shell,
  homeDir,
  comment,
  primaryGroup,
  extraGroups,
  error,
  submitting,
  onPasswordChange,
  onShellChange,
  onHomeChange,
  onCommentChange,
  onOpenPrimaryPicker,
  onToggleGroup,
  onDelete,
  onSubmit,
  onClose,
}: UserEditBarProps) {
  const [height, setHeight] = useState(250);
  const [showPassword, setShowPassword] = useState(false);
  const draggingRef = useRef(false);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const next = window.innerHeight - e.clientY - 28;
      setHeight(Math.max(180, Math.min(560, next)));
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

  const isRoot = user.username === "root" || user.uid === 0;

  return (
    <div
      style={{ height }}
      className="flex shrink-0 flex-col border-t border-white/15 bg-black/60 backdrop-blur-xl"
    >
      <div
        onMouseDown={() => {
          draggingRef.current = true;
        }}
        title="Drag vertically to resize"
        className="flex h-2.5 w-full cursor-row-resize items-center justify-center border-b border-white/[0.06] bg-white/[0.02] hover:bg-brand/20"
      >
        <div className="h-1 w-10 rounded-full bg-white/25" />
      </div>

      <form onSubmit={onSubmit} className="min-h-0 flex-1 overflow-y-auto px-5 py-3.5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-brand/35 bg-brand/15 text-brand">
              <User className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">
                {isRoot ? "Account Details: root (protected)" : `Edit User: ${user.username}`}
              </div>
              <div className="text-[11px] text-zinc-400">
                UID {user.uid} · GID {user.gid}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canDelete && (
              <button
                type="button"
                onClick={onDelete}
                className="flex items-center gap-1 rounded-lg border border-red-400/30 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/25"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
            {!isRoot && (
              <button
                type="submit"
                disabled={submitting}
                className="liquid-btn-primary rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-60"
              >
                {submitting ? "Saving..." : "Save Changes"}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              title="Close edit bar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {isRoot && (
          <div className="mb-3 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 text-xs text-zinc-300">
            Editing the root account is disabled in the web console for safety.
          </div>
        )}

        {error && (
          <div className="mb-3 rounded-lg border border-red-400/30 bg-red-500/15 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        <fieldset disabled={isRoot} className="grid grid-cols-1 gap-3 disabled:opacity-60 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">New Password</label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => onPasswordChange(e.target.value)}
                placeholder="Keep current"
                className="w-full rounded-lg border border-white/15 bg-white/[0.06] py-1.5 pr-8 pl-3 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/70"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute top-1.5 right-2 text-zinc-400 hover:text-white"
              >
                {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">Login Shell</label>
            <select
              value={shell}
              onChange={(e) => onShellChange(e.target.value)}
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
              value={homeDir}
              onChange={(e) => onHomeChange(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-brand/70"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">Primary Group</label>
            <button
              type="button"
              onClick={onOpenPrimaryPicker}
              className="flex w-full items-center justify-between rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs text-white transition hover:border-brand/70"
            >
              <span className="truncate">{primaryGroup || "Select group"}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            </button>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">Comment</label>
            <input
              value={comment}
              onChange={(e) => onCommentChange(e.target.value)}
              placeholder="Optional"
              className="w-full rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/70"
            />
          </div>
        </fieldset>

        {!isRoot && pinnedGroups.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] text-zinc-400">Groups:</span>
            {pinnedGroups.map((gName) => {
              const active = extraGroups.has(gName);
              return (
                <button
                  key={gName}
                  type="button"
                  onClick={() => onToggleGroup(gName)}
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
  );
}
