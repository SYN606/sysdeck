import { useMemo, useState } from "react";
import { Search, Shield } from "lucide-react";
import Modal from "../Modal";
import type { SystemGroup } from "../../types";

interface PrimaryGroupPickerProps {
  groups: SystemGroup[];
  selected: string;
  allowAutoDefault: boolean;
  onSelect: (groupName: string) => void;
  onClose: () => void;
}

export default function PrimaryGroupPicker({
  groups,
  selected,
  allowAutoDefault,
  onSelect,
  onClose,
}: PrimaryGroupPickerProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...groups].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return sorted;
    return sorted.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, query]);

  return (
    <Modal
      title={
        <div className="flex items-center gap-2.5">
          <Shield className="h-5 w-5 text-brand" />
          <span>Select Primary Group</span>
        </div>
      }
      onClose={onClose}
      maxWidthClass="max-w-sm"
    >
      <div className="space-y-3 text-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 z-10 h-4 w-4 text-zinc-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search groups..."
            autoFocus
            className="w-full rounded-xl border border-white/15 bg-black/50 py-2 pr-3 pl-9 text-xs text-white placeholder-zinc-500 outline-none focus:border-brand/70"
          />
        </div>

        <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
          {allowAutoDefault && (
            <button
              type="button"
              onClick={() => {
                onSelect("");
                onClose();
              }}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                selected === ""
                  ? "border-brand/50 bg-brand/15 text-white"
                  : "border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/10"
              }`}
            >
              <span>Auto / Default</span>
            </button>
          )}

          {filtered.map((g) => {
            const active = selected === g.name;
            return (
              <button
                key={g.name}
                type="button"
                onClick={() => {
                  onSelect(g.name);
                  onClose();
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
  );
}
