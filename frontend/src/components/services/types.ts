export type ServiceAction = "start" | "stop" | "restart" | "reload" | "enable" | "disable";

export interface ServiceItem {
  name: string;
  load_state: string;
  active_state: string;
  sub_state: string;
  enabled: string;
  autostart: boolean;
  is_custom?: boolean;
  description: string;
}

export interface ServiceDetails {
  description: string;
  fragment_path: string;
  active_since: string;
  memory_bytes: number;
  main_pid: string;
  tasks: string;
  requires: string[];
  wants: string[];
  wanted_by: string[];
  consists_of: string[];
  conflicts: string[];
  before: string[];
  after: string[];
}
