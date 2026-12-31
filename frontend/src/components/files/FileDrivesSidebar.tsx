import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Disc,
  Folder,
  FolderPlus,
  FolderRoot,
  HardDrive,
  Home,
  Layers,
  Lock,
  Plus,
  X,
} from "lucide-react";
import { getCookie, setCookie } from "../../utils/cookies";
import { formatBytes } from "../../utils/format";

export interface StorageDevice {
  name: string;
  device: string;
  type: string;
  fstype: string;
  label: string;
  model: string;
  mount_point: string;
  mounted: boolean;
  accessible?: boolean;
  virtual?: boolean;
  total_bytes: number;
  used_bytes: number;
  free_bytes: number;
}

export interface CustomPlace {
  name: string;
  path: string;
}

interface FileDrivesSidebarProps {
  currentPath: string;
  homeDir: string;
  devices: StorageDevice[];
  loading: boolean;
  onNavigate: (target: string) => void;
}

function readCustomPlaces(): CustomPlace[] {
  const raw = getCookie("sysdeck_fm_places");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (p): p is CustomPlace =>
          typeof p?.name === "string" && typeof p?.path === "string" && p.path.trim() !== ""
      );
    }
  } catch {
    // Ignore malformed cookie
  }
  return [];
}

export default function FileDrivesSidebar({
  currentPath,
  homeDir,
  devices,
  loading,
  onNavigate,
}: FileDrivesSidebarProps) {
  const [placesOpen, setPlacesOpen] = useState(() => getCookie("sysdeck_fm_sec_places") !== "false");
  const [disksOpen, setDisksOpen] = useState(() => getCookie("sysdeck_fm_sec_disks") !== "false");
  const [systemDisksOpen, setSystemDisksOpen] = useState(() => getCookie("sysdeck_fm_sec_sysdisks") === "true");
  const [virtualOpen, setVirtualOpen] = useState(() => getCookie("sysdeck_fm_sec_virtual") === "true");

  const [customPlaces, setCustomPlaces] = useState<CustomPlace[]>(readCustomPlaces);
  const [addingPlace, setAddingPlace] = useState(false);
  const [newPlacePath, setNewPlacePath] = useState("");

  useEffect(() => {
    setCookie("sysdeck_fm_sec_places", String(placesOpen), 7);
  }, [placesOpen]);

  useEffect(() => {
    setCookie("sysdeck_fm_sec_disks", String(disksOpen), 7);
  }, [disksOpen]);

  useEffect(() => {
    setCookie("sysdeck_fm_sec_sysdisks", String(systemDisksOpen), 7);
  }, [systemDisksOpen]);

  useEffect(() => {
    setCookie("sysdeck_fm_sec_virtual", String(virtualOpen), 7);
  }, [virtualOpen]);

  useEffect(() => {
    setCookie("sysdeck_fm_places", JSON.stringify(customPlaces), 7);
  }, [customPlaces]);

  const addPlace = (rawPath: string) => {
    const clean = rawPath.trim().replace(/\/+$/, "") || "/";
    if (customPlaces.some((p) => p.path === clean)) return;
    const baseName = clean === "/" ? "Root" : clean.split("/").filter(Boolean).pop() ?? clean;
    setCustomPlaces((prev) => [...prev, { name: baseName, path: clean }]);
  };

  const removePlace = (targetPath: string) => {
    setCustomPlaces((prev) => prev.filter((p) => p.path !== targetPath));
  };

  const isMainPartition = (d: StorageDevice) => {
    if (!d.mounted || !d.mount_point) return false;
    const fs = (d.fstype || "").toLowerCase();
    if (fs === "swap" || fs === "lvm2_member") return false;
    const mp = d.mount_point;
    if (mp === "/boot" || mp.startsWith("/boot/") || mp === "/efi" || mp.startsWith("/efi/")) {
      return false;
    }
    return true;
  };

  const physicalDevices = devices.filter((d) => !d.virtual);
  const mainPartitions = physicalDevices.filter(isMainPartition);
  const systemDevices = physicalDevices.filter((d) => !isMainPartition(d));
  const virtualDevices = devices.filter((d) => d.virtual);

  // Highlight the deepest matching mount point for the current path.
  const activeMount = devices
    .filter(
      (d) =>
        d.mounted &&
        (currentPath === d.mount_point ||
          (d.mount_point === "/" && currentPath.startsWith("/")) ||
          (d.mount_point !== "/" && currentPath.startsWith(d.mount_point + "/")))
    )
    .sort((a, b) => b.mount_point.length - a.mount_point.length)[0]?.mount_point;

  const renderDeviceCard = (dev: StorageDevice, idx: number) => {
    const isDisk = dev.type === "disk";
    const isVirtual = Boolean(dev.virtual);
    const canOpen = dev.mounted && dev.accessible !== false;
    const isActive = canOpen && activeMount === dev.mount_point;
    const pct =
      dev.mounted && dev.total_bytes > 0
        ? Math.min(100, Math.round((dev.used_bytes / dev.total_bytes) * 100))
        : 0;
    const displayTitle = dev.label || dev.name;

    return (
      <button
        key={`${dev.device}-${dev.mount_point}-${idx}`}
        type="button"
        disabled={!canOpen}
        onClick={() => canOpen && onNavigate(dev.mount_point)}
        title={
          canOpen
            ? `${dev.device} (${dev.fstype || "unknown"}) → ${dev.mount_point}`
            : dev.mounted
            ? `${dev.mount_point} — Administrative (sudo) access required`
            : `${dev.device}${dev.model ? ` · ${dev.model}` : ""} (not mounted)`
        }
        className={`w-full rounded-xl border px-2.5 py-2 text-left transition ${
          isActive
            ? "border-brand/50 bg-brand/15 text-white"
            : canOpen
            ? "border-white/[0.06] bg-white/[0.02] text-zinc-200 hover:border-white/15 hover:bg-white/[0.07]"
            : "cursor-not-allowed border-white/[0.04] bg-white/[0.01] text-zinc-400 opacity-65"
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            {isVirtual ? (
              <Layers className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
            ) : isDisk ? (
              <HardDrive className="h-3.5 w-3.5 shrink-0 text-brand" />
            ) : (
              <Disc className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
            )}
            <span className="truncate font-medium text-white">{displayTitle}</span>
            {dev.mounted && dev.accessible === false && (
              <Lock className="h-3 w-3 shrink-0 text-zinc-400" />
            )}
          </div>
          {dev.fstype && (
            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
              {dev.fstype}
            </span>
          )}
        </div>

        <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-zinc-400">
          <span className="truncate font-mono">
            {dev.mounted ? dev.mount_point : dev.model || "Unmounted"}
          </span>
          {dev.total_bytes > 0 && (
            <span className="shrink-0">{formatBytes(dev.total_bytes)}</span>
          )}
        </div>

        {dev.mounted && dev.total_bytes > 0 && (
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </button>
    );
  };

  return (
    <aside className="flex w-60 shrink-0 flex-col overflow-y-auto bg-white/[0.015] p-2.5 text-xs">
      {/* Places Section */}
      <div className="mb-3">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <button
            type="button"
            onClick={() => setPlacesOpen((v) => !v)}
            className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 hover:text-zinc-300"
          >
            {placesOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            <span>Places</span>
          </button>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                setPlacesOpen(true);
                addPlace(currentPath);
              }}
              title={`Pin current folder (${currentPath})`}
              className="rounded p-1 text-zinc-500 hover:bg-white/10 hover:text-white"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPlacesOpen(true);
                setNewPlacePath(currentPath);
                setAddingPlace((v) => !v);
              }}
              title="Add custom folder path"
              className="rounded p-1 text-zinc-500 hover:bg-white/10 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {placesOpen && (
          <div className="space-y-1">
            {addingPlace && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newPlacePath.trim()) {
                    addPlace(newPlacePath);
                    setAddingPlace(false);
                  }
                }}
                className="mb-1.5 flex items-center gap-1"
              >
                <input
                  value={newPlacePath}
                  onChange={(e) => setNewPlacePath(e.target.value)}
                  placeholder="/path/to/folder"
                  autoFocus
                  className="min-w-0 flex-1 rounded-lg border border-brand/60 bg-black/60 px-2 py-1 font-mono text-[11px] text-white outline-none"
                />
                <button
                  type="submit"
                  className="liquid-btn-primary rounded-lg px-2 py-1 text-[11px] font-semibold"
                >
                  Add
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => onNavigate(homeDir)}
              className={`flex w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition ${
                currentPath === homeDir
                  ? "border-brand/45 bg-brand/15 text-white"
                  : "border-transparent text-zinc-300 hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              <Home className="h-4 w-4 shrink-0 text-brand" />
              <span className="truncate font-medium">Home</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate("/")}
              className={`flex w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition ${
                currentPath === "/"
                  ? "border-brand/45 bg-brand/15 text-white"
                  : "border-transparent text-zinc-300 hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              <FolderRoot className="h-4 w-4 shrink-0 text-zinc-300" />
              <span className="truncate font-medium">Filesystem (/)</span>
            </button>

            {customPlaces.map((place) => (
              <div
                key={place.path}
                className={`group flex items-center gap-1 rounded-xl border pr-1 transition ${
                  currentPath === place.path
                    ? "border-brand/45 bg-brand/15 text-white"
                    : "border-transparent text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onNavigate(place.path)}
                  title={place.path}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left"
                >
                  <Folder className="h-4 w-4 shrink-0 text-brand" />
                  <span className="truncate font-medium">{place.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => removePlace(place.path)}
                  title="Remove from Places"
                  className="rounded p-1 text-zinc-500 opacity-0 transition hover:bg-white/10 hover:text-white group-hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main Partitions Section */}
      <div className="mb-3">
        <button
          type="button"
          onClick={() => setDisksOpen((v) => !v)}
          className="mb-1.5 flex w-full items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 hover:text-zinc-300"
        >
          <span className="flex items-center gap-1">
            {disksOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            <span>Main Partitions</span>
          </span>
          <span>{mainPartitions.length}</span>
        </button>

        {disksOpen && (
          loading && devices.length === 0 ? (
            <div className="px-2 py-2 text-zinc-500">Scanning storage...</div>
          ) : mainPartitions.length === 0 ? (
            <div className="px-2 py-2 text-zinc-500">No main partitions mounted</div>
          ) : (
            <div className="space-y-1.5">
              {mainPartitions.map((dev, idx) => renderDeviceCard(dev, idx))}
            </div>
          )
        )}
      </div>

      {/* System / Boot / Unmounted Disks (collapsed by default) */}
      {systemDevices.length > 0 && (
        <div className="mb-3">
          <button
            type="button"
            onClick={() => setSystemDisksOpen((v) => !v)}
            className="mb-1.5 flex w-full items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 hover:text-zinc-300"
          >
            <span className="flex items-center gap-1">
              {systemDisksOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              <span>System &amp; Raw Disks</span>
            </span>
            <span>{systemDevices.length}</span>
          </button>

          {systemDisksOpen && (
            <div className="space-y-1.5">
              {systemDevices.map((dev, idx) => renderDeviceCard(dev, idx))}
            </div>
          )}
        </div>
      )}

      {/* Virtual Disks Section (shown only when present) */}
      {virtualDevices.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setVirtualOpen((v) => !v)}
            className="mb-1.5 flex w-full items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 hover:text-zinc-300"
          >
            <span className="flex items-center gap-1">
              {virtualOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              <span>Virtual Disks</span>
            </span>
            <span>{virtualDevices.length}</span>
          </button>

          {virtualOpen && (
            <div className="space-y-1.5">
              {virtualDevices.map((dev, idx) => renderDeviceCard(dev, idx))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
