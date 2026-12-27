import {
  SiAlmalinux,
  SiAlmalinuxHex,
  SiAlpinelinux,
  SiAlpinelinuxHex,
  SiArchlinux,
  SiArchlinuxHex,
  SiCentos,
  SiCentosHex,
  SiDebian,
  SiDebianHex,
  SiFedora,
  SiFedoraHex,
  SiGentoo,
  SiGentooHex,
  SiKalilinux,
  SiKalilinuxHex,
  SiLinux,
  SiLinuxmint,
  SiLinuxmintHex,
  SiManjaro,
  SiManjaroHex,
  SiNixos,
  SiNixosHex,
  SiOpensuse,
  SiOpensuseHex,
  SiPopos,
  SiPoposHex,
  SiRaspberrypi,
  SiRaspberrypiHex,
  SiRedhat,
  SiRedhatHex,
  SiRockylinux,
  SiRockylinuxHex,
  SiUbuntu,
  SiUbuntuHex,
} from "@icons-pack/react-simple-icons";

interface OsLogoProps {
  osId?: string;
  osIdLike?: string;
  className?: string;
}

const DISTRO_MAP: Array<{
  keys: string[];
  Icon: React.ComponentType<{ size?: number | string; color?: string; className?: string }>;
  color: string;
}> = [
  { keys: ["ubuntu"], Icon: SiUbuntu, color: SiUbuntuHex },
  { keys: ["pop"], Icon: SiPopos, color: SiPoposHex },
  { keys: ["linuxmint", "mint"], Icon: SiLinuxmint, color: SiLinuxmintHex },
  { keys: ["kali"], Icon: SiKalilinux, color: SiKalilinuxHex },
  { keys: ["debian"], Icon: SiDebian, color: SiDebianHex },
  { keys: ["manjaro"], Icon: SiManjaro, color: SiManjaroHex },
  { keys: ["arch"], Icon: SiArchlinux, color: SiArchlinuxHex },
  { keys: ["fedora"], Icon: SiFedora, color: SiFedoraHex },
  { keys: ["rocky"], Icon: SiRockylinux, color: SiRockylinuxHex },
  { keys: ["almalinux", "alma"], Icon: SiAlmalinux, color: SiAlmalinuxHex },
  { keys: ["centos"], Icon: SiCentos, color: SiCentosHex },
  { keys: ["rhel", "redhat"], Icon: SiRedhat, color: SiRedhatHex },
  { keys: ["opensuse", "suse"], Icon: SiOpensuse, color: SiOpensuseHex },
  { keys: ["alpine"], Icon: SiAlpinelinux, color: SiAlpinelinuxHex },
  { keys: ["gentoo"], Icon: SiGentoo, color: SiGentooHex },
  { keys: ["nixos", "nix"], Icon: SiNixos, color: SiNixosHex },
  { keys: ["raspbian", "raspberry"], Icon: SiRaspberrypi, color: SiRaspberrypiHex },
];

export default function OsLogo({
  osId = "",
  osIdLike = "",
  className = "h-10 w-10",
}: OsLogoProps) {
  const id = osId.toLowerCase();
  const like = osIdLike.toLowerCase();

  const match =
    DISTRO_MAP.find((d) => d.keys.some((k) => id.includes(k))) ??
    DISTRO_MAP.find((d) => d.keys.some((k) => like.includes(k)));

  if (match) {
    const { Icon, color } = match;
    return <Icon color={color} className={className} />;
  }

  return <SiLinux color="#f5f5f7" className={className} />;
}
