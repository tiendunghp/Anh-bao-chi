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
  {
    label: string;
    shadow_lift: number;
    highlight_recover: number;
    color_temp_k: number | null;
    dehaze: number;
    color_adjust: number;
    denoise: number;
    sharpen: number;
    texture: number;
    clarity: number;
    skin_brighten: number;
    skin_smooth: number;
    blemish_removal: number;
    face_contour: number;
    makeup: number;
    reduce_lowlight_cast: boolean;
  }
> = {
  standard: {
    label: 'Báo chí',
    shadow_lift: 30,
    highlight_recover: 30,
    color_temp_k: 4800,
    dehaze: 10,
    color_adjust: 10,
    denoise: 80,
    sharpen: 10,
    texture: 5,
    clarity: 5,
    skin_brighten: 20,
    skin_smooth: 50,
    blemish_removal: 30,
    face_contour: 0,
    makeup: 0,
    reduce_lowlight_cast: true,
  },
  lowlight: {
    label: 'Sự kiện tối',
    shadow_lift: 30,
    highlight_recover: 30,
    color_temp_k: 4800,
    dehaze: 10,
    color_adjust: 10,
    denoise: 95,
    sharpen: 10,
    texture: 5,
    clarity: 5,
    skin_brighten: 22,
    skin_smooth: 50,
    blemish_removal: 30,
    face_contour: 0,
    makeup: 0,
    reduce_lowlight_cast: true,
  },
  portrait: {
    label: 'Chân dung',
    shadow_lift: 30,
    highlight_recover: 30,
    color_temp_k: 4800,
    dehaze: 10,
    color_adjust: 10,
    denoise: 80,
    sharpen: 10,
    texture: 5,
    clarity: 5,
    skin_brighten: 20,
    skin_smooth: 50,
    blemish_removal: 30,
    face_contour: 30,
    makeup: 30,
    reduce_lowlight_cast: true,
  },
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
      shadow_lift: def.shadow_lift,
      highlight_recover: def.highlight_recover,
      color_temp_k: def.color_temp_k,
      dehaze: def.dehaze,
      color_adjust: def.color_adjust,
      denoise: def.denoise,
      sharpen: def.sharpen,
      texture: def.texture,
      clarity: def.clarity,
      skin_brighten: def.skin_brighten,
      skin_smooth: def.skin_smooth,
      blemish_removal: def.blemish_removal,
      face_contour: def.face_contour,
      makeup: def.makeup,
      reduce_lowlight_cast: def.reduce_lowlight_cast,
    });
  };

  const updateWatermark = (patch: Partial<ProcessingOptions['watermark']>) => {
    onChange({
      ...options,
      watermark: { ...options.watermark, ...patch },
    });
  };

  const showPortraitTools = options.preset === 'portrait';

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

        {/* STEP 1: Auto Environment Light Balancing FIRST (Shadows ↑, Highlights ↓) */}
        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={[styles.controlLabel, { color: palette.text }]}>
              Cân ánh sáng môi trường tự động
            </Text>
            <Text style={[styles.controlHint, { color: palette.muted }]}>
              {options.preset === 'lowlight'
                ? 'Ưu tiên kéo sáng Shadows & tăng sáng nhẹ sự kiện tối; tắt để chỉnh thủ công bên dưới'
                : 'Tự động cân Shadows ↑ / Highlights ↓; tắt để chỉnh 2 thanh thủ công bên dưới'}
            </Text>
          </View>
          <Switch
            value={options.auto_light}
            onValueChange={(v) => onChange({ ...options, auto_light: v })}
            trackColor={{ false: palette.border, true: palette.accent }}
          />
        </View>

        {/* Manual Shadow & Highlight Sliders (ONLY editable when auto_light is OFF; default 30%) */}
        <View
          style={[
            styles.manualLightPanel,
            {
              backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
              borderColor: options.auto_light ? palette.border : palette.accent,
              opacity: options.auto_light ? 0.52 : 1,
            },
          ]}
        >
          <View style={styles.headerRow}>
            <Text
              style={[
                styles.sectionTitle,
                { color: options.auto_light ? palette.muted : palette.accent },
              ]}
            >
              CHỈNH SÁNG THỦ CÔNG
            </Text>
            <Text
              style={[
                styles.controlHint,
                { color: options.auto_light ? palette.muted : palette.success, fontWeight: '600' },
              ]}
            >
              {options.auto_light ? '🔒 Đang khóa (tắt tự động để chỉnh)' : '🔓 Đang bật thủ công'}
            </Text>
          </View>

          <View style={styles.sliderBlock}>
            <View style={styles.sliderHeader}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>
                Tăng vùng tối (Shadow)
              </Text>
              <Text style={[styles.sliderVal, { color: palette.text }]}>
                +{options.shadow_lift}%
              </Text>
            </View>
            <Slider
              disabled={options.auto_light}
              minimumValue={0}
              maximumValue={100}
              step={1}
              value={options.shadow_lift}
              onValueChange={(v) => onChange({ ...options, shadow_lift: Math.round(v) })}
              minimumTrackTintColor={options.auto_light ? palette.muted : palette.accent}
              maximumTrackTintColor={palette.border}
              thumbTintColor={options.auto_light ? palette.muted : palette.accent}
            />
          </View>

          <View style={styles.sliderBlock}>
            <View style={styles.sliderHeader}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>
                Giảm vùng sáng (Highlight)
              </Text>
              <Text style={[styles.sliderVal, { color: palette.text }]}>
                -{options.highlight_recover}%
              </Text>
            </View>
            <Slider
              disabled={options.auto_light}
              minimumValue={0}
              maximumValue={100}
              step={1}
              value={options.highlight_recover}
              onValueChange={(v) => onChange({ ...options, highlight_recover: Math.round(v) })}
              minimumTrackTintColor={options.auto_light ? palette.muted : palette.accent}
              maximumTrackTintColor={palette.border}
              thumbTintColor={options.auto_light ? palette.muted : palette.accent}
            />
          </View>
        </View>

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

        {/* Low-Light Anti-Red/Yellow Skin Balance Toggle */}
        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={[styles.controlLabel, { color: palette.text }]}>
              Giảm đỏ, vàng ở da khi thiếu sáng
            </Text>
            <Text style={[styles.controlHint, { color: palette.muted }]}>
              Tự nhận diện ảnh thiếu sáng để khử ám đỏ/vàng, vẫn giữ màu da thật
            </Text>
          </View>
          <Switch
            value={options.reduce_lowlight_cast}
            onValueChange={(v) => onChange({ ...options, reduce_lowlight_cast: v })}
            trackColor={{ false: palette.border, true: palette.accent }}
          />
        </View>

        {/* Kelvin Color Temperature Slider (All 3 tabs: Báo chí, Sự kiện tối & Chân dung, default 4800K) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>
                Nhiệt độ màu (K)
              </Text>
              <Text style={[styles.controlHint, { color: palette.muted }]}>
                Mặc định 4800K cân đèn hội trường / sân khấu chuẩn sắc
              </Text>
            </View>
              <View style={styles.kelvinRightRow}>
                <TouchableOpacity
                  onPress={() =>
                    onChange({
                      ...options,
                      color_temp_k: options.color_temp_k === null ? 4800 : null,
                    })
                  }
                  style={[
                    styles.kelvinChip,
                    {
                      backgroundColor:
                        options.color_temp_k === null
                          ? isGlass
                            ? palette.glassPillFill
                            : palette.surfaceSecondary
                          : palette.accent,
                      borderColor:
                        options.color_temp_k === null ? palette.border : palette.accent,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: options.color_temp_k === null ? palette.muted : palette.accentText,
                    }}
                  >
                    {options.color_temp_k === null ? 'Gốc' : `${options.color_temp_k}K`}
                  </Text>
                </TouchableOpacity>
                {options.color_temp_k !== 4800 && (
                  <TouchableOpacity
                    onPress={() => onChange({ ...options, color_temp_k: 4800 })}
                    style={[
                      styles.kelvinChip,
                      {
                        backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: palette.text }}>
                      4800K
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
            <Slider
              minimumValue={2800}
              maximumValue={7500}
              step={50}
              value={options.color_temp_k ?? 5500}
              onValueChange={(v) =>
                onChange({ ...options, color_temp_k: Math.round(v / 50) * 50 })
              }
              minimumTrackTintColor={palette.accent}
              maximumTrackTintColor={palette.border}
              thumbTintColor={palette.accent}
            />
        </View>

        {/* Dehaze Slider ("Khử khói - mù (Dehaze)", default 10%) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>
                Khử khói - mù (Dehaze)
              </Text>
              <Text style={[styles.controlHint, { color: palette.muted }]}>
                Xóa màn sương, khói sân khấu &amp; tăng độ trong ảnh (mặc định 10%)
              </Text>
            </View>
            <Text style={[styles.sliderVal, { color: palette.text }]}>{options.dehaze}%</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={options.dehaze}
            onValueChange={(v) => onChange({ ...options, dehaze: Math.round(v) })}
            minimumTrackTintColor={palette.accent}
            maximumTrackTintColor={palette.border}
            thumbTintColor={palette.accent}
          />
        </View>

        {/* Color Adjustment Slider (0-100%, default 5%) */}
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

        {/* Independent Denoise Slider ("Khử nhiễu", default 80% / 95% in Sự kiện tối) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>Khử nhiễu</Text>
              {options.preset === 'lowlight' && (
                <Text style={[styles.controlHint, { color: palette.muted }]}>
                  Tăng cường khử hạt ISO cao cho ảnh hội trường / sự kiện tối
                </Text>
              )}
            </View>
            <Text style={[styles.sliderVal, { color: palette.text }]}>{options.denoise}%</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={options.denoise}
            onValueChange={(v) => onChange({ ...options, denoise: Math.round(v) })}
            minimumTrackTintColor={palette.accent}
            maximumTrackTintColor={palette.border}
            thumbTintColor={palette.accent}
          />
        </View>

        {/* Subject-Selective Sharpen Slider ("Làm nét chủ thể", default 80%) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>Làm nét chủ thể</Text>
              <Text style={[styles.controlHint, { color: palette.muted }]}>
                Tách riêng chủ thể &amp; chữ để làm nét sâu, giữ hậu cảnh sạch nhiễu
              </Text>
            </View>
            <Text style={[styles.sliderVal, { color: palette.text }]}>{options.sharpen}%</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={options.sharpen}
            onValueChange={(v) => onChange({ ...options, sharpen: Math.round(v) })}
            minimumTrackTintColor={palette.accent}
            maximumTrackTintColor={palette.border}
            thumbTintColor={palette.accent}
          />
        </View>

        {/* Texture Slider ("Chi tiết bề mặt (Texture)", default 30%) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>
                Chi tiết bề mặt (Texture)
              </Text>
              <Text style={[styles.controlHint, { color: palette.muted }]}>
                Tăng vi chi tiết tóc, vải áo, mắt &amp; chữ trên chủ thể
              </Text>
            </View>
            <Text style={[styles.sliderVal, { color: palette.text }]}>+{options.texture}%</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={options.texture}
            onValueChange={(v) => onChange({ ...options, texture: Math.round(v) })}
            minimumTrackTintColor={palette.accent}
            maximumTrackTintColor={palette.border}
            thumbTintColor={palette.accent}
          />
        </View>

        {/* Clarity Slider ("Độ trong nổi khối (Clarity)", default 25%) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>
                Độ trong nổi khối (Clarity)
              </Text>
              <Text style={[styles.controlHint, { color: palette.muted }]}>
                Khử mờ đục, tăng độ trong trẻo &amp; chiều sâu nổi khối 3D
              </Text>
            </View>
            <Text style={[styles.sliderVal, { color: palette.text }]}>+{options.clarity}%</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={options.clarity}
            onValueChange={(v) => onChange({ ...options, clarity: Math.round(v) })}
            minimumTrackTintColor={palette.accent}
            maximumTrackTintColor={palette.border}
            thumbTintColor={palette.accent}
          />
        </View>

        {/* Skin Brighten Slider — Orange Channel Luminance ("Sáng da", default +20%) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>Sáng da</Text>
              <Text style={[styles.controlHint, { color: palette.muted }]}>
                Tăng sáng kênh màu cam (mặc định +20%) • Giữ màu da thật tự nhiên
              </Text>
            </View>
            <Text style={[styles.sliderVal, { color: palette.text }]}>+{options.skin_brighten}%</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={options.skin_brighten}
            onValueChange={(v) => onChange({ ...options, skin_brighten: Math.round(v) })}
            minimumTrackTintColor={palette.accent}
            maximumTrackTintColor={palette.border}
            thumbTintColor={palette.accent}
          />
        </View>

        {/* Natural Smooth Skin Slider ("Mịn da", default 50%) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>Mịn da</Text>
              <Text style={[styles.controlHint, { color: palette.muted }]}>
                Làm mịn da tự nhiên • Không đổi màu da • Khóa mắt/môi/chữ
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

        {/* Blemish & Mole Removal Slider ("Xoá mụn, mụn ruồi", default 30% on ALL 3 tabs) */}
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.controlLabel, { color: palette.text }]}>
                Xoá mụn, mụn ruồi
              </Text>
              <Text style={[styles.controlHint, { color: palette.muted }]}>
                Làm sạch nốt mụn, mụn ruồi &amp; khuyết điểm nhỏ • Giữ vân da, khóa mắt/môi
              </Text>
            </View>
            <Text style={[styles.sliderVal, { color: palette.text }]}>
              {options.blemish_removal}%
            </Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={options.blemish_removal}
            onValueChange={(v) => onChange({ ...options, blemish_removal: Math.round(v) })}
            minimumTrackTintColor={palette.accent}
            maximumTrackTintColor={palette.border}
            thumbTintColor={palette.accent}
          />
        </View>

        {/* Dedicated Portrait Retouching Tools (Tab "Chân dung") */}
        {showPortraitTools && (
          <View
            style={[
              styles.portraitPanel,
              {
                backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={styles.headerRow}>
              <Text style={[styles.sectionTitle, { color: palette.accent }]}>
                TINH CHỈNH CHÂN DUNG
              </Text>
              <Text style={[styles.controlHint, { color: palette.muted }]}>Giữ nguyên nhân dạng</Text>
            </View>

            {/* Đánh khối mặt (default 30%) */}
            <View style={styles.sliderBlock}>
              <View style={styles.sliderHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.controlLabel, { color: palette.text }]}>Đánh khối mặt</Text>
                  <Text style={[styles.controlHint, { color: palette.muted }]}>
                    Nổi sống mũi, trán, cằm &amp; tạo chiều sâu viền hàm tự nhiên
                  </Text>
                </View>
                <Text style={[styles.sliderVal, { color: palette.text }]}>
                  {options.face_contour}%
                </Text>
              </View>
              <Slider
                minimumValue={0}
                maximumValue={100}
                step={1}
                value={options.face_contour}
                onValueChange={(v) => onChange({ ...options, face_contour: Math.round(v) })}
                minimumTrackTintColor={palette.accent}
                maximumTrackTintColor={palette.border}
                thumbTintColor={palette.accent}
              />
            </View>

            {/* Trang điểm (default 30%) */}
            <View style={styles.sliderBlock}>
              <View style={styles.sliderHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.controlLabel, { color: palette.text }]}>Trang điểm</Text>
                  <Text style={[styles.controlHint, { color: palette.muted }]}>
                    Tươi môi theo viền thật, ửng má nhẹ &amp; làm sáng trong ánh mắt
                  </Text>
                </View>
                <Text style={[styles.sliderVal, { color: palette.text }]}>{options.makeup}%</Text>
              </View>
              <Slider
                minimumValue={0}
                maximumValue={100}
                step={1}
                value={options.makeup}
                onValueChange={(v) => onChange({ ...options, makeup: Math.round(v) })}
                minimumTrackTintColor={palette.accent}
                maximumTrackTintColor={palette.border}
                thumbTintColor={palette.accent}
              />
            </View>
          </View>
        )}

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
  kelvinRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kelvinChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  portraitPanel: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  manualLightPanel: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
});
