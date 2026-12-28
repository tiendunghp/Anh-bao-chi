import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';
import { ThemeMode, VisualStyle } from '../types';
import { GlassCard } from './GlassCard';

interface ThemeSheetProps {
  visible: boolean;
  onClose: () => void;
}

export const ThemeSheet: React.FC<ThemeSheetProps> = ({ visible, onClose }) => {
  const { themeMode, visualStyle, isGlass, palette, setThemeMode, setVisualStyle } = useAppTheme();

  const colorModes: { key: ThemeMode; title: string; sub: string }[] = [
    { key: 'light', title: '☀️ Sáng', sub: 'Ngoài trời' },
    { key: 'dark', title: '🌙 Tối', sub: 'Hội trường' },
    { key: 'system', title: '📱 Theo máy', sub: 'Tự động' },
  ];

  const surfaceStyles: { key: VisualStyle; title: string; sub: string }[] = [
    { key: 'glass', title: '✨ iOS 27 Glass', sub: 'Kính mờ trong suốt đa lớp kiểu iPhone' },
    { key: 'standard', title: '◻️ Chuẩn phẳng', sub: 'Tương phản cao, gọn nhẹ tối đa' },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.sheetBackdrop }]}>
        <GlassCard borderRadius={28} intensity={64} strong style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View>
              <Text style={[styles.title, { color: palette.text }]}>Giao diện &amp; Chủ đề</Text>
              <Text style={[styles.sub, { color: palette.muted }]}>
                Sáng, Tối, Theo màn hình &amp; phong cách iOS 27 Glass
              </Text>
            </View>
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

          <Text style={[styles.label, { color: palette.muted }]}>CHẾ ĐỘ MÀU SẮC</Text>
          <View style={styles.row}>
            {colorModes.map((m) => {
              const active = themeMode === m.key;
              return (
                <TouchableOpacity
                  key={m.key}
                  onPress={() => setThemeMode(m.key)}
                  style={[
                    styles.modeCard,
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

          <Text style={[styles.label, { color: palette.muted, marginTop: 14 }]}>
            CHẤT LIỆU GIAO DIỆN
          </Text>
          <View style={styles.row}>
            {surfaceStyles.map((s) => {
              const active = visualStyle === s.key;
              return (
                <TouchableOpacity
                  key={s.key}
                  onPress={() => setVisualStyle(s.key)}
                  style={[
                    styles.styleCard,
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
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(128,128,128,0.45)',
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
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
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  closeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  modeCard: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    gap: 3,
  },
  styleCard: {
    flex: 1,
    padding: 12,
    borderRadius: 16,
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
});
