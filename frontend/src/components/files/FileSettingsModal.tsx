import { Code2, Eye, Film, FolderKanban, RotateCcw, Settings } from "lucide-react";
import Modal from "../Modal";
import ToggleSwitch from "../ToggleSwitch";

export type SortKey = "name" | "owner" | "size" | "mod_time";
export type PreferredMediaQuality = "auto" | "direct" | "720p" | "480p";

interface FileSettingsModalProps {
  showHidden: boolean;
  showDisks: boolean;
  viewMode: "list" | "grid";
  sortKey: SortKey;
  sortAsc: boolean;
  editorFontSize: number;
  editorWordWrap: boolean;
  mediaQuality: PreferredMediaQuality;
  onShowHiddenChange: (val: boolean) => void;
  onShowDisksChange: (val: boolean) => void;
  onViewModeChange: (mode: "list" | "grid") => void;
  onSortKeyChange: (key: SortKey) => void;
  onSortAscChange: (asc: boolean) => void;
  onEditorFontSizeChange: (size: number) => void;
  onEditorWordWrapChange: (wrap: boolean) => void;
  onMediaQualityChange: (q: PreferredMediaQuality) => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

export default function FileSettingsModal({
  showHidden,
  showDisks,
  viewMode,
  sortKey,
  sortAsc,
  editorFontSize,
  editorWordWrap,
  mediaQuality,
  onShowHiddenChange,
  onShowDisksChange,
  onViewModeChange,
  onSortKeyChange,
  onSortAscChange,
  onEditorFontSizeChange,
  onEditorWordWrapChange,
  onMediaQualityChange,
  onResetDefaults,
  onClose,
}: FileSettingsModalProps) {
  return (
    <Modal
      title={
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-brand/40 bg-brand/15 text-brand">
            <Settings className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-semibold text-white">File Manager Settings</div>
            <div className="text-xs font-normal text-zinc-400">
              Saved in browser cookies · Resets automatically after 7 days
            </div>
          </div>
        </div>
      }
      onClose={onClose}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4 text-sm text-zinc-300">
        {/* Browsing & Layout */}
        <section className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <FolderKanban className="h-3.5 w-3.5 text-brand" />
            <span>Browsing &amp; Layout</span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/30 px-3.5 py-2.5">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                <Eye className="h-3.5 w-3.5 text-zinc-400" />
                Show hidden files
              </div>
              <div className="text-[11px] text-zinc-400">Display dotfiles starting with &quot;.&quot;</div>
            </div>
            <ToggleSwitch checked={showHidden} onChange={onShowHiddenChange} />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/30 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">Disks &amp; Places sidebar</div>
              <div className="text-[11px] text-zinc-400">Show drives, partitions, and pinned places</div>
            </div>
            <ToggleSwitch checked={showDisks} onChange={onShowDisksChange} />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/30 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">View mode</div>
              <div className="text-[11px] text-zinc-400">Table rows or icon grid</div>
            </div>
            <div className="flex overflow-hidden rounded-lg border border-white/15 text-xs">
              <button
                type="button"
                onClick={() => onViewModeChange("list")}
                className={`px-3 py-1 font-medium transition ${
                  viewMode === "list" ? "liquid-btn-primary" : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"
                }`}
              >
                List
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange("grid")}
                className={`px-3 py-1 font-medium transition ${
                  viewMode === "grid" ? "liquid-btn-primary" : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"
                }`}
              >
                Grid
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-black/30 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">Default sort</div>
              <div className="text-[11px] text-zinc-400">Column and order</div>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={sortKey}
                onChange={(e) => onSortKeyChange(e.target.value as SortKey)}
                className="rounded-lg border border-white/15 bg-[#0d0d11] px-2.5 py-1 text-xs text-white outline-none focus:border-brand/70"
              >
                <option value="name">Name</option>
                <option value="owner">Owner</option>
                <option value="size">Size</option>
                <option value="mod_time">Modified</option>
              </select>
              <button
                type="button"
                onClick={() => onSortAscChange(!sortAsc)}
                className="rounded-lg border border-white/15 bg-white/[0.05] px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/10"
              >
                {sortAsc ? "Asc" : "Desc"}
              </button>
            </div>
          </div>
        </section>

        {/* Code Editor */}
        <section className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Code2 className="h-3.5 w-3.5 text-brand" />
            <span>Code Editor</span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/30 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">Word wrap</div>
              <div className="text-[11px] text-zinc-400">Wrap long lines inside the editor</div>
            </div>
            <ToggleSwitch checked={editorWordWrap} onChange={onEditorWordWrapChange} />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/30 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">Editor font size</div>
              <div className="text-[11px] text-zinc-400">11px – 22px</div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={11}
                max={22}
                value={editorFontSize}
                onChange={(e) => onEditorFontSizeChange(Number(e.target.value))}
                className="w-24 accent-brand"
              />
              <span className="w-9 text-right font-mono text-xs text-white">{editorFontSize}px</span>
            </div>
          </div>
        </section>

        {/* Media Playback */}
        <section className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Film className="h-3.5 w-3.5 text-brand" />
            <span>Media Playback</span>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-black/30 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">Default video stream mode</div>
              <div className="text-[11px] text-zinc-400">Direct uses zero server CPU; 720p/480p uses HLS</div>
            </div>
            <select
              value={mediaQuality}
              onChange={(e) => onMediaQualityChange(e.target.value as PreferredMediaQuality)}
              className="rounded-lg border border-white/15 bg-[#0d0d11] px-2.5 py-1 text-xs text-white outline-none focus:border-brand/70"
            >
              <option value="auto">Auto</option>
              <option value="direct">Direct (Zero CPU)</option>
              <option value="720p">720p HLS</option>
              <option value="480p">480p Low Load</option>
            </select>
          </div>
        </section>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={onResetDefaults}
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to Defaults
          </button>

          <button
            type="button"
            onClick={onClose}
            className="liquid-btn-primary rounded-xl px-5 py-2 text-xs font-semibold"
          >
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
