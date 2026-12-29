export interface UserIdentity {
  username: string;
  uid: number;
  gid: number;
  home_dir: string;
  shell: string;
  is_admin: boolean;
}

export interface MetricsSnapshot {
  hostname: string;
  os: string;
  os_id: string;
  os_id_like?: string;
  arch: string;
  distribution: string;
  kernel: string;
  last_update: string;
  last_login: string;
  num_cpu: number;
  cpu_percent: number;
  load_1: string;
  load_5: string;
  load_15: string;
  uptime_sec: number;
  mem_total_kb: number;
  mem_avail_kb: number;
  disk_total_gb: number;
  disk_used_gb: number;
  model?: string;
  machine_id?: string;
  system_time?: string;
  perf_profile?: string;
}

export interface FileEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  mode: string;
  octal_mode: string;
  owner: string;
  group: string;
  mod_time: number;
}

export interface SystemUser {
  username: string;
  uid: number;
  gid: number;
  comment: string;
  home_dir: string;
  shell: string;
  groups?: string[] | null;
  is_system: boolean;
}

export interface SystemGroup {
  name: string;
  gid: number;
  members: string[] | null;
}
