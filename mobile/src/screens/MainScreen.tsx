import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Linking,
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
import { GlassCard } from '../components/GlassCard';
import { ProcessingControls } from '../components/ProcessingControls';
import { SettingsSheet } from '../components/SettingsSheet';
import { TopBar } from '../components/TopBar';
import {
  connectGoogleDriveWithAccessToken,
  connectGoogleDriveWithPkce,
  createDirectDriveFolder,
  DEFAULT_GOOGLE_IOS_CLIENT_ID,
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
  DEFAULT_PROCESSING_OPTIONS,
  DriveAccountSummary,
  DriveFolderInfo,
  LocalQueueItem,
  PhotoExifInfo,
  ProcessingOptions,
} from '../types';

const RAW_EXTENSIONS = new Set(['CR3', 'CR2', 'ARW', 'NEF', 'DNG', 'RAF', 'ORF', 'RW2', 'PEF', 'SRW']);
const EXPORT_SETTINGS_STORAGE_KEY = 'anh_bao_chi_export_settings_v1';

export const MainScreen: React.FC = () => {
  const { isGlass, palette } = useAppTheme();

  // Processing options (defaults: Báo chí, long_edge=null (Gốc), jpeg_quality=95%, persisted in AsyncStorage)
  const [options, setOptions] = useState<ProcessingOptions>(DEFAULT_PROCESSING_OPTIONS);
  const settingsHydratedRef = useRef(false);

  // Multi-account Google Drive state (direct on iPhone, pre-filled default iOS Client ID)
  const [savedIosClientId, setSavedIosClientId] = useState<string>(DEFAULT_GOOGLE_IOS_CLIENT_ID);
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
  const [isCancelling, setIsCancelling] = useState(false);
  const cancelBatchRef = useRef(false);

  // Modals / Sheets
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [showDriveAccountSheet, setShowDriveAccountSheet] = useState(false);
  const [showDriveLinkSheet, setShowDriveLinkSheet] = useState(false);
  const [compareItem, setCompareItem] = useState<LocalQueueItem | null>(null);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === activeAccountId) || null,
    [accounts, activeAccountId],
  );
  const activeFolder = selectedFolder;

  const activeFolderUrl = useMemo(() => {
    if (!activeFolder) return null;
    return activeFolder.web_view_link || `https://drive.google.com/drive/folders/${activeFolder.id}`;
  }, [activeFolder]);

  // Load saved Google iOS Client ID & persisted Export Settings on mount
  useEffect(() => {
    getSavedGoogleIosClientId()
      .then((savedClientId) => {
        if (savedClientId) setSavedIosClientId(savedClientId);
      })
      .catch(() => {});

    AsyncStorage.getItem(EXPORT_SETTINGS_STORAGE_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<
            Pick<ProcessingOptions, 'long_edge' | 'jpeg_quality' | 'file_prefix'>
          >;
          setOptions((prev) => ({
            ...prev,
            long_edge:
              parsed.long_edge === null ||
              (typeof parsed.long_edge === 'number' && parsed.long_edge >= 600)
                ? parsed.long_edge
                : prev.long_edge,
            jpeg_quality:
              typeof parsed.jpeg_quality === 'number' &&
              parsed.jpeg_quality >= 70 &&
              parsed.jpeg_quality <= 100
                ? parsed.jpeg_quality
                : prev.jpeg_quality,
            file_prefix: typeof parsed.file_prefix === 'string' ? parsed.file_prefix : prev.file_prefix,
          }));
        }
      })
      .catch(() => {})
      .finally(() => {
        settingsHydratedRef.current = true;
      });
  }, []);

  // Persist user's export settings whenever long_edge / jpeg_quality / file_prefix changes
  useEffect(() => {
    if (!settingsHydratedRef.current) return;
    AsyncStorage.setItem(
      EXPORT_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        long_edge: options.long_edge,
        jpeg_quality: options.jpeg_quality,
        file_prefix: options.file_prefix,
      }),
    ).catch(() => {});
  }, [options.long_edge, options.jpeg_quality, options.file_prefix]);

  // Load connected Google Drive accounts directly from iPhone storage
  const refreshAccounts = useCallback(async () => {
    try {
      const list = await listDirectDriveAccounts();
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
      // Ignore storage read error
    }
  }, [activeAccountId]);

  const loadFoldersForAccount = useCallback(
    async (accountId: string, parentId: string = 'root', mode: 'drive' | 'shared' = 'drive') => {
      try {
        setLoadingFolders(true);
        const list = await listDirectDriveFolders(accountId, parentId, mode);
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
    [],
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

  const handleRemoveDriveAccount = async (accountId: string) => {
    try {
      await removeDirectDriveAccount(accountId);
      await refreshAccounts();
    } catch (err) {
      Alert.alert('Lỗi', err instanceof Error ? err.message : 'Không thể gỡ tài khoản.');
    }
  };

  const handleCreateFolder = async (name: string, makePublic: boolean, parentId: string) => {
    if (!activeAccountId) return;
    const created = await createDirectDriveFolder(activeAccountId, name, makePublic, parentId);
    setFolders((prev) => [created, ...prev]);
    setSelectedFolder(created);
  };

  const handleToggleFolderPublic = async (folder: DriveFolderInfo, nextPublic: boolean) => {
    if (!activeAccountId) return;
    try {
      const updated = await toggleDirectFolderPublic(activeAccountId, folder.id, nextPublic);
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

  const handleCopyFolderLink = async () => {
    if (!activeFolderUrl) return;
    await Clipboard.setStringAsync(activeFolderUrl);
    Alert.alert('Đã copy link thư mục ✅', activeFolderUrl);
  };

  const handleShareFolderLinkToZalo = async () => {
    if (!activeFolderUrl) return;
    try {
      await Clipboard.setStringAsync(activeFolderUrl);
      const canOpenZalo = await Linking.canOpenURL('zalo://');
      if (canOpenZalo) {
        await Linking.openURL('zalo://');
      } else {
        await Share.share({ message: activeFolderUrl, url: activeFolderUrl });
      }
    } catch (err) {
      Alert.alert(
        'Đã copy link thư mục',
        `Link đã được copy vào bộ nhớ tạm. Hãy dán vào Zalo để gửi:\n${activeFolderUrl}`,
      );
    }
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
            exif: true,
            preferredAssetRepresentationMode:
              ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
          });
          if (res.canceled || !res.assets.length) return;
          const added: LocalQueueItem[] = res.assets.map((asset, i) => {
            const name = asset.fileName || `IMG_${Date.now()}_${i}.jpg`;
            const ext = (name.split('.').pop() || 'JPG').toUpperCase();
            const origW = asset.width || undefined;
            const origH = asset.height || undefined;
            const origLong = origW && origH ? Math.max(origW, origH) : undefined;
            return {
              localId: `loc_${Date.now()}_${i}`,
              kind: RAW_EXTENSIONS.has(ext) ? 'raw' : 'image',
              name,
              format: ext,
              uri: asset.uri,
              mimeType: asset.mimeType || 'image/jpeg',
              sizeBytes: asset.fileSize,
              originalBytes: asset.fileSize,
              originalWidth: origW,
              originalHeight: origH,
              originalLongEdge: origLong,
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
              originalBytes: asset.size,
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

  // ---- Cancel running batch processing cleanly ----
  const handleCancelBatch = () => {
    if (!isProcessing || isCancelling) return;
    cancelBatchRef.current = true;
    setIsCancelling(true);
  };

  // ---- NATIVE ON-DEVICE IPHONE GPU BATCH ENGINE ----
  const handleStartBatch = async () => {
    const pending = queue.filter((q) => q.status === 'queued' || q.status === 'failed');
    if (!pending.length) {
      const firstDone = queue.find((q) => q.status === 'done' && q.afterUrl);
      if (firstDone) setCompareItem(firstDone);
      return;
    }

    cancelBatchRef.current = false;
    setIsCancelling(false);
    setIsProcessing(true);
    let workingItems: LocalQueueItem[] = [...pending];
    let doneCount = 0;
    let uploadedCount = 0;

    try {
      // 1. Download images from any pasted Google Drive source folder links directly onto iPhone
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
          if (cancelBatchRef.current) break;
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
      const totalFiles = workingItems.filter((w) => Boolean(w.uri)).length;
      let fileIdx = 0;

      for (const item of workingItems) {
        if (cancelBatchRef.current) break;
        if (!item.uri) continue;
        fileIdx += 1;

        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? { ...q, status: 'processing', stepLabel: 'Cân sáng, màu, nét & da...', progress: 40 }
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
          let outWidth: number | undefined;
          let outHeight: number | undefined;
          let outLongEdge: number | undefined;
          let origWidth = item.originalWidth;
          let origHeight = item.originalHeight;
          let origLongEdge = item.originalLongEdge;
          let origBytes = item.originalBytes ?? item.sizeBytes;
          let requestedLongEdge: number | null = options.long_edge;
          let jpegQualityApplied = options.jpeg_quality;
          let smallPhotoAutoMax = Boolean(origBytes && origBytes > 0 && origBytes < 3 * 1024 * 1024);
          let iccProfile = 'sRGB IEC61966-2.1';
          let sourceExif: PhotoExifInfo | undefined;
          let outputExif: PhotoExifInfo | undefined;
          let rotationDeg = 0;
          let facesLocked = 0;
          let textRegionsLocked = 0;

          if (useNativeSwift) {
            const res = await processImageOnDevice(item.uri, {
              preset: options.preset,
              autoStraighten: options.auto_straighten,
              autoLight: options.auto_light,
              shadowLift: options.shadow_lift,
              highlightRecover: options.highlight_recover,
              colorTempK: options.color_temp_k ?? 0,
              dehaze: options.dehaze,
              colorAdjust: options.color_adjust,
              denoise: options.denoise,
              sharpen: options.sharpen,
              texture: options.texture,
              clarity: options.clarity,
              skinBrighten: options.skin_brighten,
              skinSmooth: options.skin_smooth,
              blemishRemoval: options.blemish_removal,
              faceContour: options.face_contour,
              makeup: options.makeup,
              reduceLowLightCast: options.reduce_lowlight_cast,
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
            outWidth = res.width;
            outHeight = res.height;
            outLongEdge = res.outputLongEdge || Math.max(res.width, res.height);
            origWidth = res.originalWidth || origWidth;
            origHeight = res.originalHeight || origHeight;
            origLongEdge = res.originalLongEdge || (origWidth && origHeight ? Math.max(origWidth, origHeight) : undefined);
            origBytes = res.originalBytes || origBytes;
            requestedLongEdge = res.requestedLongEdge > 0 ? res.requestedLongEdge : null;
            jpegQualityApplied = res.jpegQualityApplied || options.jpeg_quality;
            smallPhotoAutoMax = Boolean(res.smallPhotoAutoMax);
            iccProfile = res.iccProfile || 'sRGB IEC61966-2.1';
            sourceExif = res.sourceExif;
            outputExif = res.outputExif;
            rotationDeg = res.rotationAppliedDeg;
            facesLocked = res.facesLocked;
            textRegionsLocked = res.textRegionsLocked;
          } else {
            const effLongEdge = smallPhotoAutoMax ? null : options.long_edge;
            const effQuality = smallPhotoAutoMax ? 100 : options.jpeg_quality;
            requestedLongEdge = effLongEdge;
            jpegQualityApplied = effQuality;
            const actions: ImageManipulator.Action[] = effLongEdge
              ? [{ resize: { width: effLongEdge } }]
              : [];
            const manip = await ImageManipulator.manipulateAsync(item.uri, actions, {
              compress: Math.max(0.7, Math.min(1.0, effQuality / 100)),
              format: ImageManipulator.SaveFormat.JPEG,
            });
            const info = await FileSystem.getInfoAsync(manip.uri);
            outUri = manip.uri;
            outBytes = info.exists && 'size' in info ? info.size : 0;
            outWidth = manip.width;
            outHeight = manip.height;
            outLongEdge = Math.max(manip.width, manip.height);
          }

          if (cancelBatchRef.current) {
            setQueue((prev) =>
              prev.map((q) =>
                q.localId === item.localId
                  ? { ...q, status: 'queued', stepLabel: 'Đã hủy', progress: 0 }
                  : q,
              ),
            );
            break;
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
                    outputWidth: outWidth,
                    outputHeight: outHeight,
                    outputLongEdge: outLongEdge,
                    originalWidth: origWidth,
                    originalHeight: origHeight,
                    originalLongEdge: origLongEdge,
                    originalBytes: origBytes,
                    requestedLongEdge,
                    jpegQualityApplied,
                    smallPhotoAutoMax,
                    iccProfile,
                    sourceExif,
                    outputExif,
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

      if (cancelBatchRef.current) {
        setQueue((prev) =>
          prev.map((q) =>
            q.status === 'processing'
              ? { ...q, status: 'queued', stepLabel: 'Đã hủy', progress: 0 }
              : q,
          ),
        );
        setIsProcessing(false);
        setIsCancelling(false);
        Alert.alert(
          'Đã hủy bỏ xử lý',
          doneCount > 0
            ? `Đã dừng hàng đợi theo yêu cầu. ${doneCount} ảnh xử lý trước đó vẫn được giữ nguyên.`
            : 'Đã dừng chương trình xử lý theo yêu cầu của bạn.',
        );
        return;
      }

      setIsProcessing(false);
      setIsCancelling(false);
      Alert.alert(
        'Hoàn tất xử lý ✅',
        uploadedCount > 0
          ? `Đã chỉnh xong ${doneCount} ảnh và đẩy ${uploadedCount} ảnh lên thư mục "${activeFolder?.name}". Link tổng thư mục đã hiện bên dưới để bạn copy hoặc gửi thẳng sang Zalo.`
          : `Đã chỉnh xong ${doneCount} ảnh trên iPhone. Chạm vào ảnh để xem Before/After hoặc bấm "Chia sẻ trực tiếp sang Google Drive / Zalo".`,
      );
    } catch (err) {
      setIsProcessing(false);
      setIsCancelling(false);
      Alert.alert(
        'Lỗi xử lý hàng loạt',
        err instanceof Error ? err.message : 'Không thể hoàn tất quá trình xử lý.',
      );
    }
  };

  // ---- Rename an already-processed output file cleanly ----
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
        // Keep existing file URI if rename fails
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
      const localUris = doneItems.map((i) => i.afterUrl!);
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

  const pendingCount = queue.filter((q) => q.status === 'queued' || q.status === 'failed').length;
  const doneCount = queue.filter((q) => q.status === 'done' && q.afterUrl).length;
  const doneWithPreview = queue.find((q) => q.status === 'done' && q.afterUrl);

  const ctaLabel = isProcessing
    ? 'Đang xử lý ảnh trên iPhone...'
    : pendingCount > 0
      ? activeFolder
        ? `Xử lý & Đẩy Drive ${activeFolder.is_public ? '(Public)' : ''} (${pendingCount})`
        : `Xử lý ảnh JPG (${pendingCount})`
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
            onOpenSettings={() => setShowSettingsSheet(true)}
            exportSummary={`${options.long_edge ? `${options.long_edge}px` : 'Gốc'} • ${options.jpeg_quality}%`}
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
                        <Text style={[styles.badgeText, { color: palette.text }]}>Drive</Text>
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
              onCopyPublicLink={handleCopyFolderLink}
            />

            {/* RESULT FOLDER LINK CARD (Shown prominently once photos finish processing) */}
            {doneCount > 0 && activeFolder && activeFolderUrl && !isProcessing && (
              <GlassCard style={styles.resultCard}>
                <View style={styles.resultInner}>
                  <View style={styles.resultHeader}>
                    <Text style={[styles.resultTitle, { color: palette.success }]}>
                      ✅ Đã xong {doneCount} ảnh • Thư mục: {activeFolder.name}
                    </Text>
                    {!activeFolder.is_public && (
                      <TouchableOpacity
                        onPress={() => handleToggleFolderPublic(activeFolder, true)}
                        style={[styles.enablePubPill, { backgroundColor: palette.accent }]}
                      >
                        <Text style={{ color: palette.accentText, fontSize: 12, fontWeight: '700' }}>
                          Bật Public
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Tappable Folder Link Box — Tap directly to Copy */}
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={handleCopyFolderLink}
                    style={[
                      styles.folderLinkBox,
                      {
                        backgroundColor: isGlass
                          ? palette.glassPillFill
                          : palette.surfaceSecondary,
                        borderColor: palette.accent,
                      },
                    ]}
                  >
                    <Text style={[styles.folderLinkCaption, { color: palette.muted }]}>
                      Link tổng thư mục Google Drive (chạm để Copy):
                    </Text>
                    <Text style={[styles.folderLinkUrl, { color: palette.accent }]} numberOfLines={2}>
                      {activeFolderUrl}
                    </Text>
                  </TouchableOpacity>

                  {/* Share Folder Link Directly to Zalo (Copy + Open Zalo) */}
                  <TouchableOpacity
                    onPress={handleShareFolderLinkToZalo}
                    style={[styles.zaloBtn, { backgroundColor: '#0068FF' }]}
                  >
                    <Text style={styles.zaloBtnText}>
                      💬 Copy &amp; gửi link thư mục sang Zalo
                    </Text>
                  </TouchableOpacity>
                </View>
              </GlassCard>
            )}

            {/* STEP 3: PRESETS (Báo chí), AUTO-LIGHT, COLOR (5%), DENOISE (100%), MỊN DA (100%), WATERMARK */}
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
              {doneCount > 0 && !isProcessing && (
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
                    📤 Chia sẻ trực tiếp sang Google Drive / Zalo ({doneCount} ảnh)
                  </Text>
                </TouchableOpacity>
              )}

              {isProcessing ? (
                <View style={styles.processingCtaRow}>
                  <View
                    style={[
                      styles.ctaBtn,
                      styles.processingStatusBtn,
                      { backgroundColor: palette.accent, opacity: 0.72 },
                    ]}
                  >
                    <Text style={[styles.ctaText, { color: palette.accentText }]} numberOfLines={1}>
                      {isCancelling ? 'Đang hủy bỏ...' : 'Đang xử lý ảnh...'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    disabled={isCancelling}
                    onPress={handleCancelBatch}
                    style={[
                      styles.cancelBatchBtn,
                      { opacity: isCancelling ? 0.55 : 1 },
                    ]}
                  >
                    <Text style={styles.cancelBatchText}>
                      {isCancelling ? 'Đang dừng' : '✕ Hủy bỏ'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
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
              )}
            </View>
          </GlassCard>
        </View>
      </SafeAreaView>

      {/* SHEETS & MODALS */}
      <SettingsSheet
        visible={showSettingsSheet}
        options={options}
        onChangeOptions={setOptions}
        onClose={() => setShowSettingsSheet(false)}
      />
      <DriveLinkSheet
        visible={showDriveLinkSheet}
        onClose={() => setShowDriveLinkSheet(false)}
        onSubmitLink={handleAddDriveLink}
      />
      <DriveAccountSheet
        visible={showDriveAccountSheet}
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
        publicFolderLink={activeFolderUrl}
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
  resultCard: {
    marginBottom: 12,
  },
  resultInner: {
    padding: 14,
    gap: 10,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  resultTitle: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  enablePubPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  folderLinkBox: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  folderLinkCaption: {
    fontSize: 12,
    fontWeight: '600',
  },
  folderLinkUrl: {
    fontSize: 12,
    fontWeight: '700',
  },
  zaloBtn: {
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zaloBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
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
  processingCtaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  processingStatusBtn: {
    flex: 1,
    paddingHorizontal: 12,
  },
  cancelBatchBtn: {
    backgroundColor: '#DC2626',
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBatchText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
