export type SubnetStatus = 'active' | 'reserved' | 'planned';
export type IPStatus = 'static' | 'dhcp' | 'reserved' | 'deprecated';
export type DeviceRole = string;
export type LinkType = string;
export type WirelessSecurity = string;
export type VPNProtocol = string;
export type CustomFields = Record<string, string>;

export interface Site {
  id: number;
  name: string;
  location?: string | null;
  description?: string | null;
  custom_fields?: CustomFields;
  created_at: string;
  updated_at: string;
  rack_count: number;
  vlan_count: number;
  subnet_count: number;
  device_count: number;
}

export interface Rack {
  id: number;
  name: string;
  site_id: number;
  total_u_height: number;
  description?: string | null;
  custom_fields?: CustomFields;
  site_name?: string | null;
  used_u: number;
  device_count: number;
}

export interface VLAN {
  id: number;
  vlan_id: number;
  name: string;
  description?: string | null;
  site_id: number;
  color: string;
  custom_fields?: CustomFields;
  site_name?: string | null;
  subnet_count: number;
}

export interface Subnet {
  id: number;
  cidr: string;
  ip_version: 4 | 6;
  site_id: number;
  vlan_id?: number | null;
  gateway_ip?: string | null;
  dhcp_start?: string | null;
  dhcp_end?: string | null;
  status: SubnetStatus;
  description?: string | null;
  custom_fields?: CustomFields;
  site_name?: string | null;
  vlan_name?: string | null;
  vlan_tag?: number | null;
  vlan_color?: string | null;
  total_usable: number;
  total_usable_display: string;
  supports_grid: boolean;
  allocated_count: number;
  utilization_pct: number;
  next_available_ip?: string | null;
  network_address?: string | null;
  broadcast_address?: string | null;
  prefix_len: number;
}

export interface SubnetGridSlot {
  ip: string;
  status: 'free' | 'static' | 'dhcp' | 'reserved' | 'deprecated' | 'gateway' | 'dhcp_pool' | 'network' | 'broadcast';
  ip_record_id?: number | null;
  hostname?: string | null;
  mac_address?: string | null;
  device_id?: number | null;
  device_name?: string | null;
  interface_name?: string | null;
  access_url?: string | null;
  description?: string | null;
}

export interface SubnetGridResponse {
  subnet: Subnet;
  supports_grid: boolean;
  page: number;
  total_pages: number;
  page_cidr: string;
  slots: SubnetGridSlot[];
  allocated_ips: SubnetGridSlot[];
}

export interface IPAddress {
  id: number;
  ip_address: string;
  ip_int: number;
  ip_version: 4 | 6;
  subnet_id: number;
  status: IPStatus;
  hostname?: string | null;
  mac_address?: string | null;
  device_id?: number | null;
  interface_name?: string | null;
  access_url?: string | null;
  description?: string | null;
  custom_fields?: CustomFields;
  subnet_cidr?: string | null;
  site_name?: string | null;
  device_name?: string | null;
}

export interface DeviceRoleOption {
  id: number;
  name: string;
}

export type OptionCategory = 'link_type' | 'wireless_security' | 'vpn_protocol';
export type LineStyle = 'solid' | 'dashed' | 'dotted' | 'long-dash';

export interface OptionItem {
  id: number;
  category: OptionCategory;
  name: string;
  color?: string | null;
  line_style?: LineStyle | null;
}

export interface Device {
  id: number;
  name: string;
  role: DeviceRole;
  manufacturer?: string | null;
  model?: string | null;
  serial_number?: string | null;
  mac_address?: string | null;
  site_id: number;
  rack_id?: number | null;
  rack_u_position?: number | null;
  rack_u_height: number;
  primary_ip_id?: number | null;
  management_url?: string | null;
  parent_device_id?: number | null;
  color?: string | null;
  notes?: string | null;
  custom_fields?: CustomFields;
  site_name?: string | null;
  rack_name?: string | null;
  primary_ip_address?: string | null;
  parent_device_name?: string | null;
  ip_count: number;
  child_count: number;
}

