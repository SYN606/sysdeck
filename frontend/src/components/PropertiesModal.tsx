import { useState } from "react";
import { Shield } from "lucide-react";
import FileIcon from "./FileIcon";
import Modal from "./Modal";
import { formatDate } from "../utils/format";
import type { FileEntry } from "../types";

interface PropertiesModalProps {
  entry: FileEntry;
  onClose: () => void;
  onUpdated: () => void;
}

const PERM_BITS = [
  { label: "Owner", shift: 6 },
  { label: "Group", shift: 3 },
  { label: "Others", shift: 0 },
];

export default function PropertiesModal({
  entry,
  onClose,
  onUpdated,
}: PropertiesModalProps) {
  const initialPerm = parseInt(entry.octal_mode || "0644", 8);
  const [perm, setPerm] = useState<number>(
    Number.isFinite(initialPerm) ? initialPerm : 0o644
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const octalStr = perm.toString(8).padStart(4, "0");

  const toggleBit = (bit: number) => {
    setPerm((prev) => prev ^ bit);
  };

  const handleSavePermissions = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/files/chmod", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: entry.path, mode: octalStr }),
      });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      onUpdated();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={
        <>
          <FileIcon entry={entry} className="h-5 w-5" />
          <span className="truncate">{entry.name} Properties</span>
        </>
      }
      onClose={onClose}
    >
      <div className="space-y-2.5 text-sm text-zinc-300">
        <Row label="Full Path" value={entry.path} mono />
        <Row label="Type" value={entry.is_dir ? "Directory" : "File"} />
        <Row
          label="Size"
          value={entry.is_dir ? "—" : `${entry.size.toLocaleString()} bytes`}
        />
        <Row label="Owner / Group" value={`${entry.owner} : ${entry.group}`} mono />
        <Row label="Modified" value={formatDate(entry.mod_time)} />
        <Row label="Mode" value={`${entry.mode} (${octalStr})`} mono />
      </div>

      <div className="mt-5 rounded-xl border border-white/10 bg-black/35 p-3.5 text-sm text-zinc-300">
        <div className="mb-2.5 flex items-center gap-1.5 font-semibold text-white">
          <Shield className="h-4 w-4" />
          <span>Permissions ({octalStr})</span>
        </div>
        <div className="space-y-2">
          {PERM_BITS.map(({ label, shift }) => (
            <div key={label} className="flex items-center justify-between">
              <span className="w-20 text-zinc-400">{label}</span>
              <div className="flex gap-4">
                {[
                  { name: "Read", mask: 4 },
                  { name: "Write", mask: 2 },
                  { name: "Exec", mask: 1 },
                ].map(({ name, mask }) => {
                  const bit = mask << shift;
                  return (
                    <label key={name} className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={(perm & bit) !== 0}
                        onChange={() => toggleBit(bit)}
                        className="accent-white"
                      />
                      <span>{name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div className="mt-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="mt-5 flex justify-end gap-2 text-sm">
        <button
          onClick={onClose}
          className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 font-medium text-zinc-300 hover:bg-white/10"
        >
          Close
        </button>
        <button
          onClick={handleSavePermissions}
          disabled={saving}
          className="liquid-btn-primary rounded-xl px-4 py-2 font-semibold disabled:opacity-60"
        >
          {saving ? "Applying..." : "Apply Permissions"}
        </button>
      </div>
    </Modal>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="shrink-0 text-zinc-500">{label}</span>
      <span className={`truncate text-right text-zinc-100 ${mono ? "font-mono text-xs" : ""}`}>
        {value}
      </span>
    </div>
  );
}
