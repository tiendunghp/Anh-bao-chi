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
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  isNativePressEngineAvailable,
  processImageOnDevice,
  shareFilesNative,
} from '../../modules/press-image-engine';
import { BatchQueueGrid } from '../components/BatchQueueGrid';
import { BeforeAfterModal } from '../components/BeforeAfterModal';
import { BreadcrumbItem, DriveAccountSheet } from '../components/DriveAccountSheet';
import { DriveDestinationCard } from '../components/DriveDestinationCard';
import { DriveLinkSheet } from '../components/DriveLinkSheet';
import { ExportSettingsSheet } from '../components/ExportSettingsSheet';
import { GlassCard } from '../components/GlassCard';
import { ProcessingControls } from '../components/ProcessingControls';
import { ThemeSheet } from '../components/ThemeSheet';
import { TopBar } from '../components/TopBar';
import { DEFAULT_API_BASE_URL, PressApiClient } from '../services/api';
import {
  connectGoogleDriveWithAccessToken,
  connectGoogleDriveWithPkce,
  createDirectDriveFolder,
  downloadDriveFolderImagesDirect,
  getSavedGoogleIosClientId,
  listDirectDriveAccounts,
  listDirectDriveFolders,
  removeDirectDriveAccount,
  toggleDirectFolderPublic,
  uploadJpgDirectToDrive,
} from '../services/googleDriveDirect';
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
const STORAGE_ENGINE_MODE = 'anhbaochi.engineMode';
const RAW_EXTENSIONS = new Set(['CR3', 'CR2', 'ARW', 'NEF', 'DNG', 'RAF', 'ORF', 'RW2', 'PEF', 'SRW']);

