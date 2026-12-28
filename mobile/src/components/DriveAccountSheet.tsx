import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';
import { DriveAccountSummary, DriveFolderInfo } from '../types';
import { GlassCard } from './GlassCard';

interface DriveAccountSheetProps {
  visible: boolean;
  engineMode: 'device' | 'server';
  savedIosClientId: string;
  accounts: DriveAccountSummary[];
  activeAccountId: string | null;
  folders: DriveFolderInfo[];
  activeFolderId: string | null;
  loadingFolders: boolean;
  onClose: () => void;
  onConnectWithPkce: (iosClientId: string) => Promise<void>;
  onConnectWithAccessToken: (token: string) => Promise<void>;
  onConnectViaServer: () => Promise<void>;
  onSelectAccount: (accountId: string) => void;
  onRemoveAccount: (accountId: string) => Promise<void>;
  onSelectFolder: (folder: DriveFolderInfo) => void;
  onCreateFolder: (name: string, makePublic: boolean) => Promise<void>;
  onToggleFolderPublic: (folder: DriveFolderInfo, nextPublic: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
}

export const DriveAccountSheet: React.FC<DriveAccountSheetProps> = ({
  visible,
  engineMode,
  savedIosClientId,
  accounts,
  activeAccountId,
  folders,
  activeFolderId,
  loadingFolders,
  onClose,
  onConnectWithPkce,
  onConnectWithAccessToken,
  onConnectViaServer,
  onSelectAccount,
  onRemoveAccount,
  onSelectFolder,
  onCreateFolder,
  onToggleFolderPublic,
  onRefresh,
}) => {
  const { isGlass, palette } = useAppTheme();
  const [showConnectForm, setShowConnectForm] = useState(false);
  const [connectMethod, setConnectMethod] = useState<'pkce' | 'token'>('pkce');
  const [iosClientId, setIosClientId] = useState(savedIosClientId);
  const [accessToken, setAccessToken] = useState('');
  const [connecting, setConnecting] = useState(false);

  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderPublic, setNewFolderPublic] = useState(true);
  const [submittingFolder, setSubmittingFolder] = useState(false);

  useEffect(() => {
    if (savedIosClientId) setIosClientId(savedIosClientId);
  }, [savedIosClientId]);

  useEffect(() => {
    if (visible && accounts.length === 0) {
      setShowConnectForm(true);
    }
  }, [visible, accounts.length]);

  const selectedFolder = folders.find((f) => f.id === activeFolderId) || null;

