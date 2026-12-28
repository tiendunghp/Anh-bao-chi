import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativeProcessOptions {
  preset: 'standard' | 'lowlight' | 'portrait';
  autoStraighten: boolean;
  colorAdjust: number;       // 0..100
  denoiseSharpen: number;    // 0..100
  skinSmooth: number;        // 0..100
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
