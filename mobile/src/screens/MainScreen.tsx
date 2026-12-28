import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BatchQueueGrid } from '../components/BatchQueueGrid';
import { BeforeAfterModal } from '../components/BeforeAfterModal';
import { DriveAccountSheet } from '../components/DriveAccountSheet';
import { DriveDestinationCard } from '../components/DriveDestinationCard';
import { DriveLinkSheet } from '../components/DriveLinkSheet';
import { ExportSettingsSheet } from '../components/ExportSettingsSheet';
import { GlassCard } from '../components/GlassCard';
import { ProcessingControls } from '../components/ProcessingControls';
import { ThemeSheet } from '../components/ThemeSheet';
import { TopBar } from '../components/TopBar';
import { DEFAULT_API_BASE_URL, PressApiClient } from '../services/api';
import { useAppTheme } from '../theme/ThemeContext';
import {
  BackendBatchJob,
  DEFAULT_PROCESSING_OPTIONS,
  DriveAccountSummary,
  DriveDestination,
  DriveFolderInfo,
  LocalQueueItem,
  ProcessingOptions,
} from '../types';

const STORAGE_API_URL = 'anhbaochi.apiBaseUrl';
const RAW_EXTENSIONS = new Set(['CR3', 'CR2', 'ARW', 'NEF', 'DNG', 'RAF', 'ORF', 'RW2', 'PEF', 'SRW']);

