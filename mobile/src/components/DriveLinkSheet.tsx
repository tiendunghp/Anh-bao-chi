import React, { useState } from 'react';
import { Alert, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';
import { GlassCard } from './GlassCard';

interface DriveLinkSheetProps {
  visible: boolean;
  onClose: () => void;
  onSubmitLink: (url: string) => void;
}

export const DriveLinkSheet: React.FC<DriveLinkSheetProps> = ({
  visible,
  onClose,
  onSubmitLink,
}) => {
  const { isGlass, palette } = useAppTheme();
  const [url, setUrl] = useState('');

  const handleAdd = () => {
    const trimmed = url.trim();
    if (!trimmed) {
      Alert.alert('Chưa có đường dẫn', 'Vui lòng dán link thư mục Google Drive của bạn.');
      return;
    }
    onSubmitLink(trimmed);
    setUrl('');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.sheetBackdrop }]}>
        <GlassCard borderRadius={28} intensity={64} strong style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: palette.text }]}>
                Dán link thư mục Google Drive nguồn
              </Text>
              <Text style={[styles.sub, { color: palette.muted }]}>
                Server tự kéo RAW (CR3/ARW/NEF) &amp; JPG/HEIC trực tiếp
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
              <Text style={[styles.closeText, { color: palette.text }]}>Đóng</Text>
            </TouchableOpacity>
          </View>

          <TextInput
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://drive.google.com/drive/folders/..."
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

          <TouchableOpacity
            onPress={handleAdd}
            style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
          >
            <Text style={[styles.primaryText, { color: palette.accentText }]}>
              Thêm link Drive vào hàng đợi
            </Text>
          </TouchableOpacity>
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
    gap: 12,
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
    gap: 10,
  },
  title: {
    fontSize: 15,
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
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 13,
  },
  primaryBtn: {
    paddingVertical: 12,
    borderRadius: 16,
    alignItems: 'center',
  },
  primaryText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
