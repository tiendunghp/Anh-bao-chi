import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';
import { GlassCard } from './GlassCard';

interface TopBarProps {
  longEdge: number | null;
  onOpenTheme: () => void;
  onOpenSettings: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ longEdge, onOpenTheme, onOpenSettings }) => {
  const { isGlass, resolvedMode, palette } = useAppTheme();
  const themePillLabel = isGlass ? 'Glass' : resolvedMode === 'dark' ? 'Tối' : 'Sáng';

  return (
    <GlassCard borderRadius={22} intensity={48} style={styles.container}>
      <View style={styles.row}>
        <View style={styles.brandGroup}>
          <View style={[styles.logoBox, { backgroundColor: palette.accent }]}>
            <Text style={[styles.logoText, { color: palette.accentText }]}>LD</Text>
          </View>
          <View style={styles.titleWrap}>
            <Text
              style={[styles.title, { color: palette.text }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
            >
              Ảnh Báo Chí - Lê Tiến Dũng
            </Text>
          </View>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            onPress={onOpenTheme}
            style={[
              styles.pill,
              {
                backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={[styles.pillText, { color: palette.text }]}>{themePillLabel}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onOpenSettings}
            style={[
              styles.pill,
              {
                backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={[styles.pillText, { color: palette.text }]}>
              {longEdge ? `${longEdge}px` : 'Gốc'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </GlassCard>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
    minWidth: 0,
  },
  logoBox: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pill: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
