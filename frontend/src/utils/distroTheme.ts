const DISTRO_KEYS: Array<{ match: string[]; key: string }> = [
  { match: ["ubuntu"], key: "ubuntu" },
  { match: ["fedora"], key: "fedora" },
  { match: ["arch"], key: "arch" },
  { match: ["debian"], key: "debian" },
  { match: ["manjaro"], key: "manjaro" },
  { match: ["linuxmint", "mint"], key: "mint" },
  { match: ["opensuse", "suse"], key: "opensuse" },
  { match: ["kali"], key: "kali" },
  { match: ["nixos", "nix"], key: "nixos" },
  { match: ["rhel", "redhat", "centos", "rocky", "almalinux", "alma"], key: "rhel" },
  { match: ["pop"], key: "pop" },
  { match: ["alpine"], key: "alpine" },
];

export function resolveDistroThemeKey(osId = "", osIdLike = ""): string {
  const id = osId.toLowerCase();
  const like = osIdLike.toLowerCase();
  const match =
    DISTRO_KEYS.find((d) => d.match.some((k) => id.includes(k))) ??
    DISTRO_KEYS.find((d) => d.match.some((k) => like.includes(k)));
  return match?.key ?? "ubuntu";
}

export function applyDistroTheme(osId = "", osIdLike = ""): string {
  const key = resolveDistroThemeKey(osId, osIdLike);
  document.documentElement.dataset.distro = key;
  return key;
}
