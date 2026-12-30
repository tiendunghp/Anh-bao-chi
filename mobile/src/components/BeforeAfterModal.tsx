import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Dimensions,
  GestureResponderEvent,
  Image,
  KeyboardAvoidingView,
  LayoutChangeEvent,
  Linking,
  Modal,
  PanResponder,
  Platform,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { isNativePressEngineAvailable, shareFilesNative } from '../../modules/press-image-engine';
import { useAppTheme } from '../theme/ThemeContext';
import { LocalQueueItem } from '../types';
import { GlassCard } from './GlassCard';

interface BeforeAfterModalProps {
  visible: boolean;
  item: LocalQueueItem | null;
  publicFolderLink: string | null;
  onRenameOutput: (localId: string, newFilename: string) => Promise<void>;
  onClose: () => void;
}

const ZOOM_PRESETS = [1, 2, 3, 5] as const;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function touchDistance(evt: GestureResponderEvent): number {
  const touches = evt.nativeEvent.touches;
  if (!touches || touches.length < 2) return 0;
  const dx = touches[0].pageX - touches[1].pageX;
  const dy = touches[0].pageY - touches[1].pageY;
  return Math.hypot(dx, dy);
}

interface ZoomablePhotoFrameProps {
  uri?: string;
  emptyText: string;
  zoom: number;
  panX: number;
  panY: number;
  maxZoom?: number;
  borderColor: string;
  borderWidth?: number;
  aspectRatio?: number;
  fullHeight?: boolean;
  onChangeTransform: (zoom: number, panX: number, panY: number) => void;
  onGestureActiveChange?: (active: boolean) => void;
}

