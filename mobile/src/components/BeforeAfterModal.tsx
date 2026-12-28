import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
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

  useEffect(() => {
    if (item) {
      const current = (item.outputFilename || item.name).replace(/\.jpe?g$/i, '');
      setEditName(current);
    }
  }, [item]);

  if (!item) return null;

  const beforeSrc = item.uri || item.beforeUrl;
  const afterSrc = item.afterUrl;
  const shareableLink = publicFolderLink || item.driveWebLink;

  const applyCustomNameIfChanged = async (): Promise<string> => {
    const cleanStem = editName.trim().replace(/[\\/:*?"<>|]/g, '_');
    const targetName = cleanStem ? `${cleanStem}.jpg` : item.outputFilename || `${item.name.replace(/\.[^.]+$/, '')}.jpg`;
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
                Ảnh gốc ở trên • Ảnh sau ở dưới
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

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* 1. TOP: ORIGINAL PHOTO (BEFORE) */}
            <View style={styles.photoCardWrap}>
              <View style={styles.photoHeader}>
                <Text style={[styles.photoLabel, { color: palette.text }]}>
                  Ảnh Gốc ({item.format})
                </Text>
                <Text style={[styles.photoHint, { color: palette.muted }]}>Trước chỉnh sửa</Text>
              </View>
              <View style={[styles.photoFrame, { borderColor: palette.border }]}>
                {beforeSrc ? (
                  <Image source={{ uri: beforeSrc }} style={styles.photoImg} resizeMode="contain" />
                ) : (
                  <Text style={{ color: '#999', fontSize: 12 }}>Không có ảnh xem trước gốc</Text>
                )}
              </View>
            </View>

            {/* 2. BOTTOM: PROCESSED PHOTO (AFTER) */}
            <View style={styles.photoCardWrap}>
              <View style={styles.photoHeader}>
                <Text style={[styles.photoLabel, { color: palette.success }]}>
                  Ảnh Sau (JPG sRGB)
                </Text>
                <Text style={[styles.photoHint, { color: palette.muted }]}>
                  {item.outputBytes ? `${(item.outputBytes / (1024 * 1024)).toFixed(2)} MB` : 'Đã cân chỉnh'}
                </Text>
              </View>
              <View style={[styles.photoFrame, { borderColor: palette.accent, borderWidth: 1.5 }]}>
                {afterSrc ? (
                  <Image source={{ uri: afterSrc }} style={styles.photoImg} resizeMode="contain" />
                ) : (
                  <Text style={{ color: '#999', fontSize: 12 }}>Chưa có ảnh sau xử lý</Text>
                )}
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

            {/* 4. METADATA AUDIT */}
            <GlassCard style={styles.card}>
              <View style={styles.cardInner}>
                <View style={styles.auditHeader}>
                  <Text style={[styles.cardTitle, { color: palette.text }]}>
                    Thông số kiểm định báo chí
                  </Text>
                  <Text style={{ color: palette.success, fontSize: 12, fontWeight: '700' }}>
                    Chuẩn sRGB ✅
                  </Text>
                </View>
                <View style={styles.auditGrid}>
                  <View style={styles.auditCell}>
                    <Text style={[styles.auditLabel, { color: palette.muted }]}>Cân thẳng hàng</Text>
                    <Text style={[styles.auditVal, { color: palette.text }]}>
                      {item.rotationAppliedDeg
                        ? `${item.rotationAppliedDeg > 0 ? '+' : ''}${item.rotationAppliedDeg}°`
                        : '0.0°'}
                    </Text>
                  </View>
                  <View style={styles.auditCell}>
                    <Text style={[styles.auditLabel, { color: palette.muted }]}>Khuôn mặt khóa</Text>
                    <Text style={[styles.auditVal, { color: palette.text }]}>
                      {item.facesLocked ?? 0} vùng
                    </Text>
                  </View>
                  <View style={styles.auditCell}>
                    <Text style={[styles.auditLabel, { color: palette.muted }]}>Vùng chữ bảo vệ</Text>
                    <Text style={[styles.auditVal, { color: palette.text }]}>
                      {item.textRegionsLocked ?? 0} vùng
                    </Text>
                  </View>
                  <View style={styles.auditCell}>
                    <Text style={[styles.auditLabel, { color: palette.muted }]}>Dung lượng JPG</Text>
                    <Text style={[styles.auditVal, { color: palette.text }]}>
                      {item.outputBytes ? `${(item.outputBytes / (1024 * 1024)).toFixed(2)} MB` : '—'}
                    </Text>
                  </View>
                </View>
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
    fontSize: 12,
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
  photoLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  photoHint: {
    fontSize: 12,
  },
  photoFrame: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoImg: {
    width: '100%',
    height: '100%',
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
});
