import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';
import { DriveAccountSummary, DriveFolderInfo } from '../types';
import { GlassCard } from './GlassCard';

interface DriveDestinationCardProps {
  account: DriveAccountSummary | null;
  folder: DriveFolderInfo | null;
  onOpenManager: () => void;
  onCopyPublicLink: () => void;
}

export const DriveDestinationCard: React.FC<DriveDestinationCardProps> = ({
  account,
  folder,
  onOpenManager,
  onCopyPublicLink,
}) => {
  const { isGlass, palette } = useAppTheme();

  if (!account || !folder) {
    return (
      <GlassCard style={styles.card}>
        <View style={styles.emptyRow}>
          <View style={styles.emptyTextWrap}>
            <Text style={[styles.title, { color: palette.text }]}>Chưa kết nối Google Drive đích</Text>
            <Text style={[styles.sub, { color: palette.muted }]}>
              Kết nối tài khoản Drive &amp; chọn thư mục Public
            </Text>
          </View>
          <TouchableOpacity
            onPress={onOpenManager}
            style={[styles.connectBtn, { backgroundColor: palette.accent }]}
          >
            <Text style={[styles.connectBtnText, { color: palette.accentText }]}>+ Kết nối</Text>
          </TouchableOpacity>
        </View>
      </GlassCard>
    );
  }

  return (
    <GlassCard style={styles.card}>
      <View style={styles.inner}>
        <View style={styles.accountRow}>
          <View style={styles.accountLeft}>
            <View style={[styles.avatar, { backgroundColor: palette.accent }]}>
              <Text style={[styles.avatarText, { color: palette.accentText }]}>{account.initials}</Text>
            </View>
            <View style={styles.emailWrap}>
              <Text style={[styles.label, { color: palette.muted }]}>Tài khoản Google Drive đích</Text>
              <Text style={[styles.email, { color: palette.text }]} numberOfLines={1}>
                {account.email}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            onPress={onOpenManager}
            style={[
              styles.changeBtn,
              {
                backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={[styles.changeBtnText, { color: palette.accent }]}>Đổi / Thêm</Text>
          </TouchableOpacity>
        </View>

        <View
          style={[
            styles.folderBox,
            {
              backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
              borderColor: palette.border,
            },
          ]}
        >
          <View style={styles.folderInfo}>
            <Text style={[styles.folderName, { color: palette.text }]} numberOfLines={1}>
              📁 {folder.name}
            </Text>
            <Text
              style={[
                styles.publicStatus,
                { color: folder.is_public ? palette.success : palette.muted },
              ]}
            >
              {folder.is_public
                ? '🌐 Đang bật Public (Ai có link đều xem & tải)'
                : '🔒 Riêng tư (Chỉ tài khoản này xem)'}
            </Text>
          </View>

          {folder.is_public && (
            <TouchableOpacity
              onPress={onCopyPublicLink}
              style={[styles.copyBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
            >
              <Text style={[styles.copyBtnText, { color: palette.text }]}>Copy link</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </GlassCard>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: 12,
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    gap: 10,
  },
  emptyTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
  },
  sub: {
    fontSize: 12,
    marginTop: 2,
  },
  connectBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  connectBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  inner: {
    padding: 14,
    gap: 10,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  accountLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emailWrap: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    fontSize: 12,
  },
  email: {
    fontSize: 13,
    fontWeight: '700',
  },
  changeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  changeBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  folderBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
  },
  folderInfo: {
    flex: 1,
    minWidth: 0,
  },
  folderName: {
    fontSize: 13,
    fontWeight: '600',
  },
  publicStatus: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  copyBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  copyBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
