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

export type OptionCategory =
  | 'link_type'
  | 'wireless_security'
  | 'vpn_protocol'
  | 'hardware_type'
  | 'device_status'
  | 'component_category'
  | 'drive_type'
  | 'drive_interface'
  | 'drive_status'
  | 'purchase_category'
  | 'purchase_status'
  | 'wishlist_role'
  | 'wishlist_status';
export type LineStyle = 'solid' | 'dashed' | 'dotted' | 'long-dash';

export interface OptionItem {
  id: number;
  category: OptionCategory;
  name: string;
  color?: string | null;
  line_style?: LineStyle | null;
  sort_order?: number;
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
  status?: string;
  hardware_type?: string | null;
  os?: string | null;
  location?: string | null;
  hardware_tracked?: boolean;
  hardware_sort_order?: number;
  site_name?: string | null;
  rack_name?: string | null;
  primary_ip_address?: string | null;
  parent_device_name?: string | null;
  ip_count: number;
  child_count: number;
  component_count?: number;
  drive_count?: number;
  total_linked_cost?: number;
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

export interface StorageBreakdownItem {
  drive_type: string;
  count: number;
  capacity_gb: number;
}

export interface DashboardHardwareSummary {
  tracked_devices: number;
  active_devices: number;
  total_components: number;
  total_drives: number;
  total_capacity_gb: number;
  drives_in_use: number;
  drives_spare: number;
  storage_by_type: StorageBreakdownItem[];
  health_counts: Record<string, number>;
  total_transactions: number;
  total_spent: number;
  total_sold: number;
  net_cost: number;
  wishlist_count: number;
  wishlist_active_budget: number;
  wishlist_high_priority: number;
  currency_symbol: string;
  currency_code: string;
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
  hardware_summary?: DashboardHardwareSummary;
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

export type UserRole = 'admin' | 'user';

export interface User {
  id: number;
  username: string;
  email?: string | null;
  full_name?: string | null;
  role: UserRole;
  is_active: boolean;
  workspace_key?: string;
  last_login_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceTarget {
  id: number;
  username: string;
  full_name?: string | null;
  role: UserRole;
}

export interface AuthStatus {
  auth_enabled: boolean;
  needs_setup: boolean;
  allow_registration?: boolean;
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

export interface LinkedDriveRef {
  id: number;
  name: string;
}

export interface LinkedTxSummary {
  id: number;
  item_name: string;
  cost: number;
  quantity: number;
  sold_price?: number | null;
  purchase_date: string;
  vendor: string;
  status: string;
  linked_device_id?: number | null;
  linked_component_id?: number | null;
}

export interface LinkedSubitemSummary {
  id: number;
  transaction_id: number;
  name: string;
  category: string;
  quantity: number;
  status: string;
  linked_device_id?: number | null;
  linked_component_id?: number | null;
  bundle_name: string;
  bundle_cost: number;
  purchase_date: string;
  vendor: string;
}

export interface DeviceComponent {
  id: number;
  device_id: number;
  category: string;
  model_spec: string;
  summary: string;
  quantity: number;
  custom_fields: CustomFields;
  sort_order: number;
  created_at: string;
  updated_at: string;
  linked_transactions: LinkedTxSummary[];
  linked_subitems: LinkedSubitemSummary[];
}

export interface SmartAttribute {
  id: string;
  name: string;
  value: string;
  raw?: string | null;
}

export interface SmartSnapshot {
  id: number;
  drive_id: number;
  recorded_at: string;
  health_status: 'PASSED' | 'WARNING' | 'FAILED' | 'UNKNOWN' | string;
  temperature_c?: number | null;
  power_on_hours?: number | null;
  power_cycle_count?: number | null;
  wear_level_pct?: number | null;
  reallocated_sectors?: number | null;
  pending_sectors?: number | null;
  data_units_written_tb?: number | null;
  raw_format: string;
  raw_payload: string;
  parsed_attributes: SmartAttribute[];
}

export interface SmartInspectCandidate {
  index: number;
  model?: string | null;
  serial_number?: string | null;
  capacity_gb?: number | null;
  health_status: string;
  temperature_c?: number | null;
  power_on_hours?: number | null;
  raw_format: string;
}

export interface SmartInspectResult {
  count: number;
  recommended_index: number;
  candidates: SmartInspectCandidate[];
}

export interface StorageDrive {
  id: number;
  name: string;
  model: string;
  drive_type: string;
  interface: string;
  capacity_gb: number;
  capacity_label: string;
  serial_number: string;
  device_id?: number | null;
  linked_transaction_id?: number | null;
  linked_subitem_id?: number | null;
  status: string;
  description: string;
  custom_fields: CustomFields;
  created_at: string;
  updated_at: string;
  device_name?: string | null;
  linked_transaction_name?: string | null;
  linked_transaction_cost?: number | null;
  linked_transaction_date?: string | null;
  linked_subitem_name?: string | null;
  latest_smart?: SmartSnapshot | null;
}

export interface StorageDriveSummary {
  id: number;
  name: string;
  model: string;
  drive_type: string;
  capacity_gb: number;
  capacity_label: string;
  status: string;
  latest_health: string;
  latest_temp_c?: number | null;
}

export interface HardwareDevice extends Device {
  components: DeviceComponent[];
  assigned_drives: StorageDriveSummary[];
  linked_transactions: LinkedTxSummary[];
  linked_subitems: LinkedSubitemSummary[];
}

export interface TransactionSubitem {
  id: number;
  transaction_id: number;
  name: string;
  category: string;
  quantity: number;
  sold_price?: number | null;
  sold_date: string;
  buyer_notes: string;
  status: string;
  linked_device_id?: number | null;
  linked_component_id?: number | null;
  linked_device_name?: string | null;
  linked_component_category?: string | null;
  linked_component_spec?: string | null;
  linked_drives: LinkedDriveRef[];
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Transaction {
  id: number;
  item_name: string;
  category: string;
  quantity: number;
  cost: number;
  sold_price?: number | null;
  purchase_date: string;
  sold_date: string;
  vendor: string;
  status: string;
  description: string;
  linked_device_id?: number | null;
  linked_component_id?: number | null;
  linked_device_name?: string | null;
  linked_component_category?: string | null;
  linked_component_spec?: string | null;
  custom_fields: CustomFields;
  sort_order: number;
  created_at: string;
  updated_at: string;
  linked_drives: LinkedDriveRef[];
  subitems: TransactionSubitem[];
  subitems_sold_total: number;
  effective_sold_price?: number | null;
}

export interface WishlistItem {
  id: number;
  name: string;
  role: string;
  brand: string;
  model: string;
  estimated_cost?: number | null;
  priority: 'High' | 'Medium' | 'Low';
  status: string;
  url: string;
  description: string;
  custom_fields: CustomFields;
  created_at: string;
  updated_at: string;
}

export type FieldDefEntityType = 'device' | 'component' | 'transaction' | 'drive' | 'wishlist';

export interface CustomFieldDef {
  id: number;
  entity_type: FieldDefEntityType;
  field_name: string;
  field_type: 'text' | 'number' | 'url' | 'date';
  unit: string;
  sort_order: number;
  created_at: string;
}

export interface AppSettings {
  currency_symbol: string;
  currency_code: string;
  compact_tables: string;
  [key: string]: string;
}

export interface HTNodeMatchCandidate {
  device_id: number;
  name: string;
  role: string;
  primary_ip?: string | null;
  model?: string | null;
  score: number;
  reason: string;
}

export interface HTNodePreview {
  ht_id: string;
  name: string;
  node_role: string;
  node_type: string;
  status: string;
  ip_address: string;
  os: string;
  location: string;
  component_count: number;
  drive_count: number;
  linked_tx_count: number;
  confidence: 'high' | 'medium' | 'low' | 'none';
  suggested_action: 'merge' | 'create' | 'skip';
  suggested_device_id?: number | null;
  suggest_backfill_model: boolean;
  match_reason: string;
  candidates: HTNodeMatchCandidate[];
}

export interface HTUnlinkedTxPreview {
  ht_id: string;
  item_name: string;
  category: string;
  cost: number;
  purchase_date: string;
  vendor: string;
  status: string;
  suggested_device_id?: number | null;
  suggested_device_name?: string | null;
  confidence: 'high' | 'medium' | 'low' | 'none';
  match_reason: string;
  is_duplicate: boolean;
}

export interface HTUnlinkedDrivePreview {
  ht_id: string;
  name: string;
  model: string;
  drive_type: string;
  capacity_label: string;
  serial_number: string;
  status: string;
  suggested_device_id?: number | null;
  suggested_device_name?: string | null;
  confidence: 'high' | 'medium' | 'low' | 'none';
  match_reason: string;
  is_duplicate: boolean;
}

export interface HTCoreDeviceOption {
  id: number;
  name: string;
  role: string;
  site_id: number;
  site_name?: string | null;
  primary_ip?: string | null;
  manufacturer?: string | null;
  model?: string | null;
}

export interface HTImportPreviewResponse {
  counts: Record<string, number>;
  node_previews: HTNodePreview[];
  unlinked_tx_previews: HTUnlinkedTxPreview[];
  unlinked_drive_previews: HTUnlinkedDrivePreview[];
  duplicate_wishlist_ids: string[];
  physical_devices: HTCoreDeviceOption[];
  default_site_id?: number | null;
}

export interface HTNodeMappingDecision {
  ht_id: string;
  action: 'merge' | 'create' | 'skip';
  target_device_id?: number | null;
  site_id?: number | null;
  role?: string | null;
  backfill_model: boolean;
}

export interface HTDeviceLinkDecision {
  ht_id: string;
  target_device_id?: number | null;
  backfill_model: boolean;
  skip: boolean;
}

export interface HTImportCommitRequest {
  payload: Record<string, any>;
  node_mappings: HTNodeMappingDecision[];
  unlinked_tx_links: HTDeviceLinkDecision[];
  unlinked_drive_links: HTDeviceLinkDecision[];
  skip_duplicate_wishlist_ids: string[];
  import_options: boolean;
  import_field_defs: boolean;
  import_settings: boolean;
}

export interface HTImportCommitResponse {
  status: string;
  pre_import_snapshot: string;
  imported: Record<string, number>;
}


