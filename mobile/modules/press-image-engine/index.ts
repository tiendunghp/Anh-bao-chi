import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativeProcessOptions {
  preset: 'standard' | 'lowlight' | 'portrait';
  autoStraighten: boolean;
  autoLight: boolean;        // Shadows ↑, Highlights ↓ balanced exposure
  colorAdjust: number;       // 0..100, default 5
  denoiseSharpen: number;    // 0..100, default 100
  skinSmooth: number;        // 0..100, default 100 (anti-yellow/red -> white-pink)
  longEdge: number;          // 0 = keep original
  jpegQuality: number;       // 70..98
  preserveExif: boolean;
  watermarkEnabled: boolean;
  watermarkType: 'text' | 'image';
  watermarkText: string;
  watermarkImageUri: string;
  watermarkPosition: 'br' | 'bl' | 'tr' | 'tl';
  watermarkOpacity: number;  // 20..100
  outputFilename: string;
}

export interface NativeProcessResult {
  outputUri: string;
  outputFilename: string;
  outputBytes: number;
  width: number;
  height: number;
  rotationAppliedDeg: number;
  facesLocked: number;
  textRegionsLocked: number;
  iccProfile: string;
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
