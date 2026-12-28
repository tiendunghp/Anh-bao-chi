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
            <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>
              Ảnh Báo Chí
            </Text>
            <Text style={[styles.subtitle, { color: palette.muted }]} numberOfLines={1}>
              Lê Tiến Dũng • sRGB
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
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  logoBox: {
    width: 38,
    height: 38,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
