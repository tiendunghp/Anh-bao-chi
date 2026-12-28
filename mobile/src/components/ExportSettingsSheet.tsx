import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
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
  options: ProcessingOptions;
  apiBaseUrl: string;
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
  options,
  apiBaseUrl,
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
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.sheetBackdrop }]}>
        <GlassCard borderRadius={28} intensity={64} strong style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={[styles.title, { color: palette.text }]}>
              Chuẩn xuất ảnh &amp; Máy chủ API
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

          <View style={styles.block}>
            <Text style={[styles.label, { color: palette.muted }]}>
              ĐỊA CHỈ BACKEND FASTAPI (RAW &amp; GOOGLE DRIVE)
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

          <View
            style={[
              styles.infoBox,
              {
                backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={[styles.infoTitle, { color: palette.text }]}>Chuẩn kỹ thuật cố định:</Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Convert ICC Profile → sRGB IEC61966-2.1 (đồng nhất web báo điện tử)
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • JPG chất lượng 88% (4:4:4 giữ chữ nét), bảo toàn EXIF/IPTC gốc
            </Text>
            <Text style={[styles.infoLine, { color: palette.muted }]}>
              • Hỗ trợ xử lý nhanh ngay trên iPhone (JPG/HEIC) nếu chưa kết nối Server
            </Text>
          </View>
        </GlassCard>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    paddingTop: 10,
    paddingHorizontal: 16,
    paddingBottom: 30,
    gap: 14,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(128,128,128,0.45)',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 16,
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
