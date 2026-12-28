import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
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

export interface BreadcrumbItem {
  id: string;
  name: string;
  web_view_link?: string | null;
  is_public?: boolean;
}

interface DriveAccountSheetProps {
  visible: boolean;
  engineMode: 'device' | 'server';
  savedIosClientId: string;
  accounts: DriveAccountSummary[];
  activeAccountId: string | null;
  browseMode: 'drive' | 'shared';
  folderStack: BreadcrumbItem[];
  folders: DriveFolderInfo[];
  selectedFolder: DriveFolderInfo | null;
  loadingFolders: boolean;
  onClose: () => void;
  onConnectWithPkce: (iosClientId: string) => Promise<void>;
  onConnectWithAccessToken: (token: string) => Promise<void>;
  onConnectViaServer: () => Promise<void>;
  onSelectAccount: (accountId: string) => void;
  onRemoveAccount: (accountId: string) => Promise<void>;
  onSwitchBrowseMode: (mode: 'drive' | 'shared') => void;
  onOpenSubfolder: (folder: DriveFolderInfo) => void;
  onNavigateBack: () => void;
  onNavigateToCrumb: (index: number) => void;
  onSelectFolder: (folder: DriveFolderInfo) => void;
  onCreateFolder: (name: string, makePublic: boolean, parentId: string) => Promise<void>;
  onToggleFolderPublic: (folder: DriveFolderInfo, nextPublic: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
}

export const DriveAccountSheet: React.FC<DriveAccountSheetProps> = ({
  visible,
  engineMode,
  savedIosClientId,
  accounts,
  activeAccountId,
  browseMode,
  folderStack,
  folders,
  selectedFolder,
  loadingFolders,
  onClose,
  onConnectWithPkce,
  onConnectWithAccessToken,
  onConnectViaServer,
  onSelectAccount,
  onRemoveAccount,
  onSwitchBrowseMode,
  onOpenSubfolder,
  onNavigateBack,
  onNavigateToCrumb,
  onSelectFolder,
  onCreateFolder,
  onToggleFolderPublic,
  onRefresh,
}) => {
  const { palette } = useAppTheme();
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

  const currentCrumb = folderStack[folderStack.length - 1] || { id: 'root', name: 'My Drive' };
  const isInsideSubfolder = folderStack.length > 1;
  const breadcrumbPath = folderStack.map((c) => c.name).join(' / ');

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
      await onCreateFolder(trimmed, newFolderPublic, currentCrumb.id);
      setNewFolderName('');
      setShowCreateFolder(false);
      Alert.alert('Đã tạo thư mục ✅', `Đã tạo "${trimmed}" bên trong ${currentCrumb.name}.`);
    } catch (err) {
      Alert.alert(
        'Không tạo được thư mục',
        err instanceof Error ? err.message : 'Google Drive từ chối tạo thư mục.',
      );
    } finally {
      setSubmittingFolder(false);
    }
  };

  const handleUseCurrentFolder = () => {
    if (!isInsideSubfolder) return;
    onSelectFolder({
      id: currentCrumb.id,
      name: currentCrumb.name,
      web_view_link:
        currentCrumb.web_view_link || `https://drive.google.com/drive/folders/${currentCrumb.id}`,
      is_public: Boolean(currentCrumb.is_public),
    });
  };

  const handleCopyLink = async (link: string | null) => {
    if (!link) return;
    await Clipboard.setStringAsync(link);
    Alert.alert('Đã sao chép', 'Đã sao chép đường dẫn Public thư mục Google Drive.');
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
        {/* Native Page Sheet Top Header */}
        <View style={[styles.header, { borderBottomColor: palette.border, backgroundColor: palette.bar }]}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>
              Tài khoản &amp; Thư mục Google Drive
            </Text>
            <Text style={[styles.sub, { color: palette.muted }]} numberOfLines={1}>
              {engineMode === 'device'
                ? 'Kết nối trực tiếp từ iPhone • Hỗ trợ thư mục con'
                : 'Chế độ Máy chủ Backend FastAPI'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={[
              styles.closeBtn,
              { backgroundColor: palette.surfaceSecondary, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.closeBtnText, { color: palette.text }]}>Xong</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="on-drag"
        >
          {/* 1. CONNECTED GOOGLE DRIVE ACCOUNTS */}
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

          {showConnectForm && (
            <View
              style={[
                styles.boxCard,
                { backgroundColor: palette.surface, borderColor: palette.border },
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
                            connectMethod === 'pkce' ? palette.accent : palette.surfaceSecondary,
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
                            connectMethod === 'token' ? palette.accent : palette.surfaceSecondary,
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
                        selectionColor={palette.accent}
                        placeholder="Dán Google iOS Client ID (xxxx.apps.googleusercontent.com)"
                        placeholderTextColor={palette.muted}
                        style={[
                          styles.input,
                          {
                            color: palette.text,
                            borderColor: palette.border,
                            backgroundColor: palette.surfaceSecondary,
                          },
                        ]}
                      />
                      <Text style={[styles.helperText, { color: palette.muted }]}>
                        Tạo 1 lần miễn phí trên Google Cloud Console → OAuth Client ID (iOS, Bundle ID: vn.letiendung.anhbaochi), bật Google Drive API.
                      </Text>
                    </>
                  ) : (
                    <>
                      <TextInput
                        value={accessToken}
                        onChangeText={setAccessToken}
                        autoCapitalize="none"
                        autoCorrect={false}
                        selectionColor={palette.accent}
                        placeholder="Dán Google OAuth2 Access Token (ya29....)"
                        placeholderTextColor={palette.muted}
                        style={[
                          styles.input,
                          {
                            color: palette.text,
                            borderColor: palette.border,
                            backgroundColor: palette.surfaceSecondary,
                          },
                        ]}
                      />
                      <Text style={[styles.helperText, { color: palette.muted }]}>
                        Lấy token tại developers.google.com/oauthplayground (Drive API v3 + OAuth2 userinfo.email).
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
                        backgroundColor: active ? palette.accent : palette.surface,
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
                          {
                            backgroundColor: active
                              ? 'rgba(255,255,255,0.22)'
                              : palette.surfaceSecondary,
                          },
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
                            { color: active ? 'rgba(255,255,255,0.84)' : palette.muted },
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
                            ? 'rgba(255,255,255,0.22)'
                            : palette.surfaceSecondary,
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

          {/* 2. HIERARCHICAL SUBFOLDER BROWSER & CREATE FOLDER */}
          {activeAccountId && (
            <View style={[styles.foldersWrap, { borderTopColor: palette.border }]}>
              {/* Selected Destination Summary & Public Switch */}
              {selectedFolder && (
                <View
                  style={[
                    styles.boxCard,
                    { backgroundColor: palette.surface, borderColor: palette.accent, borderWidth: 1.5 },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={[styles.secLabel, { color: palette.accent }]}>
                        THƯ MỤC ĐÍCH ĐANG CHỌN
                      </Text>
                      <Text style={[styles.itemTitle, { color: palette.text, marginTop: 2 }]} numberOfLines={1}>
                        📁 {selectedFolder.name}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.itemSub, { color: palette.muted, marginBottom: 2 }]}>
                        {selectedFolder.is_public ? '🌐 Public' : '🔒 Riêng tư'}
                      </Text>
                      <Switch
                        value={selectedFolder.is_public}
                        onValueChange={(nextVal) => onToggleFolderPublic(selectedFolder, nextVal)}
                        trackColor={{ false: palette.border, true: palette.accent }}
                      />
                    </View>
                  </View>

                  {selectedFolder.is_public && selectedFolder.web_view_link && (
                    <View style={[styles.linkRow, { borderTopColor: palette.border }]}>
                      <Text style={[styles.linkText, { color: palette.muted }]} numberOfLines={1}>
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

              {/* Browse Source Tabs: My Drive vs Shared With Me */}
              <View style={styles.rowBetween}>
                <View style={styles.tabGroup}>
                  <TouchableOpacity
                    onPress={() => onSwitchBrowseMode('drive')}
                    style={[
                      styles.tabPill,
                      {
                        backgroundColor:
                          browseMode === 'drive' ? palette.accent : palette.surface,
                        borderColor: browseMode === 'drive' ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabText,
                        { color: browseMode === 'drive' ? '#ffffff' : palette.text },
                      ]}
                    >
                      My Drive
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => onSwitchBrowseMode('shared')}
                    style={[
                      styles.tabPill,
                      {
                        backgroundColor:
                          browseMode === 'shared' ? palette.accent : palette.surface,
                        borderColor: browseMode === 'shared' ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabText,
                        { color: browseMode === 'shared' ? '#ffffff' : palette.text },
                      ]}
                    >
                      Được chia sẻ
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  onPress={() => setShowCreateFolder((v) => !v)}
                  style={[styles.newFolderToggleBtn, { backgroundColor: palette.accent }]}
                >
                  <Text style={{ color: palette.accentText, fontSize: 12, fontWeight: '700' }}>
                    {showCreateFolder ? 'Đóng' : '+ Tạo thư mục'}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Inline Create Folder Box (Clean Native Input — Zero Freeze!) */}
              {showCreateFolder && (
                <View
                  style={[
                    styles.boxCard,
                    { backgroundColor: palette.surface, borderColor: palette.accent },
                  ]}
                >
                  <Text style={[styles.itemTitle, { color: palette.text }]}>
                    Tạo thư mục mới trong: {currentCrumb.name}
                  </Text>
                  <TextInput
                    value={newFolderName}
                    onChangeText={setNewFolderName}
                    editable={!submittingFolder}
                    returnKeyType="done"
                    onSubmitEditing={handleCreateFolder}
                    selectionColor={palette.accent}
                    placeholder="Nhập tên thư mục (VD: SuKien_2812)"
                    placeholderTextColor={palette.muted}
                    style={[
                      styles.input,
                      {
                        color: palette.text,
                        borderColor: palette.border,
                        backgroundColor: palette.surfaceSecondary,
                      },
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
                    {submittingFolder ? (
                      <ActivityIndicator color={palette.accentText} />
                    ) : (
                      <Text style={[styles.primaryBtnText, { color: palette.accentText }]}>
                        Tạo thư mục ngay
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}

              {/* Breadcrumb Navigation Bar */}
              <View
                style={[
                  styles.breadcrumbBar,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <View style={styles.rowBetween}>
                  {isInsideSubfolder ? (
                    <TouchableOpacity
                      onPress={onNavigateBack}
                      style={[
                        styles.backCrumbBtn,
                        { backgroundColor: palette.surfaceSecondary, borderColor: palette.border },
                      ]}
                    >
                      <Text style={[styles.backCrumbText, { color: palette.text }]}>← Quay lại</Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={[styles.secLabel, { color: palette.muted }]}>VỊ TRÍ HIỆN TẠI</Text>
                  )}

                  {isInsideSubfolder && (
                    <TouchableOpacity
                      onPress={handleUseCurrentFolder}
                      style={[styles.useHereBtn, { backgroundColor: palette.accent }]}
                    >
                      <Text style={{ color: palette.accentText, fontSize: 12, fontWeight: '700' }}>
                        ✓ Chọn thư mục này
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }}>
                  <View style={styles.crumbChain}>
                    {folderStack.map((crumb, idx) => (
                      <React.Fragment key={`${crumb.id}_${idx}`}>
                        {idx > 0 && <Text style={{ color: palette.muted, fontSize: 12 }}>/</Text>}
                        <TouchableOpacity onPress={() => onNavigateToCrumb(idx)}>
                          <Text
                            style={[
                              styles.crumbText,
                              {
                                color:
                                  idx === folderStack.length - 1 ? palette.accent : palette.text,
                              },
                            ]}
                          >
                            {idx === 0 ? `📂 ${crumb.name}` : crumb.name}
                          </Text>
                        </TouchableOpacity>
                      </React.Fragment>
                    ))}
                  </View>
                </ScrollView>
                <Text style={[styles.helperText, { color: palette.muted, marginTop: 4 }]}>
                  Chạm vào tên thư mục để mở thư mục con bên trong • Chạm "Chọn" để đặt làm đích lưu.
                </Text>
              </View>

              {/* Folder List */}
              {loadingFolders ? (
                <View style={styles.loadingWrap}>
                  <ActivityIndicator color={palette.accent} />
                  <Text style={[styles.sub, { color: palette.muted }]}>
                    Đang tải thư mục trong {breadcrumbPath}...
                  </Text>
                </View>
              ) : folders.length === 0 ? (
                <View
                  style={[
                    styles.emptyBox,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.itemTitle, { color: palette.text }]}>
                    Không có thư mục con bên trong
                  </Text>
                  <Text style={[styles.sub, { color: palette.muted, textAlign: 'center' }]}>
                    Bạn có thể bấm "+ Tạo thư mục" để tạo thư mục con mới, hoặc bấm "✓ Chọn thư mục này" ở trên.
                  </Text>
                </View>
              ) : (
                <View style={styles.listGap}>
                  {folders.map((folder) => {
                    const isSelected = selectedFolder?.id === folder.id;
                    return (
                      <View
                        key={folder.id}
                        style={[
                          styles.folderRow,
                          {
                            backgroundColor: palette.surface,
                            borderColor: isSelected ? palette.accent : palette.border,
                            borderWidth: isSelected ? 2 : 1,
                          },
                        ]}
                      >
                        {/* Tap left side to DRILL INTO SUBFOLDER */}
                        <TouchableOpacity
                          onPress={() => onOpenSubfolder(folder)}
                          style={styles.folderOpenTouch}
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
                              {folder.is_public ? '🌐 Public' : '🔒 Riêng tư'} • Chạm để mở ›
                            </Text>
                          </View>
                        </TouchableOpacity>

                        {/* Tap right pill to SELECT AS DESTINATION */}
                        <TouchableOpacity
                          onPress={() => onSelectFolder(folder)}
                          style={[
                            styles.selectPill,
                            {
                              backgroundColor: isSelected
                                ? palette.accent
                                : palette.surfaceSecondary,
                              borderColor: isSelected ? palette.accent : palette.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.selectPillText,
                              { color: isSelected ? palette.accentText : palette.text },
                            ]}
                          >
                            {isSelected ? 'Đích ✓' : 'Chọn'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}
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
    gap: 8,
  },
  title: {
    fontSize: 16,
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
  closeBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  scrollContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 40,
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
  boxCard: {
    borderRadius: 16,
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
    paddingVertical: 9,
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
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  primaryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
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
  tabGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  tabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  newFolderToggleBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
  },
  breadcrumbBar: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
  },
  backCrumbBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  backCrumbText: {
    fontSize: 12,
    fontWeight: '700',
  },
  useHereBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  crumbChain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  crumbText: {
    fontSize: 13,
    fontWeight: '700',
  },
  loadingWrap: {
    paddingVertical: 20,
    alignItems: 'center',
    gap: 8,
  },
  emptyBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    alignItems: 'center',
    gap: 6,
  },
  folderRow: {
    borderRadius: 16,
    paddingLeft: 12,
    paddingRight: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  folderOpenTouch: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 2,
  },
  selectPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  selectPillText: {
    fontSize: 12,
    fontWeight: '700',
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
