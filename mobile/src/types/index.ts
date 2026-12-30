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
  auto_light: boolean;          // Step 1: Balance environment light first (Shadows ↑, Highlights ↓)
  shadow_lift: number;          // 0..100, default 30 (manual Shadow lift when auto_light is OFF)
  highlight_recover: number;    // 0..100, default 30 (manual Highlight recovery when auto_light is OFF)
  color_temp_k: number | null;  // Kelvin WB (2800..7500K, null = keep original; default 4800K on all tabs)
  dehaze: number;               // 0..100, default 10 (Khử khói - mù / Dehaze)
  color_adjust: number;         // 0..100, default 10
  denoise: number;              // 0..100, default 80 (95 in Sự kiện tối)
  sharpen: number;              // 0..100, default 10 (subject-selective sharpening)
  texture: number;              // 0..100, default 5 (Chi tiết bề mặt / Texture)
  clarity: number;              // 0..100, default 5 (Độ trong nổi khối / Clarity)
  skin_brighten: number;        // 0..100, default 20 (Orange channel luminance lift)
  skin_smooth: number;          // 0..100, default 50
  blemish_removal: number;      // 0..100, default 30 on all tabs (Xoá mụn, mụn ruồi)
  face_contour: number;         // 0..100, default 0 (30 in Chân dung — Đánh khối mặt)
  makeup: number;               // 0..100, default 0 (30 in Chân dung — Trang điểm)
  reduce_lowlight_cast: boolean;// Default true: reduce red & yellow skin cast in low-light scenes
  long_edge: number | null;     // 1200..4096 | custom | null (original)
  jpeg_quality: number;         // default 95 (auto 100% + Gốc for photos < 3MB)
  preserve_exif: boolean;
  file_prefix: string;
  rename_base: string;          // Optional custom output base name (no _sRGB suffix)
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

export interface PhotoExifInfo {
  cameraMake?: string;
  cameraModel?: string;
  lensModel?: string;
  focalLength?: string;
  fNumber?: string;
  exposureTime?: string;
  iso?: string;
  dateTimeOriginal?: string;
  whiteBalance?: string;
  flash?: string;
  dpi?: string;
  colorSpace?: string;
  software?: string;
}

export interface LocalQueueItem {
  localId: string;
  kind: 'image' | 'raw' | 'drive_link';
  name: string;
  format: string;
  uri?: string;
  mimeType?: string;
  sizeBytes?: number;
  originalWidth?: number;
  originalHeight?: number;
  originalLongEdge?: number;
  originalBytes?: number;
  driveSourceUrl?: string;
  status: 'queued' | 'processing' | 'done' | 'failed';
  stepLabel: string;
  progress: number;
  beforeUrl?: string;
  afterUrl?: string;
  outputFilename?: string;
  outputBytes?: number;
  outputWidth?: number;
  outputHeight?: number;
  outputLongEdge?: number;
  requestedLongEdge?: number | null;
  jpegQualityApplied?: number;
  smallPhotoAutoMax?: boolean;
  iccProfile?: string;
  sourceExif?: PhotoExifInfo;
  outputExif?: PhotoExifInfo;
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
  shadow_lift: 30,
  highlight_recover: 30,
  color_temp_k: 4800,
  dehaze: 10,
  color_adjust: 10,
  denoise: 80,
  sharpen: 10,
  texture: 5,
  clarity: 5,
  skin_brighten: 20,
  skin_smooth: 50,
  blemish_removal: 30,
  face_contour: 0,
  makeup: 0,
  reduce_lowlight_cast: true,
  long_edge: null, // Mặc định giữ nguyên độ phân giải Gốc để không bao giờ bị nhỏ ngoài ý muốn
  jpeg_quality: 95,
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
