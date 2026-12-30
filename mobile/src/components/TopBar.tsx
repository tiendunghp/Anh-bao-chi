import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import appConfig from '../../app.json';
import { useAppTheme } from '../theme/ThemeContext';
import { GlassCard } from './GlassCard';

const APP_VERSION = appConfig?.expo?.version || '1.7.0';

interface TopBarProps {
  onOpenSettings: () => void;
  exportSummary?: string;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenSettings, exportSummary }) => {
  const { isGlass, palette } = useAppTheme();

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
            <Text
              style={[styles.subtitle, { color: palette.muted }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
            >
              Tác giả: Lê Tiến Dũng - v{APP_VERSION}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          onPress={onOpenSettings}
          style={[
            styles.settingsBtn,
            {
              backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
              borderColor: palette.border,
            },
          ]}
        >
          <Text style={[styles.settingsText, { color: palette.text }]}>Cài đặt</Text>
          {exportSummary ? (
            <Text style={[styles.settingsSub, { color: palette.accent }]} numberOfLines={1}>
              {exportSummary}
            </Text>
          ) : null}
        </TouchableOpacity>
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
    gap: 10,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  logoBox: {
    width: 36,
    height: 36,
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
    gap: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  settingsBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  settingsText: {
    fontSize: 12,
    fontWeight: '700',
  },
  settingsSub: {
    fontSize: 10,
    fontWeight: '700',
    marginTop: 1,
  },
});