export const MainScreen: React.FC = () => {
  const { isGlass, palette } = useAppTheme();

  // Default to standalone on-device iPhone mode (no backend server required!)
  const [engineMode, setEngineModeState] = useState<'device' | 'server'>('device');
  const [apiBaseUrl, setApiBaseUrlState] = useState<string>(DEFAULT_API_BASE_URL);
  const api = useMemo(() => new PressApiClient(apiBaseUrl), [apiBaseUrl]);

  // Processing options (strictly matching finalized defaults: color 20%, denoise 60%, skin 50%, watermark OFF)
  const [options, setOptions] = useState<ProcessingOptions>(DEFAULT_PROCESSING_OPTIONS);

  // Multi-account Google Drive state (starts completely empty until user connects)
  const [savedIosClientId, setSavedIosClientId] = useState<string>('');
  const [accounts, setAccounts] = useState<DriveAccountSummary[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);
  const [browseMode, setBrowseMode] = useState<'drive' | 'shared'>('drive');
  const [folderStack, setFolderStack] = useState<BreadcrumbItem[]>([{ id: 'root', name: 'My Drive' }]);
  const [folders, setFolders] = useState<DriveFolderInfo[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<DriveFolderInfo | null>(null);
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
  const activeFolder = selectedFolder;

  // Load saved preferences on mount
  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(STORAGE_API_URL),
      AsyncStorage.getItem(STORAGE_ENGINE_MODE),
      getSavedGoogleIosClientId(),
    ])
      .then(([savedUrl, savedMode, savedClientId]) => {
        if (savedUrl) setApiBaseUrlState(savedUrl);
        if (savedMode === 'device' || savedMode === 'server') setEngineModeState(savedMode);
        if (savedClientId) setSavedIosClientId(savedClientId);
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

  const setEngineMode = (mode: 'device' | 'server') => {
    setEngineModeState(mode);
    AsyncStorage.setItem(STORAGE_ENGINE_MODE, mode).catch(() => {});
  };

  // Load connected Google Drive accounts (direct on iPhone or via Backend)
  const refreshAccounts = useCallback(async () => {
    try {
      const list =
        engineMode === 'device'
          ? await listDirectDriveAccounts()
          : await api.listDriveAccounts();
      setAccounts(list);
      if (list.length > 0 && (!activeAccountId || !list.some((a) => a.id === activeAccountId))) {
        setActiveAccountId(list[0].id);
      } else if (list.length === 0) {
        setActiveAccountId(null);
        setFolders([]);
        setSelectedFolder(null);
        setFolderStack([{ id: 'root', name: 'My Drive' }]);
      }
    } catch {
      if (engineMode === 'server') {
        setAccounts([]);
      }
    }
  }, [engineMode, api, activeAccountId]);

  const loadFoldersForAccount = useCallback(
    async (accountId: string, parentId: string = 'root', mode: 'drive' | 'shared' = 'drive') => {
      try {
        setLoadingFolders(true);
        const list =
          engineMode === 'device'
            ? await listDirectDriveFolders(accountId, parentId, mode)
            : await api.listDriveFolders(accountId, parentId);
        setFolders(list);
        setSelectedFolder((prev) => {
          if (prev) return prev;
          return list[0] || null;
        });
      } catch (err) {
        Alert.alert(
          'Không đọc được thư mục Drive',
          err instanceof Error ? err.message : 'Vui lòng kiểm tra kết nối Google Drive.',
        );
      } finally {
        setLoadingFolders(false);
      }
    },
    [engineMode, api],
  );

  useEffect(() => {
    refreshAccounts();
  }, [refreshAccounts]);

  const currentParentId = folderStack[folderStack.length - 1]?.id || 'root';

  useEffect(() => {
    if (activeAccountId) {
      loadFoldersForAccount(activeAccountId, currentParentId, browseMode);
    } else {
      setFolders([]);
      setSelectedFolder(null);
    }
  }, [activeAccountId, currentParentId, browseMode, loadFoldersForAccount]);

  const handleSelectAccount = (accountId: string) => {
    setActiveAccountId(accountId);
    setSelectedFolder(null);
    setBrowseMode('drive');
    setFolderStack([{ id: 'root', name: 'My Drive' }]);
  };

  const handleSwitchBrowseMode = (mode: 'drive' | 'shared') => {
    setBrowseMode(mode);
    setFolderStack([{ id: 'root', name: mode === 'shared' ? 'Được chia sẻ' : 'My Drive' }]);
  };

  const handleOpenSubfolder = (folder: DriveFolderInfo) => {
    setFolderStack((prev) => [
      ...prev,
      {
        id: folder.id,
        name: folder.name,
        web_view_link: folder.web_view_link,
        is_public: folder.is_public,
      },
    ]);
  };

  const handleNavigateBack = () => {
    setFolderStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  };

  const handleNavigateToCrumb = (index: number) => {
    setFolderStack((prev) => prev.slice(0, index + 1));
  };

  // ---- Google Drive OAuth & Public Folder Actions ----
  const handleConnectWithPkce = async (iosClientId: string) => {
    const acc = await connectGoogleDriveWithPkce(iosClientId);
    setSavedIosClientId(iosClientId.trim());
    await refreshAccounts();
    handleSelectAccount(acc.id);
    Alert.alert('Kết nối thành công ✅', `Đã kết nối tài khoản Google Drive: ${acc.email}`);
  };

  const handleConnectWithAccessToken = async (token: string) => {
    const acc = await connectGoogleDriveWithAccessToken(token);
    await refreshAccounts();
    handleSelectAccount(acc.id);
    Alert.alert('Kết nối thành công ✅', `Đã kết nối tài khoản Google Drive: ${acc.email}`);
  };

  const handleConnectViaServer = async () => {
    const { auth_url } = await api.getDriveAuthUrl('anhbaochi://oauth-done');
    await WebBrowser.openAuthSessionAsync(auth_url, 'anhbaochi://oauth-done');
    await refreshAccounts();
  };

  const handleRemoveDriveAccount = async (accountId: string) => {
    try {
      if (engineMode === 'device') {
        await removeDirectDriveAccount(accountId);
      } else {
        await api.removeDriveAccount(accountId);
      }
      await refreshAccounts();
    } catch (err) {
      Alert.alert('Lỗi', err instanceof Error ? err.message : 'Không thể gỡ tài khoản.');
    }
  };

  const handleCreateFolder = async (name: string, makePublic: boolean, parentId: string) => {
    if (!activeAccountId) return;
    const created =
      engineMode === 'device'
        ? await createDirectDriveFolder(activeAccountId, name, makePublic, parentId)
        : await api.createDriveFolder(activeAccountId, name, makePublic, parentId);
    setFolders((prev) => [created, ...prev]);
    setSelectedFolder(created);
  };

  const handleToggleFolderPublic = async (folder: DriveFolderInfo, nextPublic: boolean) => {
    if (!activeAccountId) return;
    try {
      const updated =
        engineMode === 'device'
          ? await toggleDirectFolderPublic(activeAccountId, folder.id, nextPublic)
          : await api.toggleFolderPublic(activeAccountId, folder.id, nextPublic);
      setFolders((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFolder((prev) => (prev && prev.id === updated.id ? updated : prev));
      setFolderStack((prev) =>
        prev.map((c) =>
          c.id === updated.id
            ? { ...c, is_public: updated.is_public, web_view_link: updated.web_view_link }
            : c,
        ),
      );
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
        image_id: null,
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

  // ---- NATIVE ON-DEVICE IPHONE GPU BATCH ENGINE (Swift CoreImage + Vision + Direct Drive Upload) ----
  const runNativeOnDeviceBatch = async (pending: LocalQueueItem[]) => {
    setIsProcessing(true);
    let workingItems: LocalQueueItem[] = [...pending];

    try {
      // 1. If any item is a Google Drive source folder link, download its images directly onto iPhone
      const driveLinks = pending.filter((p) => p.kind === 'drive_link' && p.driveSourceUrl);
      if (driveLinks.length > 0) {
        if (!activeAccount) {
          setIsProcessing(false);
          Alert.alert(
            'Chưa kết nối Google Drive',
            'Vui lòng kết nối tài khoản Google Drive trước để đọc thư mục nguồn.',
            [
              { text: 'Kết nối Drive', onPress: () => setShowDriveAccountSheet(true) },
              { text: 'Đóng', style: 'cancel' },
            ],
          );
          return;
        }
        const expanded: LocalQueueItem[] = workingItems.filter((i) => i.kind !== 'drive_link');
        for (const dlItem of driveLinks) {
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === dlItem.localId
                ? { ...q, status: 'processing', stepLabel: 'Đang tải từ Drive...', progress: 20 }
                : q,
            ),
          );
          const downloaded = await downloadDriveFolderImagesDirect(
            activeAccount.id,
            dlItem.driveSourceUrl!,
          );
          const newItems: LocalQueueItem[] = downloaded.map((f, idx) => ({
            localId: `dl_${Date.now()}_${idx}`,
            kind: RAW_EXTENSIONS.has(f.format) ? 'raw' : 'image',
            name: f.name,
            format: f.format,
            uri: f.localUri,
            sizeBytes: f.sizeBytes,
            status: 'queued',
            stepLabel: 'Đang chờ',
            progress: 0,
          }));
          expanded.push(...newItems);
          setQueue((prev) => [
            ...prev.filter((q) => q.localId !== dlItem.localId),
            ...newItems,
          ]);
        }
        workingItems = expanded;
      }

      // 2. Process every image natively on iPhone GPU (Swift CoreImage + Vision)
      const useNativeSwift = isNativePressEngineAvailable();
      let doneCount = 0;
      let uploadedCount = 0;
      const totalFiles = workingItems.filter((w) => Boolean(w.uri)).length;
      let fileIdx = 0;

      for (const item of workingItems) {
        if (!item.uri) continue;
        fileIdx += 1;

        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? { ...q, status: 'processing', stepLabel: 'Cân thẳng, sáng & da...', progress: 40 }
              : q,
          ),
        );

        const stem = item.name.replace(/\.[^.]+$/, '');
        const renameBase = options.rename_base.trim().replace(/[\\/:*?"<>|]/g, '_');
        const prefix = options.file_prefix.trim().replace(/[\\/:*?"<>|]/g, '_');
        const outFilename = renameBase
          ? totalFiles > 1
            ? `${renameBase}_${String(fileIdx).padStart(3, '0')}.jpg`
            : `${renameBase}.jpg`
          : `${prefix}${stem}.jpg`;

        try {
          let outUri = '';
          let outBytes = 0;
          let rotationDeg = 0;
          let facesLocked = 0;
          let textRegionsLocked = 0;

          if (useNativeSwift) {
            const res = await processImageOnDevice(item.uri, {
              preset: options.preset,
              autoStraighten: options.auto_straighten,
              autoLight: options.auto_light,
              colorAdjust: options.color_adjust,
              denoiseSharpen: options.denoise_sharpen,
              skinSmooth: options.skin_smooth,
              longEdge: options.long_edge ?? 0,
              jpegQuality: options.jpeg_quality,
              preserveExif: options.preserve_exif,
              watermarkEnabled: options.watermark.enabled,
              watermarkType: options.watermark.type,
              watermarkText: options.watermark.text,
              watermarkImageUri: options.watermark.image_local_uri || '',
              watermarkPosition: options.watermark.position,
              watermarkOpacity: options.watermark.opacity,
              outputFilename: outFilename,
            });
            outUri = res.outputUri;
            outBytes = res.outputBytes;
            rotationDeg = res.rotationAppliedDeg;
            facesLocked = res.facesLocked;
            textRegionsLocked = res.textRegionsLocked;
          } else {
            const actions: ImageManipulator.Action[] = options.long_edge
              ? [{ resize: { width: options.long_edge } }]
              : [];
            const manip = await ImageManipulator.manipulateAsync(item.uri, actions, {
              compress: Math.max(0.7, Math.min(0.98, options.jpeg_quality / 100)),
              format: ImageManipulator.SaveFormat.JPEG,
            });
            const info = await FileSystem.getInfoAsync(manip.uri);
            outUri = manip.uri;
            outBytes = info.exists && 'size' in info ? info.size : 0;
          }

          // 3. Upload straight to connected Google Drive destination folder (if configured)
          let driveWebLink: string | undefined;
          if (activeAccount && activeFolder) {
            setQueue((prev) =>
              prev.map((q) =>
                q.localId === item.localId
                  ? { ...q, status: 'processing', stepLabel: 'Đang đẩy lên Drive...', progress: 88 }
                  : q,
              ),
            );
            const uploaded = await uploadJpgDirectToDrive(
              activeAccount.id,
              activeFolder.id,
              outUri,
              outFilename,
            );
            driveWebLink = uploaded.webViewLink;
            uploadedCount += 1;
          }

          doneCount += 1;
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === item.localId
                ? {
                    ...q,
                    status: 'done',
                    stepLabel: driveWebLink ? 'Đã lên Drive ✓' : 'Hoàn tất ✓',
                    progress: 100,
                    afterUrl: outUri,
                    outputFilename: outFilename,
                    outputBytes: outBytes,
                    rotationAppliedDeg: rotationDeg,
                    facesLocked,
                    textRegionsLocked,
                    driveWebLink,
                  }
                : q,
            ),
          );
        } catch (itemErr) {
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === item.localId
                ? {
                    ...q,
                    status: 'failed',
                    stepLabel: 'Lỗi xử lý',
                    error: itemErr instanceof Error ? itemErr.message : 'Lỗi không xác định',
                  }
                : q,
            ),
          );
        }
      }

      setIsProcessing(false);
      Alert.alert(
        'Hoàn tất xử lý ✅',
        uploadedCount > 0
          ? `Đã chỉnh xong ${doneCount} ảnh và đẩy ${uploadedCount} ảnh lên Google Drive (${activeFolder?.name}). Chạm ảnh để kiểm tra Before/After.`
          : `Đã chỉnh xong ${doneCount} ảnh trên iPhone. Bấm "Chia sẻ sang Drive / Zalo" ở dưới hoặc chạm vào ảnh để xem Before/After.`,
      );
    } catch (err) {
      setIsProcessing(false);
      Alert.alert(
        'Lỗi xử lý hàng loạt',
        err instanceof Error ? err.message : 'Không thể hoàn tất quá trình xử lý.',
      );
    }
  };

  // ---- Rename an already-processed output file cleanly (updates local path for Share Sheet / Drive) ----
  const handleRenameOutput = async (localId: string, newFilename: string) => {
    const targetItem = queue.find((q) => q.localId === localId);
    if (!targetItem) return;

    let updatedAfterUrl = targetItem.afterUrl;
    if (targetItem.afterUrl && targetItem.afterUrl.startsWith('file://')) {
      try {
        const lastSlash = targetItem.afterUrl.lastIndexOf('/');
        const dirUri = targetItem.afterUrl.slice(0, lastSlash + 1);
        const destUri = `${dirUri}${newFilename}`;
        if (destUri !== targetItem.afterUrl) {
          await FileSystem.moveAsync({ from: targetItem.afterUrl, to: destUri });
          updatedAfterUrl = destUri;
        }
      } catch {
        // Keep existing file URI if rename on filesystem fails
      }
    }

    setQueue((prev) =>
      prev.map((q) =>
        q.localId === localId
          ? { ...q, outputFilename: newFilename, afterUrl: updatedAfterUrl }
          : q,
      ),
    );
    setCompareItem((prev) =>
      prev && prev.localId === localId
        ? { ...prev, outputFilename: newFilename, afterUrl: updatedAfterUrl }
        : prev,
    );
  };

  // ---- Direct Batch Share via iOS Share Sheet (Google Drive app / Zalo / AirDrop / Files) ----
  const handleShareAllViaSheet = async () => {
    const doneItems = queue.filter((q) => q.status === 'done' && q.afterUrl);
    if (!doneItems.length) return;
    try {
      const localUris: string[] = [];
      for (const item of doneItems) {
        const src = item.afterUrl!;
        if (src.startsWith('http://') || src.startsWith('https://')) {
          const fname = item.outputFilename || `${item.name.replace(/\.[^.]+$/, '')}.jpg`;
          const target = `${FileSystem.cacheDirectory}${fname}`;
          const dl = await FileSystem.downloadAsync(src, target);
          localUris.push(dl.uri);
        } else {
          localUris.push(src);
        }
      }

      if (isNativePressEngineAvailable()) {
        await shareFilesNative(localUris);
      } else if (localUris[0]) {
        await Share.share({ url: localUris[0] });
      }
    } catch (err) {
      Alert.alert(
        'Lỗi mở bảng chia sẻ iOS',
        err instanceof Error ? err.message : 'Không thể chia sẻ ảnh.',
      );
    }
  };

  // ---- Sync Backend Job Status into Local Queue (Server mode) ----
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

  // ---- Start Batch Processing (Dispatches to Native iPhone Engine OR Backend FastAPI) ----
  const handleStartBatch = async () => {
    const pending = queue.filter((q) => q.status === 'queued' || q.status === 'failed');
    if (!pending.length) {
      const firstDone = queue.find((q) => q.status === 'done' && q.afterUrl);
      if (firstDone) setCompareItem(firstDone);
      return;
    }

    if (engineMode === 'device') {
      await runNativeOnDeviceBatch(pending);
      return;
    }

    // Server mode (FastAPI Backend)
    try {
      setIsProcessing(true);
      let effectiveOptions = options;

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

      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      pollTimerRef.current = setInterval(async () => {
        try {
          const states = await Promise.all(createdJobIds.map((id) => api.getJob(id)));
          states.forEach(mergeBackendJob);
          const allFinished = states.every(
            (j) =>
              j.status === 'completed' ||
              j.status === 'completed_with_errors' ||
              j.status === 'failed',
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
          // Ignore transient network drops during polling
        }
      }, 900);
    } catch (err) {
      setIsProcessing(false);
      Alert.alert(
        'Chưa kết nối được Backend API',
        `${err instanceof Error ? err.message : 'Không thể kết nối máy chủ.'}\n\nBạn có thể chuyển sang chế độ Trực tiếp trên iPhone để xử lý ngay không cần server.`,
        [
          {
            text: 'Chuyển xử lý trên iPhone',
            onPress: () => {
              setEngineMode('device');
              runNativeOnDeviceBatch(pending);
            },
          },
          { text: 'Cấu hình Server', onPress: () => setShowSettingsSheet(true) },
          { text: 'Đóng', style: 'cancel' },
        ],
      );
    }
  };

  const pendingCount = queue.filter((q) => q.status === 'queued' || q.status === 'failed').length;
  const doneWithPreview = queue.find((q) => q.status === 'done' && q.afterUrl);

  const ctaLabel = isProcessing
    ? engineMode === 'device'
      ? 'Đang xử lý trên iPhone GPU...'
      : 'Đang xử lý trên Server...'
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
                        <Text style={[styles.badgeText, { color: palette.text }]}>
                          {engineMode === 'device' ? 'Trực tiếp' : 'Server'}
                        </Text>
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
            <View style={{ gap: 8 }}>
              {queue.some((q) => q.status === 'done' && q.afterUrl) && !isProcessing && (
                <TouchableOpacity
                  onPress={handleShareAllViaSheet}
                  style={[
                    styles.shareAllBtn,
                    {
                      backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                      borderColor: palette.accent,
                    },
                  ]}
                >
                  <Text style={[styles.shareAllText, { color: palette.accent }]}>
                    📤 Chia sẻ trực tiếp sang Google Drive / Zalo (
                    {queue.filter((q) => q.status === 'done' && q.afterUrl).length} ảnh)
                  </Text>
                </TouchableOpacity>
              )}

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
            </View>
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
        engineMode={engineMode}
        options={options}
        apiBaseUrl={apiBaseUrl}
        onChangeEngineMode={setEngineMode}
        onChangeOptions={setOptions}
        onChangeApiBaseUrl={setApiBaseUrl}
        onCheckServer={handleCheckServer}
        onClose={() => setShowSettingsSheet(false)}
      />
      <DriveAccountSheet
        visible={showDriveAccountSheet}
        engineMode={engineMode}
        savedIosClientId={savedIosClientId}
        accounts={accounts}
        activeAccountId={activeAccountId}
        browseMode={browseMode}
        folderStack={folderStack}
        folders={folders}
        selectedFolder={selectedFolder}
        loadingFolders={loadingFolders}
        onClose={() => setShowDriveAccountSheet(false)}
        onConnectWithPkce={handleConnectWithPkce}
        onConnectWithAccessToken={handleConnectWithAccessToken}
        onConnectViaServer={handleConnectViaServer}
        onSelectAccount={handleSelectAccount}
        onRemoveAccount={handleRemoveDriveAccount}
        onSwitchBrowseMode={handleSwitchBrowseMode}
        onOpenSubfolder={handleOpenSubfolder}
        onNavigateBack={handleNavigateBack}
        onNavigateToCrumb={handleNavigateToCrumb}
        onSelectFolder={(folder) => setSelectedFolder(folder)}
        onCreateFolder={handleCreateFolder}
        onToggleFolderPublic={handleToggleFolderPublic}
        onRefresh={async () => {
          await refreshAccounts();
          if (activeAccountId) {
            await loadFoldersForAccount(activeAccountId, currentParentId, browseMode);
          }
        }}
      />
      <BeforeAfterModal
        visible={Boolean(compareItem)}
        item={compareItem}
        publicFolderLink={activeFolder?.is_public ? activeFolder.web_view_link : null}
        onRenameOutput={handleRenameOutput}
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
  shareAllBtn: {
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareAllText: {
    fontSize: 13,
    fontWeight: '700',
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
