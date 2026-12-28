import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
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
import { GlassCard } from './GlassCard';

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
  const { isGlass, palette } = useAppTheme();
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
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.sheetBackdrop }]}>
        <SafeAreaView style={styles.safeTop}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <GlassCard borderRadius={26} intensity={64} strong style={styles.sheet}>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: palette.text }]}>
              Chuẩn xuất ảnh &amp; Động cơ xử lý
            </Text>
            <TouchableOpacity
              onPress={onClose}
              style={[
                styles.closeBtn,
                {
                  backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text style={[styles.closeText, { color: palette.text }]}>Xong</Text>
            </TouchableOpacity>
          </View>

          {/* Engine Mode Selector */}
          <View style={styles.block}>
            <Text style={[styles.label, { color: palette.muted }]}>CHẾ ĐỘ XỬ LÝ &amp; KẾT NỐI</Text>
            <View style={styles.sizeRow}>
              <TouchableOpacity
                onPress={() => onChangeEngineMode('device')}
                style={[
                  styles.modeBtn,
                  {
                    backgroundColor:
                      engineMode === 'device'
                        ? palette.accent
                        : isGlass
                          ? palette.glassPillFill
                          : palette.surfaceSecondary,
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
                    backgroundColor:
                      engineMode === 'server'
                        ? palette.accent
                        : isGlass
                          ? palette.glassPillFill
                          : palette.surfaceSecondary,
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
                        backgroundColor: active
                          ? palette.accent
                          : isGlass
                            ? palette.glassPillFill
                            : palette.surfaceSecondary,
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
              placeholder="VD: 20261228_LeTienDung_"
              placeholderTextColor={palette.muted}
              style={[
                styles.input,
                {
                  color: palette.text,
                  borderColor: palette.border,
                  backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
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
                  placeholder="http://192.168.1.10:8000"
                  placeholderTextColor={palette.muted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      color: palette.text,
                      borderColor: palette.border,
                      backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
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
              {
                backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={[styles.infoTitle, { color: palette.text }]}>
              {engineMode === 'device'
                ? 'Động cơ iPhone Native (CoreImage + Vision GPU):'
                : 'Động cơ Backend FastAPI (OpenCV + LibRaw):'}
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Giải mã RAW (CR3/ARW/NEF/DNG) &amp; HEIC/JPG, cân thẳng an toàn, cân sáng &amp; màu sắc, khử nhiễu/nét, mịn da khóa mắt/mũi/miệng &amp; chữ
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Xuất JPG hệ màu sRGB IEC61966-2.1 (88%), giữ nguyên EXIF gốc &amp; đẩy thẳng lên Google Drive
            </Text>
          </View>
              </ScrollView>
            </GlassCard>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-start',
  },
  safeTop: {
    paddingHorizontal: 14,
    paddingTop: 10,
    maxHeight: '86%',
  },
  sheet: {
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  closeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  closeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  block: {
    gap: 6,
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
    paddingVertical: 8,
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
    paddingVertical: 10,
    fontSize: 13,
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
    padding: 12,
    gap: 4,
  },
  infoTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  infoLine: {
    fontSize: 12,
    lineHeight: 18,
  },
});
