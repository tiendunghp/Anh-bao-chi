export type ThemeMode = 'light' | 'dark' | 'system';
export type VisualStyle = 'glass' | 'standard';
export type PresetName = 'standard' | 'lowlight' | 'portrait';
export type WatermarkType = 'text' | 'image';
export type WatermarkPosition = 'br' | 'bl' | 'tr' | 'tl';

export interface WatermarkConfig {
  enabled: boolean;
  type: WatermarkType;
  text: string;
  image_id: string | null;
  image_local_uri?: string | null;
  image_filename?: string | null;
  position: WatermarkPosition;
  opacity: number; // 20..100
}

export interface ProcessingOptions {
  preset: PresetName;
  auto_straighten: boolean;
  auto_light: boolean;      // Shadows ↑, Highlights ↓ balanced exposure
  color_adjust: number;     // 0..100, default 10
  denoise_sharpen: number;  // 0..100, default 80
  skin_smooth: number;      // 0..100, default 80 (Canon rosy-fair smooth skin)
  long_edge: number | null; // 1600 | 2048 | 3000 | null (original)
  jpeg_quality: number;     // default 88
  preserve_exif: boolean;
  file_prefix: string;
  rename_base: string;      // Optional custom output base name (no _sRGB suffix)
  watermark: WatermarkConfig;
}

export interface DriveAccountSummary {
  id: string;
  email: string;
  display_name: string;
  initials: string;
  connected_at: string;
}

export interface DriveFolderInfo {
  id: string;
  name: string;
  web_view_link: string | null;
  is_public: boolean;
}

export interface DriveDestination {
  account_id: string;
  folder_id: string;
  make_public: boolean;
}

export interface LocalQueueItem {
  localId: string;
  kind: 'image' | 'raw' | 'drive_link';
  name: string;
  format: string;
  uri?: string;
  mimeType?: string;
  sizeBytes?: number;
  driveSourceUrl?: string;
  jobId?: string;
  remoteItemId?: string;
  status: 'queued' | 'processing' | 'done' | 'failed';
  stepLabel: string;
  progress: number;
  beforeUrl?: string;
  afterUrl?: string;
  outputFilename?: string;
  outputBytes?: number;
  rotationAppliedDeg?: number;
  facesLocked?: number;
  textRegionsLocked?: number;
  driveWebLink?: string;
  error?: string;
}

export interface BackendJobItem {
  id: string;
  original_filename: string;
  source_format: string;
  input_bytes: number;
  status: 'queued' | 'processing' | 'done' | 'failed';
  step_label: string;
  progress: number;
  output_filename: string | null;
  output_bytes: number | null;
  rotation_applied_deg: number;
  faces_locked: number;
  text_regions_locked: number;
  icc_profile: string;
  before_url: string | null;
  after_url: string | null;
  drive_file_id: string | null;
  drive_web_link: string | null;
  error: string | null;
}

export interface BackendBatchJob {
  id: string;
  created_at: string;
  source_type: 'upload' | 'drive_folder';
  source_drive_url: string | null;
  destination_folder_link: string | null;
  status: 'queued' | 'processing' | 'completed' | 'completed_with_errors' | 'failed';
  total_items: number;
  completed_items: number;
  failed_items: number;
  items: BackendJobItem[];
  error: string | null;
}

export const DEFAULT_PROCESSING_OPTIONS: ProcessingOptions = {
  preset: 'standard',
  auto_straighten: true,
  auto_light: true,
  color_adjust: 10,
  denoise_sharpen: 80,
  skin_smooth: 80,
  long_edge: 2048,
  jpeg_quality: 88,
  preserve_exif: true,
  file_prefix: '',
  rename_base: '',
  watermark: {
    enabled: false,
    type: 'text',
    text: '',
    image_id: null,
    image_local_uri: null,
    image_filename: null,
    position: 'br',
    opacity: 80,
  },
};