const ZoomablePhotoFrame: React.FC<ZoomablePhotoFrameProps> = ({
  uri,
  emptyText,
  zoom,
  panX,
  panY,
  maxZoom = 6,
  borderColor,
  borderWidth = 1,
  aspectRatio = 4 / 3,
  fullHeight = false,
  onChangeTransform,
  onGestureActiveChange,
}) => {
  const [boxSize, setBoxSize] = useState({ width: 340, height: 255 });

  // Latest props in refs so PanResponder always reads fresh values without re-creating
  const stateRef = useRef({ zoom, panX, panY, boxW: 340, boxH: 255, maxZoom });
  stateRef.current = { zoom, panX, panY, boxW: boxSize.width, boxH: boxSize.height, maxZoom };

  const callbackRef = useRef({ onChangeTransform, onGestureActiveChange });
  callbackRef.current = { onChangeTransform, onGestureActiveChange };

  const gestureRef = useRef({
    startZoom: 1,
    startPanX: 0,
    startPanY: 0,
    pinchStartDist: 0,
    isPinching: false,
    moved: false,
    lastTapTs: 0,
  });

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setBoxSize({ width, height });
    }
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (evt) => {
          const touches = evt.nativeEvent.touches?.length ?? 0;
          return touches >= 2 || stateRef.current.zoom > 1.02;
        },
        onMoveShouldSetPanResponder: (evt, gs) => {
          const touches = evt.nativeEvent.touches?.length ?? 0;
          if (touches >= 2) return true;
          if (stateRef.current.zoom > 1.02 && (Math.abs(gs.dx) > 3 || Math.abs(gs.dy) > 3)) {
            return true;
          }
          return false;
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          const { zoom: z, panX: px, panY: py } = stateRef.current;
          const touches = evt.nativeEvent.touches?.length ?? 0;
          gestureRef.current.startZoom = z;
          gestureRef.current.startPanX = px;
          gestureRef.current.startPanY = py;
          gestureRef.current.moved = false;
          if (touches >= 2) {
            gestureRef.current.isPinching = true;
            gestureRef.current.pinchStartDist = Math.max(10, touchDistance(evt));
          } else {
            gestureRef.current.isPinching = false;
            gestureRef.current.pinchStartDist = 0;
          }
          callbackRef.current.onGestureActiveChange?.(true);
        },
        onPanResponderMove: (evt, gs) => {
          const touches = evt.nativeEvent.touches?.length ?? 0;
          const { boxW, boxH, maxZoom: mz } = stateRef.current;

          if (touches >= 2) {
            const dist = touchDistance(evt);
            if (!gestureRef.current.isPinching || gestureRef.current.pinchStartDist < 10) {
              gestureRef.current.isPinching = true;
              gestureRef.current.pinchStartDist = Math.max(10, dist);
              gestureRef.current.startZoom = stateRef.current.zoom;
              gestureRef.current.startPanX = stateRef.current.panX;
              gestureRef.current.startPanY = stateRef.current.panY;
              return;
            }
            gestureRef.current.moved = true;
            const scaleRatio = dist / gestureRef.current.pinchStartDist;
            const nextZoom = clamp(gestureRef.current.startZoom * scaleRatio, 1, mz);
            const maxX = (boxW * (nextZoom - 1)) / 2;
            const maxY = (boxH * (nextZoom - 1)) / 2;
            const zoomFactor = gestureRef.current.startZoom > 0 ? nextZoom / gestureRef.current.startZoom : 1;
            const nextX = nextZoom <= 1.01 ? 0 : clamp(gestureRef.current.startPanX * zoomFactor, -maxX, maxX);
            const nextY = nextZoom <= 1.01 ? 0 : clamp(gestureRef.current.startPanY * zoomFactor, -maxY, maxY);
            callbackRef.current.onChangeTransform(nextZoom, nextX, nextY);
            return;
          }

          if (gestureRef.current.isPinching) {
            // Transitioned from 2 fingers back to 1 finger — reset pan anchor smoothly
            gestureRef.current.isPinching = false;
            gestureRef.current.startPanX = stateRef.current.panX - gs.dx;
            gestureRef.current.startPanY = stateRef.current.panY - gs.dy;
            return;
          }

          const curZoom = stateRef.current.zoom;
          if (curZoom > 1.02) {
            if (Math.abs(gs.dx) > 4 || Math.abs(gs.dy) > 4) {
              gestureRef.current.moved = true;
            }
            const maxX = (boxW * (curZoom - 1)) / 2;
            const maxY = (boxH * (curZoom - 1)) / 2;
            const nextX = clamp(gestureRef.current.startPanX + gs.dx, -maxX, maxX);
            const nextY = clamp(gestureRef.current.startPanY + gs.dy, -maxY, maxY);
            callbackRef.current.onChangeTransform(curZoom, nextX, nextY);
          }
        },
        onPanResponderRelease: () => {
          callbackRef.current.onGestureActiveChange?.(false);
          if (!gestureRef.current.moved && !gestureRef.current.isPinching) {
            const now = Date.now();
            if (now - gestureRef.current.lastTapTs < 290) {
              gestureRef.current.lastTapTs = 0;
              const nextZoom = stateRef.current.zoom > 1.15 ? 1 : 2.5;
              callbackRef.current.onChangeTransform(nextZoom, 0, 0);
            } else {
              gestureRef.current.lastTapTs = now;
            }
          }
          gestureRef.current.isPinching = false;
        },
        onPanResponderTerminate: () => {
          callbackRef.current.onGestureActiveChange?.(false);
          gestureRef.current.isPinching = false;
        },
      }),
    [],
  );

  // Double-tap helper when at zoom 1x (so single tap doesn't block ScrollView)
  const handleQuickTapAt1x = () => {
    const now = Date.now();
    if (now - gestureRef.current.lastTapTs < 290) {
      gestureRef.current.lastTapTs = 0;
      const nextZoom = zoom > 1.15 ? 1 : 2.5;
      onChangeTransform(nextZoom, 0, 0);
    } else {
      gestureRef.current.lastTapTs = now;
    }
  };

  return (
    <View
      onLayout={handleLayout}
      {...panResponder.panHandlers}
      style={[
        fullHeight ? styles.fullPhotoFrame : styles.photoFrame,
        !fullHeight && { aspectRatio },
        { borderColor, borderWidth },
      ]}
    >
      {uri ? (
        <TouchableOpacity
          activeOpacity={1}
          disabled={zoom > 1.02}
          onPress={handleQuickTapAt1x}
          style={styles.photoTouchWrap}
        >
          <Image
            source={{ uri }}
            style={[
              styles.photoImg,
              {
                transform: [{ translateX: panX }, { translateY: panY }, { scale: zoom }],
              },
            ]}
            resizeMode="contain"
          />
        </TouchableOpacity>
      ) : (
        <Text style={{ color: '#999', fontSize: 12 }}>{emptyText}</Text>
      )}

      {zoom > 1.02 && (
        <View pointerEvents="none" style={styles.zoomCornerBadge}>
          <Text style={styles.zoomCornerBadgeText}>{zoom.toFixed(1)}×</Text>
        </View>
      )}
    </View>
  );
};

