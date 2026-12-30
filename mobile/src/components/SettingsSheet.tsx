import Slider from '@react-native-community/slider';
import React, { useEffect, useState } from 'react';
import {
  Alert,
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

const SIZES: { label: string; sub: string; value: number | null }[] = [
  { label: '1200px', sub: 'Web nhanh', value: 1200 },
  { label: '1600px', sub: 'Báo mạng', value: 1600 },
  { label: '2048px', sub: 'Báo chí', value: 2048 },
  { label: '2560px', sub: '2.5K nét', value: 2560 },
  { label: '3000px', sub: 'Tòa soạn', value: 3000 },
  { label: '3840px', sub: '4K UHD', value: 3840 },
  { label: '4096px', sub: '4K Full', value: 4096 },
  { label: 'Gốc', sub: '100% gốc', value: null },
];

const QUALITY_PRESETS: { label: string; sub: string; value: number }[] = [
  { label: '85%', sub: 'Nhẹ', value: 85 },
  { label: '90%', sub: 'Chuẩn', value: 90 },
  { label: '95%', sub: 'Cao', value: 95 },
  { label: '98%', sub: 'Studio', value: 98 },
  { label: '100%', sub: 'Tối đa', value: 100 },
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
  const [customEdgeText, setCustomEdgeText] = useState(
    options.long_edge ? String(options.long_edge) : '',
  );

  useEffect(() => {
    setCustomEdgeText(options.long_edge ? String(options.long_edge) : '');
  }, [options.long_edge, visible]);

  const handleApplyCustomEdge = () => {
    const trimmed = customEdgeText.trim();
    if (!trimmed) {
      onChangeOptions({ ...options, long_edge: null });
      return;
    }
    const parsed = parseInt(trimmed, 10);
    if (Number.isNaN(parsed) || parsed < 600 || parsed > 12000) {
      Alert.alert('Kích thước chưa hợp lệ', 'Vui lòng nhập cạnh dài từ 600px đến 12000px (hoặc để trống để chọn Gốc).');
      return;
    }
    onChangeOptions({ ...options, long_edge: parsed });
  };

  const isCustomSize =
    options.long_edge !== null && !SIZES.some((s) => s.value === options.long_edge);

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
              Kích thước xuất, chất lượng JPG &amp; giao diện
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
          {/* ACTIVE EXPORT SPEC SUMMARY */}
          <View
            style={[
              styles.activeSpecBanner,
              { backgroundColor: palette.surface, borderColor: palette.accent },
            ]}
          >
            <Text style={[styles.activeSpecTitle, { color: palette.accent }]}>
              📐 Cấu hình xuất file hiện tại:
            </Text>
            <Text style={[styles.activeSpecText, { color: palette.text }]}>
              Cạnh dài: {options.long_edge ? `${options.long_edge}px` : 'Gốc (giữ nguyên 100%)'} • Chất lượng JPG: {options.jpeg_quality}% • Hệ màu sRGB • Giữ EXIF gốc
            </Text>
            <Text style={[styles.helperHint, { color: palette.success, fontWeight: '600' }]}>
              🛡️ Tự động bảo vệ: Ảnh đầu vào &lt; 3 MB luôn xuất kích thước Gốc &amp; 100% JPG sRGB.
            </Text>
          </View>

          {/* 1. LONG EDGE OUTPUT SIZE (8 PRESETS + CUSTOM PX) */}
          <View style={styles.block}>
            <View style={styles.labelRow}>
              <Text style={[styles.label, { color: palette.muted }]}>
                KÍCH THƯỚC CẠNH DÀI (JPG sRGB)
              </Text>
              <Text style={[styles.labelVal, { color: palette.accent }]}>
                {options.long_edge ? `${options.long_edge}px${isCustomSize ? ' (Tùy chỉnh)' : ''}` : 'Gốc'}
              </Text>
            </View>
            <View style={styles.sizeGrid}>
              {SIZES.map((s) => {
                const active = options.long_edge === s.value;
                return (
                  <TouchableOpacity
                    key={s.label}
                    onPress={() => onChangeOptions({ ...options, long_edge: s.value })}
                    style={[
                      styles.sizeGridBtn,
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
                    <Text
                      style={[
                        styles.sizeSub,
                        { color: active ? 'rgba(255,255,255,0.85)' : palette.muted },
                      ]}
                    >
                      {s.sub}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Custom Pixel Long Edge Input */}
            <View style={styles.customEdgeRow}>
              <TextInput
                value={customEdgeText}
                onChangeText={setCustomEdgeText}
                keyboardType="number-pad"
                returnKeyType="done"
                onSubmitEditing={handleApplyCustomEdge}
                selectionColor={palette.accent}
                placeholder="Nhập cạnh dài tùy chỉnh (VD: 5000, để trống = Gốc)"
                placeholderTextColor={palette.muted}
                style={[
                  styles.input,
                  {
                    flex: 1,
                    color: palette.text,
                    borderColor: isCustomSize ? palette.accent : palette.border,
                    backgroundColor: palette.surface,
                  },
                ]}
              />
              <TouchableOpacity
                onPress={handleApplyCustomEdge}
                style={[styles.applyBtn, { backgroundColor: palette.accent }]}
              >
                <Text style={[styles.applyBtnText, { color: palette.accentText }]}>Áp dụng</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* 2. JPEG COMPRESSION QUALITY (70%..100%, DEFAULT 95%) */}
          <View style={styles.block}>
            <View style={styles.labelRow}>
              <Text style={[styles.label, { color: palette.muted }]}>
                CHẤT LƯỢNG NÉN JPG &amp; DUNG LƯỢNG FILE
              </Text>
              <Text style={[styles.labelVal, { color: palette.accent }]}>
                {options.jpeg_quality}%
              </Text>
            </View>
            <View style={styles.row}>
              {QUALITY_PRESETS.map((q) => {
                const active = options.jpeg_quality === q.value;
                return (
                  <TouchableOpacity
                    key={q.value}
                    onPress={() => onChangeOptions({ ...options, jpeg_quality: q.value })}
                    style={[
                      styles.qualityBtn,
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
                      {q.label}
                    </Text>
                    <Text
                      style={[
                        styles.sizeSub,
                        { color: active ? 'rgba(255,255,255,0.85)' : palette.muted },
                      ]}
                    >
                      {q.sub}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Slider
              minimumValue={70}
              maximumValue={100}
              step={1}
              value={options.jpeg_quality}
              onValueChange={(v) =>
                onChangeOptions({ ...options, jpeg_quality: Math.round(v) })
              }
              minimumTrackTintColor={palette.accent}
              maximumTrackTintColor={palette.border}
              thumbTintColor={palette.accent}
            />
            <Text style={[styles.helperHint, { color: palette.muted }]}>
              Mức 95%–100% giữ dung lượng đầy đặn (nhiều MB), không bệt chi tiết khi phóng to hoặc in ấn.
            </Text>
          </View>

          {/* 3. THEME COLOR MODE */}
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

          {/* 4. SURFACE STYLE (iOS 27 GLASS / STANDARD) */}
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

          {/* 5. OPTIONAL FILENAME PREFIX */}
          <View style={styles.block}>
            <Text style={[styles.label, { color: palette.muted }]}>
              TIỀN TỐ ĐẶT TÊN FILE (TÙY CHỌN)
            </Text>
            <TextInput
              value={options.file_prefix}
              onChangeText={(file_prefix) => onChangeOptions({ ...options, file_prefix })}
              selectionColor={palette.accent}
              placeholder="VD: 20261229_LeTienDung_"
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

          {/* 6. ON-DEVICE ENGINE INFO (NO FASTAPI) */}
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
              • Giải mã RAW (CR3/ARW/NEF/DNG) &amp; HEIC/JPG nguyên độ phân giải gốc ngay trên thiết bị
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Cân ánh sáng môi trường trước (Shadows ↑ / Highlights ↓), Nhiệt độ màu (K), Khử khói - mù (Dehaze), Khử nhiễu, Tách chủ thể làm nét + Texture/Clarity, Sáng da, Mịn da &amp; Chân dung (Nhặt mụn, Đánh khối mặt, Trang điểm)
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Xuất JPG hệ màu sRGB IEC61966-2.1 ({options.jpeg_quality}%), giữ đầy đủ EXIF gốc (máy ảnh, ống kính, khẩu độ, tốc độ, ISO, DPI) &amp; tên file sạch không đuôi _sRGB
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
  activeSpecBanner: {
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 3,
  },
  activeSpecTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  activeSpecText: {
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 18,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  labelVal: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  sizeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sizeGridBtn: {
    width: '23%',
    flexGrow: 1,
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    gap: 2,
  },
  sizeSub: {
    fontSize: 10.5,
    fontWeight: '500',
  },
  customEdgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  applyBtn: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  qualityBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    gap: 2,
  },
  helperHint: {
    fontSize: 11.5,
    lineHeight: 16,
  },
});
