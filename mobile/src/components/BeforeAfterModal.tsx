import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Image,
  LayoutChangeEvent,
  Modal,
  PanResponder,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';
import { LocalQueueItem } from '../types';
import { GlassCard } from './GlassCard';

interface BeforeAfterModalProps {
  visible: boolean;
  item: LocalQueueItem | null;
  onClose: () => void;
}

export const BeforeAfterModal: React.FC<BeforeAfterModalProps> = ({ visible, item, onClose }) => {
  const { palette } = useAppTheme();
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [boxWidth, setBoxWidth] = useState(320);
  const [saving, setSaving] = useState(false);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const x = evt.nativeEvent.locationX;
          setSplitRatio(Math.max(0.05, Math.min(0.95, x / Math.max(boxWidth, 1))));
        },
        onPanResponderMove: (evt) => {
          const x = evt.nativeEvent.locationX;
          setSplitRatio(Math.max(0.05, Math.min(0.95, x / Math.max(boxWidth, 1))));
        },
      }),
    [boxWidth],
  );

  if (!item) return null;

  const beforeSrc = item.uri || item.beforeUrl;
  const afterSrc = item.afterUrl;

  const handleLayout = (e: LayoutChangeEvent) => {
    setBoxWidth(e.nativeEvent.layout.width);
  };

  const handleSaveToAlbum = async () => {
    if (!afterSrc) return;
    try {
      setSaving(true);
      const perm = await MediaLibrary.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Thiếu quyền Album', 'Vui lòng cấp quyền lưu ảnh vào Album điện thoại.');
        return;
      }
      let localUri = afterSrc;
      if (afterSrc.startsWith('http://') || afterSrc.startsWith('https://')) {
        const target = `${FileSystem.cacheDirectory}${item.outputFilename || 'anh_bao_chi_srgb.jpg'}`;
        const dl = await FileSystem.downloadAsync(afterSrc, target);
        localUri = dl.uri;
      }
      await MediaLibrary.saveToLibraryAsync(localUri);
      Alert.alert('Đã lưu thành công', 'Ảnh JPG sRGB đã được lưu vào Album điện thoại.');
    } catch (err) {
      Alert.alert('Lỗi lưu ảnh', err instanceof Error ? err.message : 'Không thể lưu ảnh.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyDriveLink = async () => {
    if (!item.driveWebLink) {
      Alert.alert('Chưa có link Drive', 'Ảnh này chưa được đẩy lên thư mục Google Drive.');
      return;
    }
    await Clipboard.setStringAsync(item.driveWebLink);
    Alert.alert('Đã sao chép', 'Đã sao chép link Google Drive của ảnh JPG sRGB.');
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
        <View style={[styles.header, { borderBottomColor: palette.border }]}>
          <TouchableOpacity
            onPress={onClose}
            style={[styles.backBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Text style={[styles.backText, { color: palette.text }]}>← Quay lại</Text>
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>
              {item.outputFilename || item.name}
            </Text>
            <Text style={[styles.sub, { color: palette.muted }]}>
              Vuốt ngang để kiểm tra mặt &amp; chữ
            </Text>
          </View>
          <View style={{ width: 64 }} />
        </View>

        <View style={styles.body}>
          {/* Interactive Split Comparison Box */}
          <View
            onLayout={handleLayout}
            {...panResponder.panHandlers}
            style={[styles.compareBox, { borderColor: palette.border }]}
          >
            {afterSrc && (
              <Image source={{ uri: afterSrc }} style={StyleSheet.absoluteFill} resizeMode="contain" />
            )}

            {beforeSrc && (
              <View style={[styles.beforeOverlay, { width: `${splitRatio * 100}%` }]}>
                <Image
                  source={{ uri: beforeSrc }}
                  style={{ width: boxWidth, height: '100%' }}
                  resizeMode="contain"
                />
              </View>
            )}

            <View style={[styles.tag, { left: 10 }]}>
              <Text style={styles.tagText}>Gốc ({item.format})</Text>
            </View>
            <View style={[styles.tag, { right: 10 }]}>
              <Text style={styles.tagText}>Sau (JPG sRGB)</Text>
            </View>

            <View style={[styles.dividerLine, { left: `${splitRatio * 100}%` }]}>
              <View style={styles.dividerKnob}>
                <Text style={styles.knobText}>⇄</Text>
              </View>
            </View>
          </View>

          {/* Metadata Audit */}
          <GlassCard style={styles.auditCard}>
            <View style={styles.auditInner}>
              <View style={styles.auditHeader}>
                <Text style={[styles.auditTitle, { color: palette.text }]}>
                  Kiểm định ảnh báo chí
                </Text>
                <Text style={{ color: palette.success, fontSize: 12, fontWeight: '700' }}>
                  Chuẩn sRGB ✅
                </Text>
              </View>
              <View style={styles.auditGrid}>
                <View style={styles.auditCell}>
                  <Text style={[styles.auditLabel, { color: palette.muted }]}>Cân thẳng hàng</Text>
                  <Text style={[styles.auditVal, { color: palette.text }]}>
                    {item.rotationAppliedDeg ? `${item.rotationAppliedDeg > 0 ? '+' : ''}${item.rotationAppliedDeg}°` : '0.0°'}
                  </Text>
                </View>
                <View style={styles.auditCell}>
                  <Text style={[styles.auditLabel, { color: palette.muted }]}>Dung lượng JPG</Text>
                  <Text style={[styles.auditVal, { color: palette.text }]}>
                    {item.outputBytes ? `${(item.outputBytes / (1024 * 1024)).toFixed(2)} MB` : '—'}
                  </Text>
                </View>
                <View style={styles.auditCell}>
                  <Text style={[styles.auditLabel, { color: palette.muted }]}>Khuôn mặt đã khóa</Text>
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
              </View>
            </View>
          </GlassCard>

          {/* Actions */}
          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={handleCopyDriveLink}
              style={[
                styles.secondaryBtn,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.btnText, { color: palette.text }]}>Copy link Drive</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={saving}
              onPress={handleSaveToAlbum}
              style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
            >
              <Text style={[styles.btnText, { color: palette.accentText }]}>
                {saving ? 'Đang lưu...' : 'Lưu về Album'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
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
  title: {
    fontSize: 13,
    fontWeight: '700',
  },
  sub: {
    fontSize: 12,
  },
  body: {
    flex: 1,
    padding: 14,
    justifyContent: 'space-between',
    gap: 14,
  },
  compareBox: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: '#000000',
    position: 'relative',
  },
  beforeOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  tag: {
    position: 'absolute',
    top: 10,
    backgroundColor: 'rgba(0,0,0,0.68)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  tagText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  dividerLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  dividerKnob: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 5,
  },
  knobText: {
    color: '#000000',
    fontSize: 14,
    fontWeight: '800',
  },
  auditCard: {},
  auditInner: {
    padding: 14,
    gap: 10,
  },
  auditHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  auditTitle: {
    fontSize: 13,
    fontWeight: '700',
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
  primaryBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 16,
    alignItems: 'center',
  },
  btnText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
