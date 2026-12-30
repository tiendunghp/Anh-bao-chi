import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativeProcessOptions {
  preset: 'standard' | 'lowlight' | 'portrait';
  autoStraighten: boolean;
  autoLight: boolean;          // Shadows ↑, Highlights ↓ balanced exposure
  shadowLift: number;          // 0..100, default 30 (used when autoLight is false)
  highlightRecover: number;    // 0..100, default 30 (used when autoLight is false)
  colorTempK: number;          // 0 = keep original WB; 2800..7500 = Kelvin WB (default 4800)
  dehaze: number;              // 0..100, default 10 (Khử khói - mù / Dehaze)
  colorAdjust: number;         // 0..100, default 10
  denoise: number;             // 0..100, default 80 (95 in lowlight)
  sharpen: number;             // 0..100, default 10 (subject-selective sharpening)
  texture: number;             // 0..100, default 5 (Chi tiết bề mặt / Texture)
  clarity: number;             // 0..100, default 5 (Độ trong nổi khối / Clarity)
  skinBrighten: number;        // 0..100, default 20 (Orange channel luminance lift)
  skinSmooth: number;          // 0..100, default 50
  blemishRemoval: number;      // 0..100, default 30 (Xoá mụn, mụn ruồi on all tabs)
  faceContour: number;         // 0..100, default 0 (30 in portrait — Đánh khối mặt)
  makeup: number;              // 0..100, default 0 (30 in portrait — Trang điểm)
  reduceLowLightCast: boolean; // default true: reduce red & yellow cast on skin when low-light
  longEdge: number;            // 0 = keep original
  jpegQuality: number;         // 70..100 (default 95; auto 100% + Gốc for photos < 3MB)
  preserveExif: boolean;
  watermarkEnabled: boolean;
  watermarkType: 'text' | 'image';
  watermarkText: string;
  watermarkImageUri: string;
  watermarkPosition: 'br' | 'bl' | 'tr' | 'tl';
  watermarkOpacity: number;    // 20..100
  outputFilename: string;
}

export interface NativeExifSummary {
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

export interface NativeProcessResult {
  outputUri: string;
  outputFilename: string;
  outputBytes: number;
  width: number;
  height: number;
  outputLongEdge: number;
  originalWidth: number;
  originalHeight: number;
  originalLongEdge: number;
  originalBytes: number;
  requestedLongEdge: number;
  jpegQualityApplied: number;
  smallPhotoAutoMax: boolean;
  rotationAppliedDeg: number;
  facesLocked: number;
  textRegionsLocked: number;
  iccProfile: string;
  sourceExif?: NativeExifSummary;
  outputExif?: NativeExifSummary;
}

interface PressImageEngineNative {
  processImageAsync(inputUri: string, options: NativeProcessOptions): Promise<NativeProcessResult>;
  shareItemsAsync(fileUris: string[], message?: string): Promise<boolean>;
}

const NativeEngine = requireOptionalNativeModule<PressImageEngineNative>('PressImageEngine');

export function isNativePressEngineAvailable(): boolean {
  return NativeEngine !== null;
}

export async function processImageOnDevice(
  inputUri: string,
  options: NativeProcessOptions,
): Promise<NativeProcessResult> {
  if (!NativeEngine) {
    throw new Error('Native PressImageEngine chỉ khả dụng trên ứng dụng iOS đã biên dịch.');
  }
  return NativeEngine.processImageAsync(inputUri, options);
}

/**
 * Open native iOS Share Sheet (UIActivityViewController) with one or multiple local JPG files
 * and/or text/link so the user can send directly to Google Drive, Zalo, AirDrop, or Files.
 */
export async function shareFilesNative(fileUris: string[], message?: string): Promise<boolean> {
  if (!NativeEngine) {
    throw new Error('Chia sẻ nhiều file trực tiếp cần bản cài đặt iOS native.');
  }
  return NativeEngine.shareItemsAsync(fileUris, message);
}
