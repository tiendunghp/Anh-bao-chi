export type ThemeMode = 'light' | 'dark' | 'system';
export type VisualStyle = 'glass' | 'standard';
export type PresetName = 'standard' | 'lowlight' | 'portrait';
export type WatermarkType = 'text' | 'image';
export type WatermarkPosition = 'br' | 'bl' | 'tr' | 'tl';

export interface WatermarkConfig {
  enabled: boolean;
  type: WatermarkType;
  text: string;
  image_local_uri?: string | null;
  image_filename?: string | null;
  position: WatermarkPosition;
  opacity: number; // 20..100
}

export interface ProcessingOptions {
  preset: PresetName;
  auto_straighten: boolean;
  auto_light: boolean;      // Shadows ↑, Highlights ↓ balanced exposure
  color_adjust: number;     // 0..100, default 5
  denoise_sharpen: number;  // 0..100, default 100
  skin_smooth: number;      // 0..100, default 100 (Canon white-pink, anti-yellow/red)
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

export interface LocalQueueItem {
  localId: string;
  kind: 'image' | 'raw' | 'drive_link';
  name: string;
  format: string;
  uri?: string;
  mimeType?: string;
  sizeBytes?: number;
  driveSourceUrl?: string;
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

export const DEFAULT_PROCESSING_OPTIONS: ProcessingOptions = {
  preset: 'standard',
  auto_straighten: true,
  auto_light: true,
  color_adjust: 5,
  denoise_sharpen: 100,
  skin_smooth: 100,
  long_edge: 2048,
  jpeg_quality: 88,
  preserve_exif: true,
  file_prefix: '',
  rename_base: '',
  watermark: {
    enabled: false,
    type: 'text',
    text: '',
    image_local_uri: null,
    image_filename: null,
    position: 'br',
    opacity: 80,
  },
};
