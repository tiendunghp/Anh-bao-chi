import React, { useState } from 'react';
import {
  ActivityIndicator,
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
import { ProcessingOptions } from '../types';

interface ExportSettingsSheetProps {
  visible: boolean;
  engineMode: 'device' | 'server';
  options: ProcessingOptions;
  apiBaseUrl: string;
  onChangeEngineMode: (mode: 'device' | 'server') => void;
  onChangeOptions: (next: ProcessingOptions) => void;
  onChangeApiBaseUrl: (url: string) => void;
  onCheckServer: () => Promise<{ ok: boolean; message: string }>;
  onClose: () => void;
}

const SIZES: { label: string; value: number | null }[] = [
  { label: '1600px', value: 1600 },
  { label: '2048px', value: 2048 },
  { label: '3000px', value: 3000 },
  { label: 'Gốc', value: null },
];

export const ExportSettingsSheet: React.FC<ExportSettingsSheetProps> = ({
  visible,
  engineMode,
  options,
  apiBaseUrl,
  onChangeEngineMode,
  onChangeOptions,
  onChangeApiBaseUrl,
  onCheckServer,
  onClose,
}) => {
  const { palette } = useAppTheme();
  const [checking, setChecking] = useState(false);
  const [serverNote, setServerNote] = useState<{ ok: boolean; message: string } | null>(null);

  const handleTest = async () => {
    setChecking(true);
    try {
      const res = await onCheckServer();
      setServerNote(res);
    } finally {
      setChecking(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
        <View style={[styles.header, { borderBottomColor: palette.border, backgroundColor: palette.bar }]}>
          <Text style={[styles.title, { color: palette.text }]}>
            Chuẩn xuất ảnh &amp; Động cơ xử lý
          </Text>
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
          {/* Engine Mode Selector */}
          <View style={styles.block}>
            <Text style={[styles.label, { color: palette.muted }]}>CHẾ ĐỘ XỬ LÝ &amp; KẾT NỐI</Text>
            <View style={styles.sizeRow}>
              <TouchableOpacity
                onPress={() => onChangeEngineMode('device')}
                style={[
                  styles.modeBtn,
                  {
                    backgroundColor: engineMode === 'device' ? palette.accent : palette.surface,
                    borderColor: engineMode === 'device' ? palette.accent : palette.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.sizeText,
                    { color: engineMode === 'device' ? palette.accentText : palette.text },
                  ]}
                >
                  📱 Trực tiếp trên iPhone
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => onChangeEngineMode('server')}
                style={[
                  styles.modeBtn,
                  {
                    backgroundColor: engineMode === 'server' ? palette.accent : palette.surface,
                    borderColor: engineMode === 'server' ? palette.accent : palette.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.sizeText,
                    { color: engineMode === 'server' ? palette.accentText : palette.text },
                  ]}
                >
                  ☁️ Máy chủ FastAPI
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.block}>
            <Text style={[styles.label, { color: palette.muted }]}>
              KÍCH THƯỚC CẠNH DÀI (JPG sRGB)
            </Text>
            <View style={styles.sizeRow}>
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

          {engineMode === 'server' && (
            <View style={styles.block}>
              <Text style={[styles.label, { color: palette.muted }]}>
                ĐỊA CHỈ BACKEND FASTAPI
              </Text>
              <View style={styles.apiRow}>
                <TextInput
                  value={apiBaseUrl}
                  onChangeText={(v) => {
                    setServerNote(null);
                    onChangeApiBaseUrl(v);
                  }}
                  autoCapitalize="none"
                  autoCorrect={false}
                  selectionColor={palette.accent}
                  placeholder="http://192.168.1.10:8000"
                  placeholderTextColor={palette.muted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      color: palette.text,
                      borderColor: palette.border,
                      backgroundColor: palette.surface,
                    },
                  ]}
                />
                <TouchableOpacity
                  disabled={checking}
                  onPress={handleTest}
                  style={[styles.testBtn, { backgroundColor: palette.accent }]}
                >
                  {checking ? (
                    <ActivityIndicator size="small" color={palette.accentText} />
                  ) : (
                    <Text style={[styles.testBtnText, { color: palette.accentText }]}>Kiểm tra</Text>
                  )}
                </TouchableOpacity>
              </View>
              {serverNote && (
                <Text
                  style={[
                    styles.statusNote,
                    { color: serverNote.ok ? palette.success : palette.danger },
                  ]}
                >
                  {serverNote.message}
                </Text>
              )}
            </View>
          )}

          <View
            style={[
              styles.infoBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.infoTitle, { color: palette.text }]}>
              {engineMode === 'device'
                ? 'Động cơ iPhone Native (CoreImage + Vision GPU):'
                : 'Động cơ Backend FastAPI (OpenCV + LibRaw):'}
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Giải mã RAW (CR3/ARW/NEF/DNG) &amp; HEIC/JPG, cân thẳng an toàn, ánh sáng tự động (Shadows ↑ / Highlights ↓), Mịn da kiểu Canon, khóa mặt &amp; chữ
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Xuất JPG hệ màu sRGB IEC61966-2.1 (88%), giữ nguyên EXIF gốc &amp; giữ tên file sạch không đuôi _sRGB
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
    gap: 16,
  },
  block: {
    gap: 8,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  sizeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  sizeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  sizeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  apiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  testBtn: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    minWidth: 78,
    alignItems: 'center',
  },
  testBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statusNote: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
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