  const handleConnectDirect = async () => {
    try {
      setConnecting(true);
      if (engineMode === 'server') {
        await onConnectViaServer();
        setShowConnectForm(false);
        return;
      }
      if (connectMethod === 'pkce') {
        await onConnectWithPkce(iosClientId);
      } else {
        await onConnectWithAccessToken(accessToken);
        setAccessToken('');
      }
      setShowConnectForm(false);
    } catch (err) {
      Alert.alert(
        'Kết nối Google Drive chưa thành công',
        err instanceof Error ? err.message : 'Vui lòng kiểm tra lại thông tin xác thực.',
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      Alert.alert('Thiếu tên thư mục', 'Vui lòng nhập tên thư mục Google Drive muốn tạo.');
      return;
    }
    try {
      setSubmittingFolder(true);
      await onCreateFolder(trimmed, newFolderPublic);
      setNewFolderName('');
      setShowCreateFolder(false);
    } finally {
      setSubmittingFolder(false);
    }
  };

  const handleCopyLink = async (link: string | null) => {
    if (!link) return;
    await Clipboard.setStringAsync(link);
    Alert.alert('Đã sao chép', 'Đã sao chép đường dẫn Public thư mục Google Drive.');
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.sheetBackdrop }]}>
        <SafeAreaView style={styles.safeTop}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <GlassCard borderRadius={26} intensity={64} strong style={styles.sheet}>
              <View style={styles.header}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>
                    Tài khoản &amp; Thư mục Drive
                  </Text>
                  <Text style={[styles.sub, { color: palette.muted }]} numberOfLines={1}>
                    {engineMode === 'device'
                      ? 'Kết nối trực tiếp từ iPhone (Không cần Server)'
                      : 'Đang dùng chế độ Máy chủ Backend FastAPI'}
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
                  <Text style={[styles.closeBtnText, { color: palette.text }]}>Xong</Text>
                </TouchableOpacity>
              </View>

              <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
              >
            {/* Connected Accounts Header (clean non-overflowing buttons) */}
            <View style={styles.rowBetween}>
              <Text style={[styles.secLabel, { color: palette.muted }]}>TÀI KHOẢN DRIVE</Text>
              <View style={styles.rowGap}>
                <TouchableOpacity onPress={onRefresh}>
                  <Text style={[styles.actionLink, { color: palette.muted }]}>Làm mới</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setShowConnectForm((v) => !v)}>
                  <Text style={[styles.actionLink, { color: palette.accent }]}>
                    {showConnectForm ? 'Ẩn biểu mẫu' : '+ Thêm tài khoản'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Connect New Google Drive Account Form */}
            {showConnectForm && (
              <View
                style={[
                  styles.connectBox,
                  {
                    backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                    borderColor: palette.border,
                  },
                ]}
              >
                {engineMode === 'server' ? (
                  <TouchableOpacity
                    disabled={connecting}
                    onPress={handleConnectDirect}
                    style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
                  >
                    <Text style={[styles.primaryBtnText, { color: palette.accentText }]}>
                      {connecting ? 'Đang mở Google OAuth...' : '+ Đăng nhập Google qua Backend'}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    <View style={styles.methodRow}>
                      <TouchableOpacity
                        onPress={() => setConnectMethod('pkce')}
                        style={[
                          styles.methodBtn,
                          {
                            backgroundColor:
                              connectMethod === 'pkce' ? palette.accent : palette.surface,
                            borderColor:
                              connectMethod === 'pkce' ? palette.accent : palette.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.methodText,
                            { color: connectMethod === 'pkce' ? '#ffffff' : palette.text },
                          ]}
                        >
                          Google OAuth (iOS)
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setConnectMethod('token')}
                        style={[
                          styles.methodBtn,
                          {
                            backgroundColor:
                              connectMethod === 'token' ? palette.accent : palette.surface,
                            borderColor:
                              connectMethod === 'token' ? palette.accent : palette.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.methodText,
                            { color: connectMethod === 'token' ? '#ffffff' : palette.text },
                          ]}
                        >
                          Dán Access Token
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {connectMethod === 'pkce' ? (
                      <>
                        <TextInput
                          value={iosClientId}
                          onChangeText={setIosClientId}
                          autoCapitalize="none"
                          autoCorrect={false}
                          placeholder="Dán Google iOS Client ID (xxxx.apps.googleusercontent.com)"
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
                        <Text style={[styles.helperText, { color: palette.muted }]}>
                          Tạo 1 lần miễn phí tại Google Cloud Console → Credentials → OAuth Client ID (loại iOS, Bundle ID: vn.letiendung.anhbaochi), bật Google Drive API.
                        </Text>
                      </>
                    ) : (
                      <>
                        <TextInput
                          value={accessToken}
                          onChangeText={setAccessToken}
                          autoCapitalize="none"
                          autoCorrect={false}
                          placeholder="Dán Google OAuth2 Access Token (ya29....)"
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
                        <Text style={[styles.helperText, { color: palette.muted }]}>
                          Có thể lấy nhanh token thử nghiệm tại developers.google.com/oauthplayground (chọn Drive API v3 + OAuth2 userinfo.email).
                        </Text>
                      </>
                    )}

                    <TouchableOpacity
                      disabled={connecting}
                      onPress={handleConnectDirect}
                      style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
                    >
                      {connecting ? (
                        <ActivityIndicator color={palette.accentText} />
                      ) : (
                        <Text style={[styles.primaryBtnText, { color: palette.accentText }]}>
                          {connectMethod === 'pkce'
                            ? 'Đăng nhập Gmail / Google Drive'
                            : 'Xác thực & Kết nối ngay'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </>
                )}
              </View>
            )}

            {/* List of Connected Accounts */}
            {accounts.length > 0 && (
              <View style={styles.listGap}>
                {accounts.map((acc) => {
                  const active = acc.id === activeAccountId;
                  return (
                    <View
                      key={acc.id}
                      style={[
                        styles.accountItem,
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
                      <TouchableOpacity
                        onPress={() => onSelectAccount(acc.id)}
                        style={styles.accountTouch}
                      >
                        <View
                          style={[
                            styles.avatar,
                            { backgroundColor: active ? 'rgba(255,255,255,0.22)' : palette.surface },
                          ]}
                        >
                          <Text
                            style={[
                              styles.avatarText,
                              { color: active ? '#ffffff' : palette.text },
                            ]}
                          >
                            {acc.initials}
                          </Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text
                            style={[
                              styles.itemTitle,
                              { color: active ? '#ffffff' : palette.text },
                            ]}
                            numberOfLines={1}
                          >
                            {acc.email}
                          </Text>
                          <Text
                            style={[
                              styles.itemSub,
                              { color: active ? 'rgba(255,255,255,0.82)' : palette.muted },
                            ]}
                            numberOfLines={1}
                          >
                            {acc.display_name}
                          </Text>
                        </View>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => onRemoveAccount(acc.id)}
                        style={[
                          styles.removePill,
                          {
                            backgroundColor: active
                              ? 'rgba(255,255,255,0.2)'
                              : palette.surface,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.removePillText,
                            { color: active ? '#ffffff' : palette.danger },
                          ]}
                        >
                          Gỡ
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            )}

            {/* Folder Browser & Public Toggle */}
            {activeAccountId && (
              <View style={[styles.foldersWrap, { borderTopColor: palette.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.secLabel, { color: palette.muted }]}>THƯ MỤC ĐÍCH</Text>
                  <TouchableOpacity onPress={() => setShowCreateFolder((v) => !v)}>
                    <Text style={[styles.actionLink, { color: palette.accent }]}>
                      + Tạo thư mục
                    </Text>
                  </TouchableOpacity>
                </View>

                {showCreateFolder && (
                  <View
                    style={[
                      styles.createBox,
                      {
                        backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <TextInput
                      value={newFolderName}
                      onChangeText={setNewFolderName}
                      placeholder="Tên thư mục mới (VD: BaoChi_Public)"
                      placeholderTextColor={palette.muted}
                      style={[
                        styles.input,
                        { color: palette.text, borderColor: palette.border, backgroundColor: palette.surface },
                      ]}
                    />
                    <View style={styles.rowBetween}>
                      <Text style={[styles.itemSub, { color: palette.text }]}>
                        Bật Public ngay khi tạo
                      </Text>
                      <Switch
                        value={newFolderPublic}
                        onValueChange={setNewFolderPublic}
                        trackColor={{ false: palette.border, true: palette.accent }}
                      />
                    </View>
                    <TouchableOpacity
                      disabled={submittingFolder}
                      onPress={handleCreateFolder}
                      style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
                    >
                      <Text style={[styles.primaryBtnText, { color: palette.accentText }]}>
                        {submittingFolder ? 'Đang tạo...' : 'Tạo thư mục trên Google Drive'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                {loadingFolders ? (
                  <View style={styles.loadingWrap}>
                    <ActivityIndicator color={palette.accent} />
                    <Text style={[styles.sub, { color: palette.muted }]}>
                      Đang tải thư mục từ Google Drive...
                    </Text>
                  </View>
                ) : folders.length === 0 ? (
                  <Text style={[styles.sub, { color: palette.muted, paddingVertical: 8 }]}>
                    Chưa có thư mục nào — bấm "+ Tạo thư mục" ở trên.
                  </Text>
                ) : (
                  <View style={styles.listGap}>
                    {folders.map((folder) => {
                      const selected = folder.id === activeFolderId;
                      return (
                        <TouchableOpacity
                          key={folder.id}
                          onPress={() => onSelectFolder(folder)}
                          style={[
                            styles.folderRow,
                            {
                              backgroundColor: isGlass
                                ? palette.glassPillFill
                                : palette.surfaceSecondary,
                              borderColor: selected ? palette.accent : palette.border,
                              borderWidth: selected ? 2 : 1,
                            },
                          ]}
                        >
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={[styles.itemTitle, { color: palette.text }]} numberOfLines={1}>
                              📁 {folder.name}
                            </Text>
                            <Text
                              style={[
                                styles.itemSub,
                                { color: folder.is_public ? palette.success : palette.muted },
                              ]}
                            >
                              {folder.is_public ? '🌐 Public (Chia sẻ link)' : '🔒 Riêng tư'}
                            </Text>
                          </View>
                          <Text
                            style={[
                              styles.selectTag,
                              { color: selected ? palette.accent : palette.muted },
                            ]}
                          >
                            {selected ? 'Đích lưu ✓' : 'Chọn'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {selectedFolder && (
                  <View
                    style={[
                      styles.publicCard,
                      {
                        backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={[styles.itemTitle, { color: palette.text }]}>
                          Public thư mục đang chọn
                        </Text>
                        <Text style={[styles.itemSub, { color: palette.muted }]}>
                          Bất kỳ ai có link đều xem &amp; tải ảnh JPG sRGB
                        </Text>
                      </View>
                      <Switch
                        value={selectedFolder.is_public}
                        onValueChange={(nextVal) => onToggleFolderPublic(selectedFolder, nextVal)}
                        trackColor={{ false: palette.border, true: palette.accent }}
                      />
                    </View>

                    {selectedFolder.is_public && selectedFolder.web_view_link && (
                      <View style={[styles.linkRow, { borderTopColor: palette.border }]}>
                        <Text
                          style={[styles.linkText, { color: palette.muted }]}
                          numberOfLines={1}
                        >
                          {selectedFolder.web_view_link}
                        </Text>
                        <TouchableOpacity
                          onPress={() => handleCopyLink(selectedFolder.web_view_link)}
                          style={[styles.copySmallBtn, { backgroundColor: palette.accent }]}
                        >
                          <Text style={{ color: palette.accentText, fontSize: 12, fontWeight: '700' }}>
                            Copy link
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                )}
              </View>
            )}
              </ScrollView>
            </GlassCard>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-start',
  },
  safeTop: {
    paddingHorizontal: 12,
    paddingTop: 10,
    maxHeight: '86%',
  },
  sheet: {
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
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
  closeBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  scroll: {
    maxHeight: 460,
  },
  scrollContent: {
    gap: 12,
    paddingBottom: 16,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowGap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  secLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  actionLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  connectBox: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  methodRow: {
    flexDirection: 'row',
    gap: 8,
  },
  methodBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  methodText: {
    fontSize: 12,
    fontWeight: '700',
  },
  helperText: {
    fontSize: 12,
    lineHeight: 17,
  },
  primaryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 14,
    alignItems: 'center',
    width: '100%',
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  listGap: {
    gap: 8,
  },
  accountItem: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  accountTouch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 12,
    fontWeight: '700',
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  itemSub: {
    fontSize: 12,
    marginTop: 1,
  },
  removePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  removePillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  foldersWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    gap: 10,
  },
  createBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  loadingWrap: {
    paddingVertical: 16,
    alignItems: 'center',
    gap: 6,
  },
  folderRow: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectTag: {
    fontSize: 12,
    fontWeight: '700',
  },
  publicCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  linkRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  linkText: {
    flex: 1,
    fontSize: 12,
  },
  copySmallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
});
