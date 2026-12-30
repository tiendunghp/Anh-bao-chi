import { BlurView } from 'expo-blur';
import React from 'react';
import { Platform, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';

interface GlassCardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: number;
  strong?: boolean;
  borderRadius?: number;
}

/**
 * Reusable container rendering iOS 27 Liquid Glass (BlurView + specular edge border)
 * when visualStyle === 'glass', or clean crisp solid surface when visualStyle === 'standard'.
 */
export const GlassCard: React.FC<GlassCardProps> = ({
  children,
  style,
  intensity = 42,
  strong = false,
  borderRadius = 22,
}) => {
  const { isGlass, palette } = useAppTheme();

  if (!isGlass) {
    return (
      <View
        style={[
          styles.base,
          {
            borderRadius,
            backgroundColor: palette.surface,
            borderColor: palette.border,
          },
          style,
        ]}
      >
        {children}
      </View>
    );
  }

  return (
    <View
      style={[
        styles.base,
        styles.glassShadow,
        {
          borderRadius,
          borderColor: palette.glassBorder,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      <BlurView
        intensity={intensity}
        tint={palette.blurTint}
        experimentalBlurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined}
        style={StyleSheet.absoluteFill}
      />
      <View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: strong ? palette.glassFillStrong : palette.glassFill },
        ]}
      />
      <View style={styles.glassContent}>{children}</View>
    </View>
  );
};

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
  },
  glassShadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 4,
  },
  glassContent: {
    zIndex: 1,
  },
});