export const BeforeAfterModal: React.FC<BeforeAfterModalProps> = ({
  visible,
  item,
  publicFolderLink,
  onRenameOutput,
  onClose,
}) => {
  const { isGlass, palette } = useAppTheme();
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [editName, setEditName] = useState('');

  // Synchronized zoom & pan state for Ảnh Gốc & Ảnh Sau
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [outerScrollEnabled, setOuterScrollEnabled] = useState(true);

  // Full-screen Studio Loupe modal state ('before' | 'after' | null)
  const [fullscreenTarget, setFullscreenTarget] = useState<'before' | 'after' | null>(null);
  const [fsZoom, setFsZoom] = useState(2);
  const [fsPanX, setFsPanX] = useState(0);
  const [fsPanY, setFsPanY] = useState(0);

  useEffect(() => {
    if (item) {
      const current = (item.outputFilename || item.name).replace(/\.jpe?g$/i, '');
      setEditName(current);
      setZoom(1);
      setPanX(0);
      setPanY(0);
      setFullscreenTarget(null);
    }
  }, [item]);

  if (!item) return null;

  const beforeSrc = item.uri || item.beforeUrl;
  const afterSrc = item.afterUrl;
  const shareableLink = publicFolderLink || item.driveWebLink;

  const formatBytes = (bytes?: number) => {
    if (!bytes || bytes <= 0) return '—';
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${Math.round(bytes / 1024)} KB`;
  };

  const formatDims = (w?: number, h?: number) => {
    if (!w || !h) return '—';
    const mp = ((w * h) / 1_000_000).toFixed(1);
    return `${w} × ${h} px (${mp} MP)`;
  };

  const formatDimsShort = (w?: number, h?: number) => {
    if (!w || !h) return '—';
    return `${w} × ${h} px`;
  };

  const beforeBytes = item.originalBytes ?? item.sizeBytes;
  const beforeLongEdge =
    item.originalLongEdge ??
    (item.originalWidth && item.originalHeight
      ? Math.max(item.originalWidth, item.originalHeight)
      : undefined);
  const afterLongEdge =
    item.outputLongEdge ??
    (item.outputWidth && item.outputHeight
      ? Math.max(item.outputWidth, item.outputHeight)
      : undefined);
  const requestedEdgeLabel = item.smallPhotoAutoMax
    ? 'Gốc (Tự động: ảnh <3MB)'
    : item.requestedLongEdge && item.requestedLongEdge > 0
      ? `${item.requestedLongEdge} px`
      : 'Gốc (100%)';

  const srcExif = item.sourceExif;
  const outExif = item.outputExif;
  const activeExif = outExif || srcExif;

  const cameraLine = [activeExif?.cameraMake, activeExif?.cameraModel]
    .filter(Boolean)
    .join(' ')
    .trim();
  const quickExifParts = [
    activeExif?.cameraModel || activeExif?.cameraMake,
    activeExif?.focalLength,
    activeExif?.fNumber,
    activeExif?.exposureTime,
    activeExif?.iso,
  ].filter(Boolean);
  const quickExifText = quickExifParts.join(' • ');

  const exifRows: { label: string; beforeVal: string; afterVal: string }[] = [
    {
      label: 'Máy ảnh',
      beforeVal:
        [srcExif?.cameraMake, srcExif?.cameraModel].filter(Boolean).join(' ').trim() || '—',
      afterVal:
        [outExif?.cameraMake, outExif?.cameraModel].filter(Boolean).join(' ').trim() ||
        cameraLine ||
        '—',
    },
    {
      label: 'Ống kính',
      beforeVal: srcExif?.lensModel || '—',
      afterVal: outExif?.lensModel || srcExif?.lensModel || '—',
    },
    {
      label: 'Tiêu cự / Khẩu độ',
      beforeVal: [srcExif?.focalLength, srcExif?.fNumber].filter(Boolean).join(' • ') || '—',
      afterVal: [outExif?.focalLength, outExif?.fNumber].filter(Boolean).join(' • ') || '—',
    },
    {
      label: 'Tốc độ / ISO',
      beforeVal: [srcExif?.exposureTime, srcExif?.iso].filter(Boolean).join(' • ') || '—',
      afterVal: [outExif?.exposureTime, outExif?.iso].filter(Boolean).join(' • ') || '—',
    },
    {
      label: 'Ngày giờ chụp',
      beforeVal: srcExif?.dateTimeOriginal || '—',
      afterVal: outExif?.dateTimeOriginal || '—',
    },
    {
      label: 'WB / Đèn Flash',
      beforeVal: [srcExif?.whiteBalance, srcExif?.flash].filter(Boolean).join(' • ') || '—',
      afterVal: [outExif?.whiteBalance, outExif?.flash].filter(Boolean).join(' • ') || '—',
    },
    {
      label: 'Độ phân giải (DPI)',
      beforeVal: srcExif?.dpi || '—',
      afterVal: outExif?.dpi || '300 × 300 DPI',
    },
    {
      label: 'Hệ màu (ICC)',
      beforeVal: srcExif?.colorSpace || item.format,
      afterVal: outExif?.colorSpace || item.iccProfile || 'sRGB IEC61966-2.1',
    },
  ];

  const handleSelectZoomPreset = (level: number) => {
    setZoom(level);
    if (level <= 1.01) {
      setPanX(0);
      setPanY(0);
    } else {
      // Clamp existing pan gently when jumping between zoom levels
      const ratio = zoom > 0 ? level / zoom : 1;
      const maxX = ((Dimensions.get('window').width - 28) * (level - 1)) / 2;
      const maxY = (((Dimensions.get('window').width - 28) * 0.75) * (level - 1)) / 2;
      setPanX((prev) => clamp(prev * ratio, -maxX, maxX));
      setPanY((prev) => clamp(prev * ratio, -maxY, maxY));
    }
  };

  const handleTransformChange = (nextZoom: number, nextX: number, nextY: number) => {
    setZoom(nextZoom);
    setPanX(nextX);
    setPanY(nextY);
  };

  const openFullscreenLoupe = (target: 'before' | 'after') => {
    setFullscreenTarget(target);
    setFsZoom(Math.max(2, zoom));
    setFsPanX(0);
    setFsPanY(0);
  };

  const applyCustomNameIfChanged = async (): Promise<string> => {
    const cleanStem = editName.trim().replace(/[\\/:*?"<>|]/g, '_');
    const targetName = cleanStem
      ? `${cleanStem}.jpg`
      : item.outputFilename || `${item.name.replace(/\.[^.]+$/, '')}.jpg`;
    if (targetName !== item.outputFilename) {
      await onRenameOutput(item.localId, targetName);
    }
    return targetName;
  };

  const ensureLocalAfterUri = async (filename: string): Promise<string> => {
    if (!afterSrc) throw new Error('Chưa có ảnh sau xử lý.');
    if (afterSrc.startsWith('http://') || afterSrc.startsWith('https://')) {
      const target = `${FileSystem.cacheDirectory}${filename}`;
      const dl = await FileSystem.downloadAsync(afterSrc, target);
      return dl.uri;
    }
    return afterSrc;
  };

  const handleSaveToAlbum = async () => {
    if (!afterSrc) return;
    try {
      setSaving(true);
      const fname = await applyCustomNameIfChanged();
      const perm = await MediaLibrary.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Thiếu quyền Album', 'Vui lòng cấp quyền lưu ảnh vào Album điện thoại.');
        return;
      }
      const localUri = await ensureLocalAfterUri(fname);
      await MediaLibrary.saveToLibraryAsync(localUri);
      Alert.alert('Đã lưu thành công ✅', `Ảnh "${fname}" đã được lưu vào Album điện thoại.`);
    } catch (err) {
      Alert.alert('Lỗi lưu ảnh', err instanceof Error ? err.message : 'Không thể lưu ảnh.');
    } finally {
      setSaving(false);
    }
  };

  // Share the actual processed JPG file directly via iOS Share Sheet (Google Drive / Zalo / AirDrop / Files)
  const handleShareFileViaSheet = async () => {
    if (!afterSrc) return;
    try {
      setSharing(true);
      const fname = await applyCustomNameIfChanged();
      const localUri = await ensureLocalAfterUri(fname);
      if (isNativePressEngineAvailable()) {
        await shareFilesNative([localUri]);
      } else {
        await Share.share({ url: localUri, title: fname });
      }
    } catch (err) {
      Alert.alert('Lỗi chia sẻ', err instanceof Error ? err.message : 'Không mở được bảng chia sẻ.');
    } finally {
      setSharing(false);
    }
  };

  // Copy link and switch directly into Zalo (fallback to iOS Share Sheet if Zalo not installed)
  const handleShareLinkToZalo = async () => {
    if (!shareableLink) {
      Alert.alert(
        'Chưa có link Google Drive',
        'Ảnh chưa được đẩy lên thư mục Drive. Bạn có muốn chia sẻ thẳng file ảnh JPG sang Zalo / Google Drive không?',
        [
          { text: 'Chia sẻ ảnh sang Zalo / Drive', onPress: handleShareFileViaSheet },
          { text: 'Đóng', style: 'cancel' },
        ],
      );
      return;
    }
    try {
      await applyCustomNameIfChanged();
      await Clipboard.setStringAsync(shareableLink);
      const canOpenZalo = await Linking.canOpenURL('zalo://');
      if (canOpenZalo) {
        await Linking.openURL('zalo://');
      } else {
        await Share.share({ message: shareableLink, url: shareableLink });
      }
    } catch (err) {
      Alert.alert('Lỗi chia sẻ sang Zalo', err instanceof Error ? err.message : 'Không thể mở Zalo.');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* Top Bar */}
          <View style={[styles.header, { borderBottomColor: palette.border }]}>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.backBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
            >
              <Text style={[styles.backText, { color: palette.text }]}>← Quay lại</Text>
            </TouchableOpacity>
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>
                Kiểm tra Before / After
              </Text>
              <Text style={[styles.sub, { color: palette.muted }]} numberOfLines={1}>
                Chạm đúp / chụm 2 ngón để zoom đồng bộ
              </Text>
            </View>
            <TouchableOpacity
              disabled={saving}
              onPress={handleSaveToAlbum}
              style={[styles.saveSmallBtn, { backgroundColor: palette.accent }]}
            >
              <Text style={{ color: palette.accentText, fontSize: 12, fontWeight: '700' }}>
                {saving ? '...' : 'Lưu'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Synchronized Zoom Control Bar */}
          <View style={[styles.zoomBar, { backgroundColor: palette.surface, borderBottomColor: palette.border }]}>
            <Text style={[styles.zoomBarLabel, { color: palette.muted }]}>🔍 Soi nét đồng bộ:</Text>
            <View style={styles.zoomPillsRow}>
              {ZOOM_PRESETS.map((z) => {
                const active = Math.abs(zoom - z) < 0.2;
                return (
                  <TouchableOpacity
                    key={z}
                    onPress={() => handleSelectZoomPreset(z)}
                    style={[
                      styles.zoomPill,
                      {
                        backgroundColor: active ? palette.accent : palette.surfaceSecondary,
                        borderColor: active ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.zoomPillText,
                        { color: active ? palette.accentText : palette.text },
                      ]}
                    >
                      {z}×
                    </Text>
                  </TouchableOpacity>
                );
              })}
              {zoom > 1.05 && (
                <TouchableOpacity
                  onPress={() => handleSelectZoomPreset(1)}
                  style={[styles.resetPill, { borderColor: palette.border }]}
                >
                  <Text style={{ color: palette.accent, fontSize: 11, fontWeight: '700' }}>Đặt lại</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          <ScrollView
            style={{ flex: 1 }}
            scrollEnabled={outerScrollEnabled}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* 1. TOP: ORIGINAL PHOTO (BEFORE) */}
            <View style={styles.photoCardWrap}>
              <View style={styles.photoHeader}>
                <Text style={[styles.photoLabel, { color: palette.text }]}>
                  Ảnh Gốc ({item.format})
                </Text>
                <View style={styles.photoHeaderRight}>
                  <Text style={[styles.photoHint, { color: palette.muted }]}>
                    {zoom > 1.05 ? `Zoom ${zoom.toFixed(1)}×` : formatBytes(beforeBytes)}
                  </Text>
                  <TouchableOpacity
                    onPress={() => openFullscreenLoupe('before')}
                    style={[styles.fsBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
                  >
                    <Text style={[styles.fsBtnText, { color: palette.text }]}>⛶ Toàn màn</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <ZoomablePhotoFrame
                uri={beforeSrc}
                emptyText="Không có ảnh xem trước gốc"
                zoom={zoom}
                panX={panX}
                panY={panY}
                borderColor={palette.border}
                onChangeTransform={handleTransformChange}
                onGestureActiveChange={(active) => setOuterScrollEnabled(!active)}
              />
              {/* BEFORE INLINE SPEC STRIP */}
              <View
                style={[
                  styles.specStrip,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Text style={[styles.specStripMain, { color: palette.text }]}>
                  📐 {formatDims(item.originalWidth, item.originalHeight)} • Cạnh dài:{' '}
                  {beforeLongEdge ? `${beforeLongEdge}px` : '—'} • {formatBytes(beforeBytes)}
                </Text>
                {quickExifText ? (
                  <Text style={[styles.specStripSub, { color: palette.muted }]} numberOfLines={2}>
                    📷 EXIF: {quickExifText}
                    {srcExif?.dateTimeOriginal ? ` • ${srcExif.dateTimeOriginal}` : ''}
                  </Text>
                ) : null}
              </View>
            </View>

            {/* 2. BOTTOM: PROCESSED PHOTO (AFTER) */}
            <View style={styles.photoCardWrap}>
              <View style={styles.photoHeader}>
                <Text style={[styles.photoLabel, { color: palette.success }]}>
                  Ảnh Sau (JPG sRGB)
                </Text>
                <View style={styles.photoHeaderRight}>
                  <Text style={[styles.photoHint, { color: palette.success, fontWeight: '700' }]}>
                    {formatBytes(item.outputBytes)}
                    {item.jpegQualityApplied ? ` • Q${item.jpegQualityApplied}%` : ''}
                  </Text>
                  <TouchableOpacity
                    onPress={() => openFullscreenLoupe('after')}
                    style={[styles.fsBtn, { backgroundColor: palette.surface, borderColor: palette.accent }]}
                  >
                    <Text style={[styles.fsBtnText, { color: palette.accent }]}>⛶ Toàn màn</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <ZoomablePhotoFrame
                uri={afterSrc}
                emptyText="Chưa có ảnh sau xử lý"
                zoom={zoom}
                panX={panX}
                panY={panY}
                borderColor={palette.accent}
                borderWidth={1.5}
                onChangeTransform={handleTransformChange}
                onGestureActiveChange={(active) => setOuterScrollEnabled(!active)}
              />
              {/* AFTER INLINE SPEC STRIP */}
              <View
                style={[
                  styles.specStrip,
                  { backgroundColor: palette.surface, borderColor: palette.accent },
                ]}
              >
                <Text style={[styles.specStripMain, { color: palette.text }]}>
                  ✅ {formatDims(item.outputWidth, item.outputHeight)} • Cạnh dài:{' '}
                  {afterLongEdge ? `${afterLongEdge}px` : '—'} (đã chọn: {requestedEdgeLabel}) •{' '}
                  {formatBytes(item.outputBytes)}
                </Text>
                <Text style={[styles.specStripSub, { color: palette.muted }]} numberOfLines={2}>
                  🎨 {item.iccProfile || 'sRGB IEC61966-2.1'} • JPG {item.jpegQualityApplied ?? 95}%
                  {outExif?.dpi ? ` • ${outExif.dpi}` : ' • 300 × 300 DPI'}
                  {quickExifText ? ` • EXIF gốc đã giữ nguyên` : ''}
                </Text>
              </View>
            </View>

            {/* 3. RENAME FILE INPUT (NO _sRGB SUFFIX) */}
            <GlassCard style={styles.card}>
              <View style={styles.cardInner}>
                <Text style={[styles.cardTitle, { color: palette.text }]}>
                  Đổi tên file (lưu máy &amp; đẩy Drive)
                </Text>
                <View style={styles.renameRow}>
                  <TextInput
                    value={editName}
                    onChangeText={setEditName}
                    onBlur={applyCustomNameIfChanged}
                    placeholder="Nhập tên file mới..."
                    placeholderTextColor={palette.muted}
                    style={[
                      styles.renameInput,
                      {
                        color: palette.text,
                        borderColor: palette.border,
                        backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                      },
                    ]}
                  />
                  <Text style={[styles.extLabel, { color: palette.muted }]}>.jpg</Text>
                </View>
              </View>
            </GlassCard>

            {/* 4. FULL BEFORE vs AFTER SIZE & PRESS AUDIT TABLE */}
            <GlassCard style={styles.card}>
              <View style={styles.cardInner}>
                <View style={styles.auditHeader}>
                  <Text style={[styles.cardTitle, { color: palette.text }]}>
                    So sánh kích thước &amp; cài đặt xuất
                  </Text>
                  <Text style={{ color: palette.success, fontSize: 12, fontWeight: '700' }}>
                    Chuẩn sRGB ✅
                  </Text>
                </View>

                <View style={[styles.tableHeaderRow, { borderBottomColor: palette.border }]}>
                  <Text style={[styles.tableColLabel, styles.tableHeadText, { color: palette.muted }]}>
                    Thông số
                  </Text>
                  <Text style={[styles.tableColVal, styles.tableHeadText, { color: palette.muted }]}>
                    Before (Gốc)
                  </Text>
                  <Text style={[styles.tableColVal, styles.tableHeadText, { color: palette.accent }]}>
                    After (Xuất)
                  </Text>
                </View>

                {[
                  {
                    label: 'Kích thước ảnh',
                    before: formatDimsShort(item.originalWidth, item.originalHeight),
                    after: formatDimsShort(item.outputWidth, item.outputHeight),
                  },
                  {
                    label: 'Độ dài cạnh dài',
                    before: beforeLongEdge ? `${beforeLongEdge} px` : '—',
                    after: afterLongEdge ? `${afterLongEdge} px` : '—',
                  },
                  {
                    label: 'Cài đặt cạnh dài',
                    before: 'Nguyên bản',
                    after: requestedEdgeLabel,
                  },
                  {
                    label: 'Dung lượng file',
                    before: formatBytes(beforeBytes),
                    after: formatBytes(item.outputBytes),
                  },
                  {
                    label: 'Định dạng / Nén',
                    before: item.format,
                    after: `JPG ${item.jpegQualityApplied ?? 95}%`,
                  },
                ].map((row) => (
                  <View
                    key={row.label}
                    style={[styles.tableRow, { borderBottomColor: palette.border }]}
                  >
                    <Text style={[styles.tableColLabel, { color: palette.muted }]}>{row.label}</Text>
                    <Text style={[styles.tableColVal, { color: palette.text }]}>{row.before}</Text>
                    <Text style={[styles.tableColVal, { color: palette.text, fontWeight: '700' }]}>
                      {row.after}
                    </Text>
                  </View>
                ))}

                {/* Press integrity quick pills */}
                <View style={styles.auditPillRow}>
                  <View
                    style={[
                      styles.auditMiniPill,
                      { backgroundColor: palette.surfaceSecondary, borderColor: palette.border },
                    ]}
                  >
                    <Text style={[styles.auditMiniLabel, { color: palette.muted }]}>Cân thẳng</Text>
                    <Text style={[styles.auditMiniVal, { color: palette.text }]}>
                      {item.rotationAppliedDeg
                        ? `${item.rotationAppliedDeg > 0 ? '+' : ''}${item.rotationAppliedDeg}°`
                        : '0.0°'}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.auditMiniPill,
                      { backgroundColor: palette.surfaceSecondary, borderColor: palette.border },
                    ]}
                  >
                    <Text style={[styles.auditMiniLabel, { color: palette.muted }]}>Khóa mặt</Text>
                    <Text style={[styles.auditMiniVal, { color: palette.text }]}>
                      {item.facesLocked ?? 0} vùng
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.auditMiniPill,
                      { backgroundColor: palette.surfaceSecondary, borderColor: palette.border },
                    ]}
                  >
                    <Text style={[styles.auditMiniLabel, { color: palette.muted }]}>Bảo vệ chữ</Text>
                    <Text style={[styles.auditMiniVal, { color: palette.text }]}>
                      {item.textRegionsLocked ?? 0} vùng
                    </Text>
                  </View>
                </View>
              </View>
            </GlassCard>

            {/* 5. FULL EXIF COMPARISON CARD (BEFORE -> AFTER) */}
            <GlassCard style={styles.card}>
              <View style={styles.cardInner}>
                <View style={styles.auditHeader}>
                  <Text style={[styles.cardTitle, { color: palette.text }]}>
                    Thông số EXIF đầy đủ (Before → After)
                  </Text>
                  <Text style={{ color: palette.success, fontSize: 11, fontWeight: '700' }}>
                    Giữ EXIF gốc
                  </Text>
                </View>

                <View style={[styles.tableHeaderRow, { borderBottomColor: palette.border }]}>
                  <Text style={[styles.tableColLabel, styles.tableHeadText, { color: palette.muted }]}>
                    Mục EXIF
                  </Text>
                  <Text style={[styles.tableColVal, styles.tableHeadText, { color: palette.muted }]}>
                    Before (Gốc)
                  </Text>
                  <Text style={[styles.tableColVal, styles.tableHeadText, { color: palette.accent }]}>
                    After (Xuất)
                  </Text>
                </View>

                {exifRows.map((row) => (
                  <View
                    key={row.label}
                    style={[styles.tableRow, { borderBottomColor: palette.border }]}
                  >
                    <Text style={[styles.tableColLabel, { color: palette.muted }]}>{row.label}</Text>
                    <Text style={[styles.tableColVal, { color: palette.text }]} numberOfLines={2}>
                      {row.beforeVal}
                    </Text>
                    <Text
                      style={[styles.tableColVal, { color: palette.text, fontWeight: '600' }]}
                      numberOfLines={2}
                    >
                      {row.afterVal}
                    </Text>
                  </View>
                ))}
              </View>
            </GlassCard>

            {/* 5. SHARE & EXPORT ACTIONS */}
            <View style={styles.actionsStack}>
              <TouchableOpacity
                disabled={sharing}
                onPress={handleShareFileViaSheet}
                style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
              >
                <Text style={[styles.btnText, { color: palette.accentText }]}>
                  {sharing
                    ? 'Đang mở bảng chia sẻ...'
                    : '📤 Chia sẻ trực tiếp sang Google Drive / Zalo'}
                </Text>
              </TouchableOpacity>

              <View style={styles.actionRow}>
                <TouchableOpacity
                  onPress={handleShareLinkToZalo}
                  style={[
                    styles.secondaryBtn,
                    { backgroundColor: palette.surface, borderColor: palette.accent },
                  ]}
                >
                  <Text style={[styles.btnText, { color: palette.accent }]}>
                    🔗 Chia sẻ link sang Zalo
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={saving}
                  onPress={handleSaveToAlbum}
                  style={[
                    styles.secondaryBtn,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.btnText, { color: palette.text }]}>
                    {saving ? 'Đang lưu...' : '💾 Lưu về Album'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>

        {/* FULL-SCREEN HIGH-RES ZOOM LOUPE (Switch Ảnh Gốc ⇄ Ảnh Sau at exact same zoom & pan!) */}
        <Modal
          visible={fullscreenTarget !== null}
          animationType="fade"
          onRequestClose={() => setFullscreenTarget(null)}
        >
          <SafeAreaView style={styles.fsSafe}>
            <View style={styles.fsTopBar}>
              <TouchableOpacity
                onPress={() => setFullscreenTarget(null)}
                style={styles.fsCloseBtn}
              >
                <Text style={styles.fsCloseText}>✕ Đóng</Text>
              </TouchableOpacity>

              <View style={styles.fsSwitchRow}>
                <TouchableOpacity
                  onPress={() => setFullscreenTarget('before')}
                  style={[
                    styles.fsSwitchPill,
                    fullscreenTarget === 'before' && styles.fsSwitchPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.fsSwitchText,
                      fullscreenTarget === 'before' && styles.fsSwitchTextActive,
                    ]}
                  >
                    Ảnh Gốc
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setFullscreenTarget('after')}
                  style={[
                    styles.fsSwitchPill,
                    fullscreenTarget === 'after' && styles.fsSwitchPillActiveAfter,
                  ]}
                >
                  <Text
                    style={[
                      styles.fsSwitchText,
                      fullscreenTarget === 'after' && styles.fsSwitchTextActive,
                    ]}
                  >
                    Ảnh Sau
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.fsZoomLabel}>{fsZoom.toFixed(1)}×</Text>
            </View>

            <View style={{ flex: 1 }}>
              <ZoomablePhotoFrame
                uri={fullscreenTarget === 'before' ? beforeSrc : afterSrc}
                emptyText="Không có ảnh"
                zoom={fsZoom}
                panX={fsPanX}
                panY={fsPanY}
                maxZoom={8}
                borderColor="#222222"
                borderWidth={0}
                fullHeight
                onChangeTransform={(z, x, y) => {
                  setFsZoom(z);
                  setFsPanX(x);
                  setFsPanY(y);
                }}
              />
            </View>

            <View style={styles.fsBottomBar}>
              {[1, 2, 4, 6, 8].map((z) => {
                const active = Math.abs(fsZoom - z) < 0.25;
                return (
                  <TouchableOpacity
                    key={z}
                    onPress={() => {
                      setFsZoom(z);
                      if (z === 1) {
                        setFsPanX(0);
                        setFsPanY(0);
                      }
                    }}
                    style={[styles.fsZoomBtn, active && styles.fsZoomBtnActive]}
                  >
                    <Text style={[styles.fsZoomBtnText, active && { color: '#000000' }]}>{z}×</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </SafeAreaView>
        </Modal>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  backBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  backText: {
    fontSize: 12,
    fontWeight: '700',
  },
  saveSmallBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
  },
  sub: {
    fontSize: 11,
  },
  zoomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  zoomBarLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  zoomPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  zoomPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  zoomPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  resetPill: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  scrollContent: {
    padding: 14,
    gap: 14,
    paddingBottom: 30,
  },
  photoCardWrap: {
    gap: 6,
  },
  photoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  photoHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  photoLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  photoHint: {
    fontSize: 12,
  },
  fsBtn: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  fsBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  photoFrame: {
    width: '100%',
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullPhotoFrame: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoTouchWrap: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoImg: {
    width: '100%',
    height: '100%',
  },
  zoomCornerBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  zoomCornerBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  card: {},
  cardInner: {
    padding: 14,
    gap: 10,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  renameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  renameInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  extLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  auditHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  auditGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  auditCell: {
    width: '47%',
  },
  auditLabel: {
    fontSize: 12,
  },
  auditVal: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  actionsStack: {
    gap: 10,
  },
  primaryBtn: {
    paddingVertical: 13,
    borderRadius: 16,
    alignItems: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
  },
  btnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  fsSafe: {
    flex: 1,
    backgroundColor: '#000000',
  },
  fsTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: 'rgba(18,18,20,0.92)',
  },
  fsCloseBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  fsCloseText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  fsSwitchRow: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 999,
    padding: 3,
    gap: 4,
  },
  fsSwitchPill: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
  },
  fsSwitchPillActive: {
    backgroundColor: '#FFFFFF',
  },
  fsSwitchPillActiveAfter: {
    backgroundColor: '#34C759',
  },
  fsSwitchText: {
    color: '#D1D5DB',
    fontSize: 12,
    fontWeight: '700',
  },
  fsSwitchTextActive: {
    color: '#000000',
  },
  fsZoomLabel: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    minWidth: 40,
    textAlign: 'right',
  },
  fsBottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 10,
    backgroundColor: 'rgba(18,18,20,0.92)',
  },
  fsZoomBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  fsZoomBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  fsZoomBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  specStrip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 3,
  },
  specStripMain: {
    fontSize: 11.5,
    fontWeight: '700',
    lineHeight: 16,
  },
  specStripSub: {
    fontSize: 11,
    lineHeight: 15,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  tableHeadText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  tableColLabel: {
    width: '32%',
    fontSize: 11.5,
  },
  tableColVal: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 15,
  },
  auditPillRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  auditMiniPill: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 2,
  },
  auditMiniLabel: {
    fontSize: 10.5,
  },
  auditMiniVal: {
    fontSize: 12,
    fontWeight: '700',
  },
});