export type HandlePosition = 'top' | 'right' | 'bottom' | 'left';

export interface Link {
  id: number;
  source_device_id: number;
  source_device_name?: string | null;
  source_interface: string;
  source_handle?: HandlePosition | null;
  target_device_id: number;
  target_device_name?: string | null;
  target_interface: string;
  target_handle?: HandlePosition | null;
  link_type: LinkType;
  speed?: string | null;
  untagged_vlan_id?: number | null;
  untagged_vlan_name?: string | null;
  tagged_vlan_ids: number[];
  tagged_vlan_tags: number[];
  notes?: string | null;
  custom_fields?: CustomFields;
}

export interface WirelessSSID {
  id: number;
  ssid: string;
  security: WirelessSecurity;
  bands: string[];
  vlan_id?: number | null;
  vlan_name?: string | null;
  vlan_tag?: number | null;
  site_id: number;
  site_name?: string | null;
  ap_device_ids: number[];
  ap_device_names: string[];
  hidden: boolean;
  notes?: string | null;
  custom_fields?: CustomFields;
}

export interface VPNPeer {
  name: string;
  tunnel_ip?: string | null;
  public_key?: string | null;
  allowed_ips?: string | null;
  notes?: string | null;
}

export interface VPN {
  id: number;
  name: string;
  protocol: VPNProtocol;
  tunnel_subnet?: string | null;
  endpoint?: string | null;
  listen_port?: number | null;
  gateway_device_id?: number | null;
  gateway_device_name?: string | null;
  peers: VPNPeer[];
  notes?: string | null;
  custom_fields?: CustomFields;
}

export interface AuditLog {
  id: number;
  action: string;
  entity_type: string;
  entity_id?: number | null;
  summary: string;
  created_at: string;
}

export interface DashboardResponse {
  total_sites: number;
  total_racks: number;
  total_vlans: number;
  total_subnets: number;
  total_ips: number;
  total_devices: number;
  total_links: number;
  total_ssids: number;
  total_vpns: number;
  subnets: Subnet[];
  recent_changes: AuditLog[];
}

export interface SearchResultItem {
  entity_type: string;
  id: number;
  title: string;
  subtitle: string;
  href: string;
}

export type TopologyMode = 'physical' | 'logical' | 'rack' | 'site';
export type LayoutDirection = 'DOWN' | 'RIGHT' | 'COMPACT';
export type AnnotationKind = 'zone' | 'note';

export interface TopologyAnnotation {
  id: number;
  view_mode: TopologyMode;
  scope_key: string;
  kind: AnnotationKind;
  label: string;
  text?: string | null;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TopologyView {
  id: number;
  name: string;
  description?: string | null;
  view_mode: TopologyMode;
  layout_direction: LayoutDirection;
  filters: Record<string, any>;
  positions: Record<string, { x: number; y: number; width?: number; height?: number }>;
  annotations: Array<Record<string, any>>;
  created_at: string;
  updated_at: string;
}

export interface TopologyResponse {
  mode: TopologyMode;
  scope_key: string;
  has_saved_layout: boolean;
  nodes: Array<{
    id: string;
    type: string;
    position: { x: number; y: number };
    width?: number;
    height?: number;
    parentId?: string;
    data: Record<string, any>;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    label?: string;
    type?: string;
    animated?: boolean;
    data?: Record<string, any>;
  }>;
  annotations: TopologyAnnotation[];
}

export type UserRole = 'admin' | 'editor' | 'viewer';

export interface User {
  id: number;
  username: string;
  email?: string | null;
  full_name?: string | null;
  role: UserRole;
  is_active: boolean;
  last_login_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthStatus {
  auth_enabled: boolean;
  needs_setup: boolean;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface BackupSnapshotMeta {
  filename: string;
  created_at: string;
  size_bytes: number;
  device_count: number;
  ip_count: number;
  subnet_count: number;
}


