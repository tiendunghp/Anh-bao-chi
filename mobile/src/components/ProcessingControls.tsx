import Slider from '@react-native-community/slider';
import React from 'react';
import { Image, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';
import { PresetName, ProcessingOptions, WatermarkPosition, WatermarkType } from '../types';
import { GlassCard } from './GlassCard';

interface ProcessingControlsProps {
  options: ProcessingOptions;
  onChange: (next: ProcessingOptions) => void;
  onPickWatermarkImage: () => void;
}

const PRESET_DEFINITIONS: Record<
  PresetName,
  { label: string; color_adjust: number; denoise_sharpen: number; skin_smooth: number }
> = {
  standard: { label: 'Báo chí', color_adjust: 5, denoise_sharpen: 100, skin_smooth: 100 },
  lowlight: { label: 'Sự kiện tối', color_adjust: 8, denoise_sharpen: 100, skin_smooth: 90 },
  portrait: { label: 'Chân dung', color_adjust: 5, denoise_sharpen: 90, skin_smooth: 100 },
};

const POSITIONS: { key: WatermarkPosition; label: string }[] = [
  { key: 'br', label: 'Phải dưới' },
  { key: 'bl', label: 'Trái dưới' },
  { key: 'tr', label: 'Phải trên' },
  { key: 'tl', label: 'Trái trên' },
];

export const ProcessingControls: React.FC<ProcessingControlsProps> = ({
  options,
  onChange,
  onPickWatermarkImage,
}) => {
  const { isGlass, palette } = useAppTheme();

  const applyPreset = (preset: PresetName) => {
    const def = PRESET_DEFINITIONS[preset];
    onChange({
      ...options,
      preset,
      auto_straighten: true,
      auto_light: true,
      color_adjust: def.color_adjust,
      denoise_sharpen: def.denoise_sharpen,
      skin_smooth: def.skin_smooth,
    });
  };

  const updateWatermark = (patch: Partial<ProcessingOptions['watermark']>) => {
    onChange({
      ...options,
      watermark: { ...options.watermark, ...patch },
    });
  };

  return (
    <GlassCard style={styles.card}>
      <View style={styles.inner}>
        {/* Header */}
        <View style={styles.headerRow}>
          <Text style={[styles.sectionTitle, { color: palette.muted }]}>TINH CHỈNH BÁO CHÍ</Text>
          <Text style={[styles.lockTag, { color: palette.success }]}>Khóa mặt &amp; chữ 100%</Text>
        </View>

        {/* 3 Preset Pills */}
        <View style={styles.presetRow}>
          {(['standard', 'lowlight', 'portrait'] as PresetName[]).map((key) => {
            const active = options.preset === key;
            return (
              <TouchableOpacity
                key={key}
                onPress={() => applyPreset(key)}
                style={[
                  styles.presetBtn,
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
                    styles.presetText,
                    { color: active ? palette.accentText : palette.text },
                  ]}
                  numberOfLines={1}
                >
                  {PRESET_DEFINITIONS[key].label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={[styles.divider, { backgroundColor: palette.border }]} />

        {/* Auto-Straighten Toggle */}
        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={[styles.controlLabel, { color: palette.text }]}>
              Tự cân thẳng &amp; phối cảnh
            </Text>
            <Text style={[styles.controlHint, { color: palette.muted }]}>
              An toàn ±5°, không cắt vào khuôn mặt &amp; chữ
            </Text>
          </View>
          <Switch
            value={options.auto_straighten}
            onValueChange={(v) => onChange({ ...options, auto_straighten: v })}
            trackColor={{ false: palette.border, true: palette.accent }}
          />
        </View>

        {/* NEW: Auto Light Balancing (Shadows ↑, Highlights ↓) */}
        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={[styles.controlLabel, { color: palette.text }]}>
              Điều chỉnh ánh sáng tự động
            </Text>
            <Text style={[styles.controlHint, { color: palette.muted }]}>
              Tăng sáng vùng tối (Shadows ↑), giảm cháy sáng (Highlights ↓)
            </Text>
          </View>
          <Switch
            value={options.auto_light}
            onValueChange={(v) => onChange({ ...options, auto_light: v })}
            trackColor={{ false: palette.border, true: palette.accent }}
          />
        </View>

        {/* Color Adjustment Slider (0-100%, default 10%) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <Text style={[styles.controlLabel, { color: palette.text }]}>Điều chỉnh màu sắc</Text>
            <Text style={[styles.sliderVal, { color: palette.text }]}>{options.color_adjust}%</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={options.color_adjust}
            onValueChange={(v) => onChange({ ...options, color_adjust: Math.round(v) })}
            minimumTrackTintColor={palette.accent}
            maximumTrackTintColor={palette.border}
            thumbTintColor={palette.accent}
          />
        </View>

        {/* Denoise & Sharpen Slider (0-100%, default 80%) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <Text style={[styles.controlLabel, { color: palette.text }]}>Khử nhiễu &amp; làm nét</Text>
            <Text style={[styles.sliderVal, { color: palette.text }]}>{options.denoise_sharpen}%</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={options.denoise_sharpen}
            onValueChange={(v) => onChange({ ...options, denoise_sharpen: Math.round(v) })}
            minimumTrackTintColor={palette.accent}
            maximumTrackTintColor={palette.border}
            thumbTintColor={palette.accent}
          />
        </View>

        {/* Canon-style Rosy Fair Smooth Skin Slider ("Mịn da", default 80%) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>Mịn da</Text>
              <Text style={[styles.controlHint, { color: palette.muted }]}>
                Da trắng hồng Studio • Khử triệt để da vàng, đỏ • Khóa mắt/môi/chữ
              </Text>
            </View>
            <Text style={[styles.sliderVal, { color: palette.text }]}>{options.skin_smooth}%</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={options.skin_smooth}
            onValueChange={(v) => onChange({ ...options, skin_smooth: Math.round(v) })}
            minimumTrackTintColor={palette.accent}
            maximumTrackTintColor={palette.border}
            thumbTintColor={palette.accent}
          />
        </View>

        <View style={[styles.divider, { backgroundColor: palette.border }]} />

        {/* Optional Custom Output Filename (No _sRGB suffix) */}
        <View style={styles.renameBlock}>
          <View style={styles.sliderHeader}>
            <Text style={[styles.controlLabel, { color: palette.text }]}>
              Đổi tên file khi xuất / đẩy Drive
            </Text>
            <Text style={[styles.controlHint, { color: palette.muted }]}>
              {options.rename_base.trim() ? `${options.rename_base.trim()}_001.jpg` : 'Giữ tên gốc.jpg'}
            </Text>
          </View>
          <TextInput
            value={options.rename_base}
            onChangeText={(rename_base) => onChange({ ...options, rename_base })}
            placeholder="Để trống để giữ nguyên tên gốc (không thêm _sRGB)"
            placeholderTextColor={palette.muted}
            style={[
              styles.wmInput,
              {
                color: palette.text,
                borderColor: palette.border,
                backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
              },
            ]}
          />
        </View>

        <View style={[styles.divider, { backgroundColor: palette.border }]} />

        {/* Watermark Switch (OFF by default; supports Text OR Image Logo) */}
        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={[styles.controlLabel, { color: palette.text }]}>Đóng dấu Watermark</Text>
            <Text style={[styles.controlHint, { color: palette.muted }]} numberOfLines={1}>
              {!options.watermark.enabled
                ? 'Đang tắt (Hỗ trợ viết chữ hoặc thêm ảnh)'
                : options.watermark.type === 'text'
                  ? options.watermark.text.trim()
                    ? `Chữ: "${options.watermark.text.trim()}" (${options.watermark.opacity}%)`
                    : 'Đang bật kiểu Viết chữ'
                  : options.watermark.image_filename
                    ? `Logo: ${options.watermark.image_filename} (${options.watermark.opacity}%)`
                    : 'Đang bật kiểu Ảnh logo'}
            </Text>
          </View>
          <Switch
            value={options.watermark.enabled}
            onValueChange={(v) => updateWatermark({ enabled: v })}
            trackColor={{ false: palette.border, true: palette.accent }}
          />
        </View>

        {options.watermark.enabled && (
          <View
            style={[
              styles.wmPanel,
              {
                backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={styles.wmModeRow}>
              {(
                [
                  { key: 'text', label: 'Viết chữ' },
                  { key: 'image', label: 'Thêm ảnh (Logo)' },
                ] as { key: WatermarkType; label: string }[]
              ).map((m) => {
                const active = options.watermark.type === m.key;
                return (
                  <TouchableOpacity
                    key={m.key}
                    onPress={() => updateWatermark({ type: m.key })}
                    style={[
                      styles.wmModeBtn,
                      {
                        backgroundColor: active ? palette.accent : palette.surface,
                        borderColor: active ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.wmModeText,
                        { color: active ? palette.accentText : palette.text },
                      ]}
                    >
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {options.watermark.type === 'text' ? (
              <TextInput
                value={options.watermark.text}
                onChangeText={(text) => updateWatermark({ text })}
                placeholder="Nhập chữ đóng dấu (VD: Photo@letiendung)"
                placeholderTextColor={palette.muted}
                style={[
                  styles.wmInput,
                  { color: palette.text, borderColor: palette.border, backgroundColor: palette.surface },
                ]}
              />
            ) : (
              <View style={styles.wmImageRow}>
                <View style={[styles.wmThumb, { borderColor: palette.border }]}>
                  {options.watermark.image_local_uri ? (
                    <Image
                      source={{ uri: options.watermark.image_local_uri }}
                      style={styles.wmThumbImg}
                      resizeMode="contain"
                    />
                  ) : (
                    <Text style={{ fontSize: 12, color: palette.muted }}>PNG</Text>
                  )}
                </View>
                <View style={styles.wmImageMeta}>
                  <Text style={[styles.controlLabel, { color: palette.text }]} numberOfLines={1}>
                    {options.watermark.image_filename || 'Chưa chọn ảnh logo'}
                  </Text>
                  <Text style={[styles.controlHint, { color: palette.muted }]}>
                    Ưu tiên PNG nền trong suốt
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={onPickWatermarkImage}
                  style={[styles.wmPickBtn, { backgroundColor: palette.accent }]}
                >
                  <Text style={[styles.wmPickBtnText, { color: palette.accentText }]}>Chọn ảnh</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.posRow}>
              {POSITIONS.map((p) => {
                const active = options.watermark.position === p.key;
                return (
                  <TouchableOpacity
                    key={p.key}
                    onPress={() => updateWatermark({ position: p.key })}
                    style={[
                      styles.posBtn,
                      {
                        backgroundColor: active ? palette.accent : palette.surface,
                        borderColor: active ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.posText,
                        { color: active ? palette.accentText : palette.text },
                      ]}
                      numberOfLines={1}
                    >
                      {p.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.sliderBlock}>
              <View style={styles.sliderHeader}>
                <Text style={[styles.controlHint, { color: palette.muted }]}>Độ đậm Watermark</Text>
                <Text style={[styles.sliderVal, { color: palette.text }]}>
                  {options.watermark.opacity}%
                </Text>
              </View>
              <Slider
                minimumValue={20}
                maximumValue={100}
                step={5}
                value={options.watermark.opacity}
                onValueChange={(v) => updateWatermark({ opacity: Math.round(v) })}
                minimumTrackTintColor={palette.accent}
                maximumTrackTintColor={palette.border}
                thumbTintColor={palette.accent}
              />
            </View>
          </View>
        )}
      </View>
    </GlassCard>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: 12,
  },
  inner: {
    padding: 14,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  lockTag: {
    fontSize: 12,
    fontWeight: '700',
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
  presetText: {
    fontSize: 12,
    fontWeight: '600',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 2,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  switchLabelWrap: {
    flex: 1,
    minWidth: 0,
  },
  controlLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  controlHint: {
    fontSize: 12,
    marginTop: 1,
  },
  sliderBlock: {
    gap: 2,
  },
  renameBlock: {
    gap: 6,
  },
  sliderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sliderVal: {
    fontSize: 13,
    fontWeight: '700',
  },
  wmPanel: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    gap: 10,
  },
  wmModeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  wmModeBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  wmModeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  wmInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  wmImageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  wmThumb: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  wmThumbImg: {
    width: '100%',
    height: '100%',
  },
  wmImageMeta: {
    flex: 1,
    minWidth: 0,
  },
  wmPickBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  wmPickBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  posRow: {
    flexDirection: 'row',
    gap: 6,
  },
  posBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  posText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
