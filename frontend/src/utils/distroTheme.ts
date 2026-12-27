interface BrandPalette {
  brand1: string;
  brand2: string;
  rgb: string;
}

const DISTRO_THEMES: Array<{ keys: string[]; palette: BrandPalette }> = [
  {
    keys: ["ubuntu"],
    palette: { brand1: "#f97316", brand2: "#f59e0b", rgb: "249, 115, 22" },
  },
  {
    keys: ["fedora"],
    palette: { brand1: "#3b82f6", brand2: "#2563eb", rgb: "59, 130, 246" },
  },
  {
    keys: ["arch"],
    palette: { brand1: "#38bdf8", brand2: "#0284c7", rgb: "56, 189, 248" },
  },
  {
    keys: ["debian"],
    palette: { brand1: "#f43f5e", brand2: "#e11d48", rgb: "244, 63, 94" },
  },
  {
    keys: ["manjaro", "linuxmint", "mint", "opensuse", "suse"],
    palette: { brand1: "#10b981", brand2: "#059669", rgb: "16, 185, 129" },
  },
  {
    keys: ["kali", "nixos", "nix"],
    palette: { brand1: "#6366f1", brand2: "#4f46e5", rgb: "99, 102, 241" },
  },
  {
    keys: ["rhel", "redhat", "centos", "rocky", "almalinux", "alma"],
    palette: { brand1: "#ef4444", brand2: "#dc2626", rgb: "239, 68, 68" },
  },
  {
    keys: ["pop"],
    palette: { brand1: "#06b6d4", brand2: "#0891b2", rgb: "6, 182, 212" },
  },
  {
    keys: ["alpine"],
    palette: { brand1: "#0ea5e9", brand2: "#0369a1", rgb: "14, 165, 233" },
  },
];

const DEFAULT_PALETTE: BrandPalette = {
  brand1: "#f97316",
  brand2: "#f59e0b",
  rgb: "249, 115, 22",
};

export function getDistroPalette(osId = "", osIdLike = ""): BrandPalette {
  const id = osId.toLowerCase();
  const like = osIdLike.toLowerCase();
  const match =
    DISTRO_THEMES.find((t) => t.keys.some((k) => id.includes(k))) ??
    DISTRO_THEMES.find((t) => t.keys.some((k) => like.includes(k)));
  return match?.palette ?? DEFAULT_PALETTE;
}

export function applyDistroTheme(osId = "", osIdLike = ""): BrandPalette {
  const p = getDistroPalette(osId, osIdLike);
  const root = document.documentElement.style;
  root.setProperty("--brand-1", p.brand1);
  root.setProperty("--brand-2", p.brand2);
  root.setProperty("--brand-rgb", p.rgb);
  return p;
}
