import React, { useState } from 'react';
import {
  Alert,
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';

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
  const { palette } = useAppTheme();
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
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
        <View style={[styles.header, { borderBottomColor: palette.border, backgroundColor: palette.bar }]}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={[styles.title, { color: palette.text }]}>
              Dán link thư mục Google Drive nguồn
            </Text>
            <Text style={[styles.sub, { color: palette.muted }]}>
              Kéo thẳng ảnh RAW / JPG từ Drive về xử lý
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={[
              styles.closeBtn,
              { backgroundColor: palette.surfaceSecondary, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.closeText, { color: palette.text }]}>Đóng</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="on-drag"
        >
          <TextInput
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            selectionColor={palette.accent}
            placeholder="https://drive.google.com/drive/folders/..."
            placeholderTextColor={palette.muted}
            style={[
              styles.input,
              {
                color: palette.text,
                borderColor: palette.border,
                backgroundColor: palette.surface,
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
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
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
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  closeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  body: {
    padding: 16,
    gap: 14,
  },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
  },
  primaryBtn: {
    paddingVertical: 13,
    borderRadius: 16,
    alignItems: 'center',
  },
  primaryText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
