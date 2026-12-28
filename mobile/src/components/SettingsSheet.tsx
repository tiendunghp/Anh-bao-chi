import React from 'react';
import {
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';
import { ProcessingOptions, ThemeMode, VisualStyle } from '../types';

interface SettingsSheetProps {
  visible: boolean;
  options: ProcessingOptions;
  onChangeOptions: (next: ProcessingOptions) => void;
  onClose: () => void;
}

const SIZES: { label: string; value: number | null }[] = [
  { label: '1600px', value: 1600 },
  { label: '2048px', value: 2048 },
  { label: '3000px', value: 3000 },
  { label: 'Gốc', value: null },
];

const COLOR_MODES: { key: ThemeMode; title: string; sub: string }[] = [
  { key: 'light', title: '☀️ Sáng', sub: 'Ngoài trời' },
  { key: 'dark', title: '🌙 Tối', sub: 'Hội trường' },
  { key: 'system', title: '📱 Theo máy', sub: 'Tự động' },
];

const SURFACE_STYLES: { key: VisualStyle; title: string; sub: string }[] = [
  { key: 'glass', title: '✨ iOS 27 Glass', sub: 'Kính mờ trong suốt đa lớp kiểu iPhone' },
  { key: 'standard', title: '◻️ Chuẩn phẳng', sub: 'Tương phản cao, gọn nhẹ tối đa' },
];

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  visible,
  options,
  onChangeOptions,
  onClose,
}) => {
  const { themeMode, visualStyle, palette, setThemeMode, setVisualStyle } = useAppTheme();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
        <View
          style={[
            styles.header,
            { borderBottomColor: palette.border, backgroundColor: palette.bar },
          ]}
        >
          <View>
            <Text style={[styles.title, { color: palette.text }]}>Cài đặt</Text>
            <Text style={[styles.sub, { color: palette.muted }]}>
              Giao diện iOS 27 Glass &amp; chuẩn xuất ảnh JPG
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={[
              styles.closeBtn,
              { backgroundColor: palette.surfaceSecondary, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.closeText, { color: palette.text }]}>Xong</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="on-drag"
        >
          {/* 1. THEME COLOR MODE */}
          <View style={styles.block}>
            <Text style={[styles.label, { color: palette.muted }]}>CHẾ ĐỘ MÀU SẮC</Text>
            <View style={styles.row}>
              {COLOR_MODES.map((m) => {
                const active = themeMode === m.key;
                return (
                  <TouchableOpacity
                    key={m.key}
                    onPress={() => setThemeMode(m.key)}
                    style={[
                      styles.modeCard,
                      {
                        backgroundColor: active ? palette.accent : palette.surface,
                        borderColor: active ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text style={[styles.modeTitle, { color: active ? '#ffffff' : palette.text }]}>
                      {m.title}
                    </Text>
                    <Text
                      style={[
                        styles.modeSub,
                        { color: active ? 'rgba(255,255,255,0.84)' : palette.muted },
                      ]}
                    >
                      {m.sub}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* 2. SURFACE STYLE (iOS 27 GLASS / STANDARD) */}
          <View style={styles.block}>
            <Text style={[styles.label, { color: palette.muted }]}>CHẤT LIỆU GIAO DIỆN</Text>
            <View style={styles.row}>
              {SURFACE_STYLES.map((s) => {
                const active = visualStyle === s.key;
                return (
                  <TouchableOpacity
                    key={s.key}
                    onPress={() => setVisualStyle(s.key)}
                    style={[
                      styles.styleCard,
                      {
                        backgroundColor: active ? palette.accent : palette.surface,
                        borderColor: active ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text style={[styles.modeTitle, { color: active ? '#ffffff' : palette.text }]}>
                      {s.title}
                    </Text>
                    <Text
                      style={[
                        styles.modeSub,
                        { color: active ? 'rgba(255,255,255,0.85)' : palette.muted },
                      ]}
                    >
                      {s.sub}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* 3. LONG EDGE OUTPUT SIZE */}
          <View style={styles.block}>
            <Text style={[styles.label, { color: palette.muted }]}>
              KÍCH THƯỚC CẠNH DÀI (JPG sRGB)
            </Text>
            <View style={styles.row}>
              {SIZES.map((s) => {
                const active = options.long_edge === s.value;
                return (
                  <TouchableOpacity
                    key={s.label}
                    onPress={() => onChangeOptions({ ...options, long_edge: s.value })}
                    style={[
                      styles.sizeBtn,
                      {
                        backgroundColor: active ? palette.accent : palette.surface,
                        borderColor: active ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.sizeText,
                        { color: active ? palette.accentText : palette.text },
                      ]}
                    >
                      {s.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* 4. OPTIONAL FILENAME PREFIX */}
          <View style={styles.block}>
            <Text style={[styles.label, { color: palette.muted }]}>
              TIỀN TỐ ĐẶT TÊN FILE (TÙY CHỌN)
            </Text>
            <TextInput
              value={options.file_prefix}
              onChangeText={(file_prefix) => onChangeOptions({ ...options, file_prefix })}
              selectionColor={palette.accent}
              placeholder="VD: 20261228_LeTienDung_"
              placeholderTextColor={palette.muted}
              style={[
                styles.input,
                {
                  color: palette.text,
                  borderColor: palette.border,
                  backgroundColor: palette.surface,
                },
              ]}
            />
          </View>

          {/* 5. ON-DEVICE ENGINE INFO (NO FASTAPI) */}
          <View
            style={[
              styles.infoBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.infoTitle, { color: palette.text }]}>
              Xử lý trực tiếp trên iPhone (CoreImage + Vision GPU):
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Giải mã RAW (CR3/ARW/NEF/DNG) &amp; HEIC/JPG ngay trên thiết bị, không cần máy chủ ngoài
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Cân thẳng an toàn, ánh sáng tự động (Shadows ↑ / Highlights ↓), Mịn da trắng hồng kiểu Canon (tự khử da vàng &amp; đỏ), khóa chặt mắt/mũi/miệng và chữ phông nền
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Xuất JPG hệ màu sRGB IEC61966-2.1 (88%), giữ nguyên EXIF gốc &amp; tên file sạch không đuôi _sRGB
            </Text>
          </View>
        </ScrollView>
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
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  sub: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  closeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  body: {
    padding: 16,
    gap: 18,
    paddingBottom: 32,
  },
  block: {
    gap: 8,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  modeCard: {
    flex: 1,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    gap: 2,
  },
  styleCard: {
    flex: 1,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
  },
  modeTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  modeSub: {
    fontSize: 12,
    lineHeight: 16,
  },
  sizeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  sizeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  infoBox: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  infoTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  infoLine: {
    fontSize: 12,
    lineHeight: 18,
  },
});