export const MainScreen: React.FC = () => {
  const { isGlass, palette } = useAppTheme();

  // Backend URL & client
  const [apiBaseUrl, setApiBaseUrlState] = useState<string>(DEFAULT_API_BASE_URL);
  const api = useMemo(() => new PressApiClient(apiBaseUrl), [apiBaseUrl]);

  // Processing options (strictly matching finalized defaults)
  const [options, setOptions] = useState<ProcessingOptions>(DEFAULT_PROCESSING_OPTIONS);

  // Multi-account Google Drive state (starts completely empty)
  const [accounts, setAccounts] = useState<DriveAccountSummary[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);
  const [folders, setFolders] = useState<DriveFolderInfo[]>([]);
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [loadingFolders, setLoadingFolders] = useState(false);

  // Batch queue state (starts completely empty)
  const [queue, setQueue] = useState<LocalQueueItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);

  // Modals / Sheets
  const [showThemeSheet, setShowThemeSheet] = useState(false);
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [showDriveAccountSheet, setShowDriveAccountSheet] = useState(false);
  const [showDriveLinkSheet, setShowDriveLinkSheet] = useState(false);
  const [compareItem, setCompareItem] = useState<LocalQueueItem | null>(null);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === activeAccountId) || null,
    [accounts, activeAccountId],
  );
  const activeFolder = useMemo(
    () => folders.find((f) => f.id === activeFolderId) || null,
    [folders, activeFolderId],
  );

  // Load saved API URL on mount
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_API_URL)
      .then((saved) => {
        if (saved) setApiBaseUrlState(saved);
      })
      .catch(() => {});

    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  const setApiBaseUrl = (url: string) => {
    setApiBaseUrlState(url);
    AsyncStorage.setItem(STORAGE_API_URL, url).catch(() => {});
  };

  // Load connected Google Drive accounts from backend (never creates mock accounts)
  const refreshAccounts = useCallback(async () => {
    try {
      const list = await api.listDriveAccounts();
      setAccounts(list);
      if (list.length > 0 && (!activeAccountId || !list.some((a) => a.id === activeAccountId))) {
        setActiveAccountId(list[0].id);
      } else if (list.length === 0) {
        setActiveAccountId(null);
        setFolders([]);
        setActiveFolderId(null);
      }
    } catch {
      // Backend may be offline until user configures API URL
    }
  }, [api, activeAccountId]);

  const loadFoldersForAccount = useCallback(
    async (accountId: string) => {
      try {
        setLoadingFolders(true);
        const list = await api.listDriveFolders(accountId);
        setFolders(list);
        setActiveFolderId((prev) =>
          prev && list.some((f) => f.id === prev) ? prev : list[0]?.id || null,
        );
      } catch (err) {
        Alert.alert(
          'Không đọc được thư mục Drive',
          err instanceof Error ? err.message : 'Vui lòng kiểm tra kết nối máy chủ API.',
        );
      } finally {
        setLoadingFolders(false);
      }
    },
    [api],
  );

  useEffect(() => {
    refreshAccounts();
  }, [refreshAccounts]);

  useEffect(() => {
    if (activeAccountId) {
      loadFoldersForAccount(activeAccountId);
    } else {
      setFolders([]);
      setActiveFolderId(null);
    }
  }, [activeAccountId, loadFoldersForAccount]);

  // ---- Google Drive OAuth & Public Folder Actions ----
  const handleConnectDriveAccount = async () => {
    try {
      const { auth_url } = await api.getDriveAuthUrl('anhbaochi://oauth-done');
      await WebBrowser.openAuthSessionAsync(auth_url, 'anhbaochi://oauth-done');
      await refreshAccounts();
    } catch (err) {
      Alert.alert(
        'Chưa kết nối được Google OAuth',
        err instanceof Error
          ? err.message
          : 'Hãy kiểm tra địa chỉ Backend API và biến GOOGLE_CLIENT_ID trong backend/.env.',
      );
    }
  };

  const handleRemoveDriveAccount = async (accountId: string) => {
    try {
      await api.removeDriveAccount(accountId);
      await refreshAccounts();
    } catch (err) {
      Alert.alert('Lỗi', err instanceof Error ? err.message : 'Không thể gỡ tài khoản.');
    }
  };

  const handleCreateFolder = async (name: string, makePublic: boolean) => {
    if (!activeAccountId) return;
    try {
      const created = await api.createDriveFolder(activeAccountId, name, makePublic);
      setFolders((prev) => [created, ...prev]);
      setActiveFolderId(created.id);
    } catch (err) {
      Alert.alert('Lỗi tạo thư mục', err instanceof Error ? err.message : 'Thao tác thất bại.');
    }
  };

  const handleToggleFolderPublic = async (folder: DriveFolderInfo, nextPublic: boolean) => {
    if (!activeAccountId) return;
    try {
      const updated = await api.toggleFolderPublic(activeAccountId, folder.id, nextPublic);
      setFolders((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
    } catch (err) {
      Alert.alert('Lỗi cập nhật Public', err instanceof Error ? err.message : 'Thao tác thất bại.');
    }
  };

  const handleCopyPublicLink = async () => {
    if (!activeFolder?.web_view_link) return;
    await Clipboard.setStringAsync(activeFolder.web_view_link);
    Alert.alert('Đã sao chép', 'Đã sao chép link thư mục Public trên Google Drive.');
  };

  // ---- Pick Real Photos (Album JPG/HEIC or Files RAW CR3/ARW/NEF) ----
  const handlePickFromAlbum = async () => {
    Alert.alert('Chọn nguồn ảnh trên thiết bị', 'Bạn muốn chọn ảnh từ Album hay file RAW từ thẻ nhớ/Tệp?', [
      {
        text: 'Album ảnh (JPG / HEIC)',
        onPress: async () => {
          const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!perm.granted) {
            Alert.alert('Thiếu quyền Album', 'Vui lòng cấp quyền truy cập Album ảnh.');
            return;
          }
          const res = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: true,
            quality: 1,
          });
          if (res.canceled || !res.assets.length) return;
          const added: LocalQueueItem[] = res.assets.map((asset, i) => {
            const name = asset.fileName || `IMG_${Date.now()}_${i}.jpg`;
            const ext = (name.split('.').pop() || 'JPG').toUpperCase();
            return {
              localId: `loc_${Date.now()}_${i}`,
              kind: RAW_EXTENSIONS.has(ext) ? 'raw' : 'image',
              name,
              format: ext,
              uri: asset.uri,
              mimeType: asset.mimeType || 'image/jpeg',
              sizeBytes: asset.fileSize,
              status: 'queued',
              stepLabel: 'Đang chờ',
              progress: 0,
            };
          });
          setQueue((prev) => [...prev, ...added]);
        },
      },
      {
        text: 'Tệp RAW (CR3 / ARW / NEF)',
        onPress: async () => {
          const res = await DocumentPicker.getDocumentAsync({
            multiple: true,
            copyToCacheDirectory: true,
            type: ['image/*', '*/*'],
          });
          if (res.canceled || !res.assets.length) return;
          const added: LocalQueueItem[] = res.assets.map((asset, i) => {
            const name = asset.name || `RAW_${Date.now()}_${i}.cr3`;
            const ext = (name.split('.').pop() || 'RAW').toUpperCase();
            return {
              localId: `raw_${Date.now()}_${i}`,
              kind: RAW_EXTENSIONS.has(ext) ? 'raw' : 'image',
              name,
              format: ext,
              uri: asset.uri,
              mimeType: asset.mimeType || 'application/octet-stream',
              sizeBytes: asset.size,
              status: 'queued',
              stepLabel: 'Đang chờ',
              progress: 0,
            };
          });
          setQueue((prev) => [...prev, ...added]);
        },
      },
      { text: 'Hủy', style: 'cancel' },
    ]);
  };

  // ---- Pick Optional Watermark Image (PNG Logo) ----
  const handlePickWatermarkImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Thiếu quyền Album', 'Cần quyền truy cập ảnh để chọn logo Watermark.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
      quality: 1,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    const filename = asset.fileName || 'watermark_logo.png';
    setOptions((prev) => ({
      ...prev,
      watermark: {
        ...prev.watermark,
        type: 'image',
        image_local_uri: asset.uri,
        image_filename: filename,
        image_id: null, // Uploaded lazily on job start
      },
    }));
  };

  // ---- Add Google Drive Source Folder Link ----
  const handleAddDriveLink = (url: string) => {
    const match = url.match(/folders\/([a-zA-Z0-9_-]+)/);
    const label = match ? `Drive (${match[1].slice(0, 10)}...)` : url.slice(0, 26);
    setQueue((prev) => [
      ...prev,
      {
        localId: `drv_${Date.now()}`,
        kind: 'drive_link',
        name: label,
        format: 'DRIVE',
        driveSourceUrl: url,
        status: 'queued',
        stepLabel: 'Đang chờ',
        progress: 0,
      },
    ]);
  };

  // ---- Sync Backend Job Status into Local Queue ----
  const mergeBackendJob = useCallback(
    (job: BackendBatchJob) => {
      setQueue((prev) => {
        const next = [...prev];
        job.items.forEach((remote) => {
          const idx = next.findIndex(
            (q) =>
              q.remoteItemId === remote.id ||
              (q.jobId === job.id && q.name === remote.original_filename),
          );
          const mapped: LocalQueueItem = {
            localId: idx >= 0 ? next[idx].localId : `rem_${remote.id}`,
            kind: RAW_EXTENSIONS.has(remote.source_format) ? 'raw' : 'image',
            name: remote.original_filename,
            format: remote.source_format,
            uri: idx >= 0 ? next[idx].uri : undefined,
            jobId: job.id,
            remoteItemId: remote.id,
            status: remote.status,
            stepLabel: remote.step_label,
            progress: remote.progress,
            beforeUrl: remote.before_url ? api.absoluteUrl(remote.before_url) : undefined,
            afterUrl: remote.after_url ? api.absoluteUrl(remote.after_url) : undefined,
            outputFilename: remote.output_filename || undefined,
            outputBytes: remote.output_bytes || undefined,
            rotationAppliedDeg: remote.rotation_applied_deg,
            facesLocked: remote.faces_locked,
            textRegionsLocked: remote.text_regions_locked,
            driveWebLink: remote.drive_web_link || undefined,
            error: remote.error || undefined,
          };
          if (idx >= 0) next[idx] = mapped;
          else next.push(mapped);
        });
        return next;
      });
    },
    [api],
  );

  const handleCheckServer = async (): Promise<{ ok: boolean; message: string }> => {
    try {
      const h = await api.checkHealth();
      return {
        ok: true,
        message: `Kết nối thành công: ${h.app_name} (OAuth Drive: ${h.google_oauth_configured ? 'Sẵn sàng' : 'Chưa cấu hình .env'})`,
      };
    } catch (err) {
      return {
        ok: false,
        message: `Không kết nối được ${apiBaseUrl} (${err instanceof Error ? err.message : 'Lỗi mạng'})`,
      };
    }
  };

  const runOnDeviceFallback = async (itemsToProcess: LocalQueueItem[]) => {
    const localImages = itemsToProcess.filter((i) => i.kind === 'image' && i.uri);
    if (!localImages.length) {
      Alert.alert(
        'Cần kết nối Backend',
        'File RAW (CR3/ARW/NEF) và link Google Drive cần kết nối máy chủ Backend FastAPI.',
      );
      return;
    }

    setIsProcessing(true);
    let doneCount = 0;
    for (const item of localImages) {
      setQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId
            ? { ...q, status: 'processing', stepLabel: 'Xử lý trên máy...', progress: 50 }
            : q,
        ),
      );
      try {
        const actions: ImageManipulator.Action[] = [];
        if (options.long_edge) {
          actions.push({ resize: { width: options.long_edge } });
        }
        const manipulated = await ImageManipulator.manipulateAsync(item.uri!, actions, {
          compress: Math.max(0.7, Math.min(0.98, options.jpeg_quality / 100)),
          format: ImageManipulator.SaveFormat.JPEG,
        });
        const info = await FileSystem.getInfoAsync(manipulated.uri);
        const stem = item.name.replace(/\.[^.]+$/, '');
        const outName = `${options.file_prefix}${stem}_sRGB.jpg`;
        doneCount += 1;
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  status: 'done',
                  stepLabel: 'Xong (Trên máy)',
                  progress: 100,
                  afterUrl: manipulated.uri,
                  outputFilename: outName,
                  outputBytes: info.exists && 'size' in info ? info.size : undefined,
                  rotationAppliedDeg: 0,
                  facesLocked: 0,
                  textRegionsLocked: 0,
                }
              : q,
          ),
        );
      } catch (err) {
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  status: 'failed',
                  stepLabel: 'Lỗi xử lý',
                  error: err instanceof Error ? err.message : 'Lỗi không xác định',
                }
              : q,
          ),
        );
      }
    }
    setIsProcessing(false);
    Alert.alert(
      'Hoàn tất xử lý trên máy ✅',
      `Đã chuẩn hóa ${doneCount} ảnh JPG (${options.long_edge ? `${options.long_edge}px` : 'Gốc'}). Chạm vào ảnh để so sánh Before/After và lưu về Album.`,
    );
  };

  // ---- Start Real Batch Processing via FastAPI Backend (with On-Device fallback) ----
  const handleStartBatch = async () => {
    const pending = queue.filter((q) => q.status === 'queued' || q.status === 'failed');
    if (!pending.length) {
      const firstDone = queue.find((q) => q.status === 'done' && q.afterUrl);
      if (firstDone) setCompareItem(firstDone);
      return;
    }

    try {
      setIsProcessing(true);
      let effectiveOptions = options;

      // Upload image watermark logo first if enabled & not uploaded yet
      if (
        options.watermark.enabled &&
        options.watermark.type === 'image' &&
        options.watermark.image_local_uri &&
        !options.watermark.image_id
      ) {
        const wmRes = await api.uploadWatermarkImage(
          options.watermark.image_local_uri,
          options.watermark.image_filename || 'watermark.png',
        );
        effectiveOptions = {
          ...options,
          watermark: { ...options.watermark, image_id: wmRes.image_id },
        };
        setOptions(effectiveOptions);
      }

      const destination: DriveDestination | null =
        activeAccount && activeFolder
          ? {
              account_id: activeAccount.id,
              folder_id: activeFolder.id,
              make_public: activeFolder.is_public,
            }
          : null;

      const fileItems = pending.filter((p) => p.kind !== 'drive_link' && p.uri);
      const driveLinkItems = pending.filter((p) => p.kind === 'drive_link' && p.driveSourceUrl);
      const createdJobIds: string[] = [];

      if (fileItems.length > 0) {
        const job = await api.createUploadJob(fileItems, effectiveOptions, destination);
        createdJobIds.push(job.id);
        setQueue((prev) =>
          prev.map((q) => {
            const matchIdx = fileItems.findIndex((f) => f.localId === q.localId);
            if (matchIdx === -1) return q;
            const remote = job.items[matchIdx];
            return {
              ...q,
              jobId: job.id,
              remoteItemId: remote?.id,
              status: 'processing',
              stepLabel: 'Đang xử lý...',
              progress: 10,
            };
          }),
        );
      }

      for (const drvItem of driveLinkItems) {
        const job = await api.createDriveFolderJob(
          drvItem.driveSourceUrl!,
          activeAccount?.id || null,
          effectiveOptions,
          destination,
        );
        createdJobIds.push(job.id);
        setQueue((prev) => prev.filter((q) => q.localId !== drvItem.localId));
      }

      // Poll backend job status until all jobs finish
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      pollTimerRef.current = setInterval(async () => {
        try {
          const states = await Promise.all(createdJobIds.map((id) => api.getJob(id)));
          states.forEach(mergeBackendJob);
          const allFinished = states.every(
            (j) => j.status === 'completed' || j.status === 'completed_with_errors' || j.status === 'failed',
          );
          if (allFinished) {
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
            setIsProcessing(false);
            const totalDone = states.reduce((acc, j) => acc + j.completed_items, 0);
            const failedJob = states.find((j) => j.error);
            if (failedJob?.error) {
              Alert.alert('Thông báo xử lý', failedJob.error);
            } else {
              Alert.alert(
                'Hoàn tất xử lý ✅',
                destination
                  ? `Đã xuất ${totalDone} ảnh JPG sRGB và đẩy lên Google Drive.`
                  : `Đã xử lý xong ${totalDone} ảnh JPG sRGB. Chạm vào ảnh để so sánh Before/After.`,
              );
            }
          }
        } catch {
          // Keep polling quietly on temporary 4G fluctuation
        }
      }, 900);
    } catch (err) {
      setIsProcessing(false);
      const hasLocalImages = pending.some((p) => p.kind === 'image' && p.uri);
      Alert.alert(
        'Chưa kết nối được Backend API',
        `${err instanceof Error ? err.message : 'Không thể kết nối máy chủ.'}\n\nĐịa chỉ hiện tại: ${apiBaseUrl}`,
        hasLocalImages
          ? [
              { text: 'Cấu hình Server', onPress: () => setShowSettingsSheet(true) },
              { text: 'Xử lý nhanh trên iPhone', onPress: () => runOnDeviceFallback(pending) },
              { text: 'Đóng', style: 'cancel' },
            ]
          : [
              { text: 'Cấu hình Server', onPress: () => setShowSettingsSheet(true) },
              { text: 'Đóng', style: 'cancel' },
            ],
      );
    }
  };

  const pendingCount = queue.filter((q) => q.status === 'queued' || q.status === 'failed').length;
  const doneWithPreview = queue.find((q) => q.status === 'done' && q.afterUrl);

  const ctaLabel = isProcessing
    ? 'Đang xử lý hàng loạt trên Server...'
    : pendingCount > 0
      ? activeFolder
        ? `Xử lý & Đẩy Drive ${activeFolder.is_public ? '(Public)' : ''} (${pendingCount})`
        : `Xử lý ảnh JPG sRGB (${pendingCount})`
      : doneWithPreview
        ? 'Mở kiểm tra Before / After'
        : 'Thêm ảnh để bắt đầu';

  const ctaDisabled = isProcessing || (pendingCount === 0 && !doneWithPreview);

  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      {isGlass && (
        <LinearGradient
          colors={palette.wallpaperColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}

      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <View style={styles.contentWrap}>
          <TopBar
            longEdge={options.long_edge}
            onOpenTheme={() => setShowThemeSheet(true)}
            onOpenSettings={() => setShowSettingsSheet(true)}
          />

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* STEP 1: TWO LARGE INPUT BUTTONS */}
            <View style={styles.inputRow}>
              <TouchableOpacity activeOpacity={0.85} onPress={handlePickFromAlbum} style={styles.inputCol}>
                <GlassCard style={styles.inputCard}>
                  <View style={styles.inputInner}>
                    <View style={styles.inputTop}>
                      <View style={[styles.inputIcon, { backgroundColor: palette.accent }]}>
                        <Text style={styles.inputIconText}>🖼️</Text>
                      </View>
                      <View
                        style={[
                          styles.badge,
                          {
                            backgroundColor: isGlass
                              ? palette.glassPillFill
                              : palette.surfaceSecondary,
                          },
                        ]}
                      >
                        <Text style={[styles.badgeText, { color: palette.text }]}>RAW/JPG</Text>
                      </View>
                    </View>
                    <View>
                      <Text style={[styles.inputTitle, { color: palette.text }]}>Chọn từ Album</Text>
                      <Text style={[styles.inputSub, { color: palette.muted }]}>
                        CR3, ARW, NEF, HEIC
                      </Text>
                    </View>
                  </View>
                </GlassCard>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => setShowDriveLinkSheet(true)}
                style={styles.inputCol}
              >
                <GlassCard style={styles.inputCard}>
                  <View style={styles.inputInner}>
                    <View style={styles.inputTop}>
                      <View
                        style={[
                          styles.inputIcon,
                          {
                            backgroundColor: isGlass
                              ? palette.glassPillFill
                              : palette.surfaceSecondary,
                          },
                        ]}
                      >
                        <Text style={styles.inputIconText}>🔗</Text>
                      </View>
                      <View
                        style={[
                          styles.badge,
                          {
                            backgroundColor: isGlass
                              ? palette.glassPillFill
                              : palette.surfaceSecondary,
                          },
                        ]}
                      >
                        <Text style={[styles.badgeText, { color: palette.text }]}>Server</Text>
                      </View>
                    </View>
                    <View>
                      <Text style={[styles.inputTitle, { color: palette.text }]}>
                        Dán link Drive
                      </Text>
                      <Text style={[styles.inputSub, { color: palette.muted }]}>
                        Kéo thẳng RAW xử lý
                      </Text>
                    </View>
                  </View>
                </GlassCard>
              </TouchableOpacity>
            </View>

            {/* STEP 2: DESTINATION GOOGLE DRIVE CARD */}
            <DriveDestinationCard
              account={activeAccount}
              folder={activeFolder}
              onOpenManager={() => {
                refreshAccounts();
                setShowDriveAccountSheet(true);
              }}
              onCopyPublicLink={handleCopyPublicLink}
            />

            {/* STEP 3: PRESETS, COLOR (20%), DENOISE (60%), SKIN (50%), WATERMARK (OFF DEFAULT) */}
            <ProcessingControls
              options={options}
              onChange={setOptions}
              onPickWatermarkImage={handlePickWatermarkImage}
            />

            {/* STEP 4: BATCH QUEUE GRID */}
            <BatchQueueGrid
              items={queue}
              isProcessing={isProcessing}
              onRemoveItem={(localId) => setQueue((prev) => prev.filter((q) => q.localId !== localId))}
              onClearAll={() => setQueue([])}
              onOpenCompare={(item) => setCompareItem(item)}
            />
          </ScrollView>

          {/* STICKY BOTTOM CTA IN THUMB ZONE */}
          <GlassCard borderRadius={22} intensity={52} style={styles.bottomBar}>
            <TouchableOpacity
              disabled={ctaDisabled}
              onPress={handleStartBatch}
              style={[
                styles.ctaBtn,
                {
                  backgroundColor: palette.accent,
                  opacity: ctaDisabled ? 0.45 : 1,
                },
              ]}
            >
              <Text style={[styles.ctaText, { color: palette.accentText }]}>{ctaLabel}</Text>
            </TouchableOpacity>
          </GlassCard>
        </View>
      </SafeAreaView>

      {/* SHEETS & MODALS */}
      <ThemeSheet visible={showThemeSheet} onClose={() => setShowThemeSheet(false)} />
      <DriveLinkSheet
        visible={showDriveLinkSheet}
        onClose={() => setShowDriveLinkSheet(false)}
        onSubmitLink={handleAddDriveLink}
      />
      <ExportSettingsSheet
        visible={showSettingsSheet}
        options={options}
        apiBaseUrl={apiBaseUrl}
        onChangeOptions={setOptions}
        onChangeApiBaseUrl={setApiBaseUrl}
        onCheckServer={handleCheckServer}
        onClose={() => setShowSettingsSheet(false)}
      />
      <DriveAccountSheet
        visible={showDriveAccountSheet}
        accounts={accounts}
        activeAccountId={activeAccountId}
        folders={folders}
        activeFolderId={activeFolderId}
        loadingFolders={loadingFolders}
        onClose={() => setShowDriveAccountSheet(false)}
        onConnectNewAccount={handleConnectDriveAccount}
        onSelectAccount={setActiveAccountId}
        onRemoveAccount={handleRemoveDriveAccount}
        onSelectFolder={(folder) => setActiveFolderId(folder.id)}
        onCreateFolder={handleCreateFolder}
        onToggleFolderPublic={handleToggleFolderPublic}
        onRefresh={refreshAccounts}
      />
      <BeforeAfterModal
        visible={Boolean(compareItem)}
        item={compareItem}
        onClose={() => setCompareItem(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  safe: {
    flex: 1,
  },
  contentWrap: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 12,
  },
  scrollContent: {
    paddingBottom: 16,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  inputCol: {
    flex: 1,
  },
  inputCard: {},
  inputInner: {
    padding: 13,
    gap: 12,
  },
  inputTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  inputIcon: {
    width: 38,
    height: 38,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputIconText: {
    fontSize: 18,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  inputTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  inputSub: {
    fontSize: 12,
    marginTop: 2,
  },
  bottomBar: {
    padding: 8,
    marginTop: 6,
  },
  ctaBtn: {
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
