import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import * as WebBrowser from 'expo-web-browser';

import { DriveAccountSummary, DriveFolderInfo } from '../types';

const STORAGE_ACCOUNTS_KEY = 'anhbaochi.directDriveAccounts.v1';
const STORAGE_IOS_CLIENT_ID_KEY = 'anhbaochi.googleIosClientId.v1';

export const DEFAULT_GOOGLE_IOS_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || ''
).trim();

const DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'openid',
].join(' ');

const SUPPORTED_EXTS = new Set([
  'cr3', 'cr2', 'arw', 'nef', 'dng', 'raf', 'orf', 'rw2', 'pef', 'srw',
  'jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'tif', 'tiff',
]);

interface StoredDirectAccount extends DriveAccountSummary {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
  clientId?: string;
}

function toBase64Url(base64: string): string {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function generateCodeVerifier(): string {
  const bytes = Crypto.getRandomBytes(32);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out + chars[bytes[0] % chars.length] + chars[bytes[1] % chars.length] + chars[bytes[2] % chars.length] +
    chars[bytes[3] % chars.length] + chars[bytes[4] % chars.length] + chars[bytes[5] % chars.length] +
    chars[bytes[6] % chars.length] + chars[bytes[7] % chars.length] + chars[bytes[8] % chars.length] +
    chars[bytes[9] % chars.length] + chars[bytes[10] % chars.length];
}

function buildReversedRedirectUri(iosClientId: string): string {
  const clean = iosClientId.trim();
  const suffix = '.apps.googleusercontent.com';
  const prefix = clean.endsWith(suffix) ? clean.slice(0, -suffix.length) : clean;
  return `com.googleusercontent.apps.${prefix}:/oauth2redirect`;
}

function parseQueryParams(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const qIndex = url.indexOf('?');
  if (qIndex === -1) return out;
  const query = url.slice(qIndex + 1).split('#')[0];
  query.split('&').forEach((pair) => {
    const [k, v] = pair.split('=');
    if (k) out[decodeURIComponent(k)] = decodeURIComponent(v || '');
  });
  return out;
}

export function extractDriveFolderId(urlOrId: string): string {
  const text = urlOrId.trim();
  const patterns = [
    /\/folders\/([a-zA-Z0-9_-]{10,})/,
    /[?&]id=([a-zA-Z0-9_-]{10,})/,
    /^([a-zA-Z0-9_-]{10,})$/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) return m[1];
  }
  throw new Error('Link thư mục Google Drive không hợp lệ (dạng drive.google.com/drive/folders/...).');
}

async function loadStoredAccounts(): Promise<StoredDirectAccount[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveStoredAccounts(accounts: StoredDirectAccount[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_ACCOUNTS_KEY, JSON.stringify(accounts));
}

export async function getSavedGoogleIosClientId(): Promise<string> {
  const saved = (await AsyncStorage.getItem(STORAGE_IOS_CLIENT_ID_KEY))?.trim();
  return saved || DEFAULT_GOOGLE_IOS_CLIENT_ID;
}

export async function saveGoogleIosClientId(clientId: string): Promise<void> {
  await AsyncStorage.setItem(STORAGE_IOS_CLIENT_ID_KEY, clientId.trim());
}

export async function listDirectDriveAccounts(): Promise<DriveAccountSummary[]> {
  const accounts = await loadStoredAccounts();
  return accounts.map(({ id, email, display_name, initials, connected_at }) => ({
    id,
    email,
    display_name,
    initials,
    connected_at,
  }));
}

export async function removeDirectDriveAccount(accountId: string): Promise<void> {
  const accounts = await loadStoredAccounts();
  await saveStoredAccounts(accounts.filter((a) => a.id !== accountId));
}

async function fetchGoogleUserProfile(accessToken: string): Promise<{ email: string; name: string }> {
  const resp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) {
    throw new Error('Token Google không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.');
  }
  const info = await resp.json();
  const email = info.email || '';
  if (!email) {
    throw new Error('Không lấy được địa chỉ Gmail từ tài khoản Google.');
  }
  return { email, name: info.name || email };
}

async function upsertAccount(rec: {
  email: string;
  displayName: string;
  accessToken: string;
  refreshToken?: string;
  expiresInSec?: number;
  clientId?: string;
}): Promise<DriveAccountSummary> {
  const accounts = await loadStoredAccounts();
  const existing = accounts.find((a) => a.email.toLowerCase() === rec.email.toLowerCase());
  const now = Date.now();
  const entry: StoredDirectAccount = {
    id: existing?.id || `gd_${now.toString(36)}`,
    email: rec.email,
    display_name: rec.displayName,
    initials: rec.email.slice(0, 2).toUpperCase(),
    connected_at: new Date(now).toISOString(),
    accessToken: rec.accessToken,
    refreshToken: rec.refreshToken || existing?.refreshToken,
    expiresAt: now + Math.max(300, (rec.expiresInSec || 3500) - 60) * 1000,
    clientId: rec.clientId || existing?.clientId,
  };

  const next = existing
    ? accounts.map((a) => (a.id === existing.id ? entry : a))
    : [entry, ...accounts];
  await saveStoredAccounts(next);

  return {
    id: entry.id,
    email: entry.email,
    display_name: entry.display_name,
    initials: entry.initials,
    connected_at: entry.connected_at,
  };
}

/**
 * Connect a Gmail / Google Drive account directly from iPhone using Google OAuth 2.0 PKCE
 * (no Python server required). Requires a Google iOS OAuth Client ID created for Bundle ID vn.letiendung.anhbaochi.
 */
export async function connectGoogleDriveWithPkce(iosClientId: string): Promise<DriveAccountSummary> {
  const cleanClientId = iosClientId.trim() || DEFAULT_GOOGLE_IOS_CLIENT_ID;
  if (!cleanClientId || !cleanClientId.includes('.apps.googleusercontent.com')) {
    throw new Error('Vui lòng nhập Google iOS Client ID hợp lệ (dạng xxxxx.apps.googleusercontent.com).');
  }
  await saveGoogleIosClientId(cleanClientId);

  const redirectUri = buildReversedRedirectUri(cleanClientId);
  const verifier = generateCodeVerifier();
  const challengeB64 = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    verifier,
    { encoding: Crypto.CryptoEncoding.BASE64 },
  );
  const codeChallenge = toBase64Url(challengeB64);

  const params = new URLSearchParams({
    client_id: cleanClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: DRIVE_SCOPES,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent select_account',
  });

  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);

  if (result.type !== 'success' || !result.url) {
    throw new Error('Bạn đã hủy đăng nhập Google Drive.');
  }

  const returned = parseQueryParams(result.url);
  if (returned.error) {
    throw new Error(`Google từ chối đăng nhập: ${returned.error}`);
  }
  if (!returned.code) {
    throw new Error('Không nhận được mã xác thực từ Google.');
  }

  const tokenBody = new URLSearchParams({
    client_id: cleanClientId,
    code: returned.code,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });

  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString(),
  });
  const tokenJson = await tokenResp.json();
  if (!tokenResp.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || 'Không đổi được OAuth token từ Google.');
  }

  const profile = await fetchGoogleUserProfile(tokenJson.access_token);
  return upsertAccount({
    email: profile.email,
    displayName: profile.name,
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    expiresInSec: Number(tokenJson.expires_in) || 3500,
    clientId: cleanClientId,
  });
}

/**
 * Connect directly using a Google OAuth2 Access Token (e.g. from Google OAuth Playground).
 */
export async function connectGoogleDriveWithAccessToken(accessToken: string): Promise<DriveAccountSummary> {
  const clean = accessToken.trim().replace(/^Bearer\s+/i, '');
  if (!clean) {
    throw new Error('Vui lòng dán Google OAuth Access Token.');
  }
  const profile = await fetchGoogleUserProfile(clean);
  return upsertAccount({
    email: profile.email,
    displayName: profile.name,
    accessToken: clean,
    expiresInSec: 3500,
  });
}

async function getValidAccessToken(accountId: string): Promise<string> {
  const accounts = await loadStoredAccounts();
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) {
    throw new Error('Không tìm thấy tài khoản Google Drive đã lưu.');
  }

  if (Date.now() < acc.expiresAt) {
    return acc.accessToken;
  }

  if (acc.refreshToken && acc.clientId) {
    const body = new URLSearchParams({
      client_id: acc.clientId,
      refresh_token: acc.refreshToken,
      grant_type: 'refresh_token',
    });
    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json = await resp.json();
    if (resp.ok && json.access_token) {
      acc.accessToken = json.access_token;
      acc.expiresAt = Date.now() + Math.max(300, (Number(json.expires_in) || 3500) - 60) * 1000;
      await saveStoredAccounts(accounts);
      return acc.accessToken;
    }
  }

  return acc.accessToken;
}

async function driveFetchJson(accountId: string, url: string, init?: RequestInit): Promise<any> {
  const token = await getValidAccessToken(accountId);
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  if (resp.status === 204) return null;
  const text = await resp.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!resp.ok) {
    const msg = json?.error?.message || `Google Drive API lỗi HTTP ${resp.status}`;
    throw new Error(msg);
  }
  return json;
}

function hasAnyonePermission(perms?: Array<{ type?: string }>): boolean {
  return Boolean(perms && perms.some((p) => p.type === 'anyone'));
}

export async function listDirectDriveFolders(
  accountId: string,
  parentId: string = 'root',
  mode: 'drive' | 'shared' = 'drive',
): Promise<DriveFolderInfo[]> {
  const parts = ["mimeType = 'application/vnd.google-apps.folder'", 'trashed = false'];
  if (mode === 'shared' && parentId === 'root') {
    parts.push('sharedWithMe = true');
  } else {
    const safeParent = parentId.replace(/'/g, "\\'");
    parts.push(`'${safeParent}' in parents`);
  }
  const qs = new URLSearchParams({
    q: parts.join(' and '),
    pageSize: '100',
    orderBy: 'folder,name',
    fields: 'files(id, name, webViewLink, permissions(id, type, role))',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const data = await driveFetchJson(accountId, `https://www.googleapis.com/drive/v3/files?${qs.toString()}`);
  return (data?.files || []).map((f: any) => ({
    id: f.id,
    name: f.name,
    web_view_link: f.webViewLink || `https://drive.google.com/drive/folders/${f.id}`,
    is_public: hasAnyonePermission(f.permissions),
  }));
}

export async function createDirectDriveFolder(
  accountId: string,
  name: string,
  makePublic: boolean,
  parentId?: string,
): Promise<DriveFolderInfo> {
  const body: Record<string, any> = {
    name: name.trim(),
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId && parentId !== 'root') {
    body.parents = [parentId];
  }

  const created = await driveFetchJson(
    accountId,
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink&supportsAllDrives=true',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  if (makePublic) {
    try {
      return await toggleDirectFolderPublic(accountId, created.id, true);
    } catch {
      // Folder was still created successfully even if Workspace restricts public sharing
    }
  }
  return {
    id: created.id,
    name: created.name,
    web_view_link: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
    is_public: false,
  };
}

export async function toggleDirectFolderPublic(
  accountId: string,
  folderId: string,
  isPublic: boolean,
): Promise<DriveFolderInfo> {
  if (isPublic) {
    await driveFetchJson(
      accountId,
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/permissions?supportsAllDrives=true`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'anyone', role: 'reader' }),
      },
    );
  } else {
    const permsData = await driveFetchJson(
      accountId,
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/permissions?fields=permissions(id,type)&supportsAllDrives=true`,
    );
    const anyonePerms = (permsData?.permissions || []).filter((p: any) => p.type === 'anyone');
    for (const p of anyonePerms) {
      await driveFetchJson(
        accountId,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/permissions/${encodeURIComponent(p.id)}?supportsAllDrives=true`,
        { method: 'DELETE' },
      );
    }
  }

  const info = await driveFetchJson(
    accountId,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name,webViewLink,permissions(id,type,role)&supportsAllDrives=true`,
  );
  return {
    id: info.id,
    name: info.name,
    web_view_link: info.webViewLink || `https://drive.google.com/drive/folders/${info.id}`,
    is_public: hasAnyonePermission(info.permissions),
  };
}

/**
 * Resumable binary JPEG upload directly from iPhone to Google Drive (preserves 100% of sRGB ICC & EXIF bytes).
 */
export async function uploadJpgDirectToDrive(
  accountId: string,
  folderId: string,
  localFileUri: string,
  filename: string,
): Promise<{ fileId: string; webViewLink: string }> {
  const token = await getValidAccessToken(accountId);
  const initResp = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'image/jpeg',
      },
      body: JSON.stringify({
        name: filename,
        parents: [folderId],
      }),
    },
  );

  if (!initResp.ok) {
    const errText = await initResp.text();
    throw new Error(`Không khởi tạo được tải lên Drive (HTTP ${initResp.status}): ${errText.slice(0, 120)}`);
  }

  const uploadLocation = initResp.headers.get('location') || initResp.headers.get('Location');
  if (!uploadLocation) {
    throw new Error('Google Drive không trả về địa chỉ phiên tải lên.');
  }

  const uploadRes = await FileSystem.uploadAsync(uploadLocation, localFileUri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'Content-Type': 'image/jpeg' },
  });

  if (uploadRes.status < 200 || uploadRes.status >= 300) {
    throw new Error(`Tải ảnh lên Google Drive thất bại (HTTP ${uploadRes.status}).`);
  }

  const uploaded = JSON.parse(uploadRes.body || '{}');
  const fileId = uploaded.id || '';
  return {
    fileId,
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${fileId}/view`,
  };
}

/**
 * Download supported RAW/HEIC/JPG images from a Google Drive folder directly onto iPhone for on-device processing.
 */
export async function downloadDriveFolderImagesDirect(
  accountId: string,
  folderUrlOrId: string,
): Promise<Array<{ name: string; format: string; localUri: string; sizeBytes?: number }>> {
  const folderId = extractDriveFolderId(folderUrlOrId);
  const qs = new URLSearchParams({
    q: `'${folderId}' in parents and trashed = false`,
    pageSize: '100',
    fields: 'files(id, name, size)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const data = await driveFetchJson(accountId, `https://www.googleapis.com/drive/v3/files?${qs.toString()}`);
  const files = (data?.files || []).filter((f: any) => {
    const ext = (String(f.name || '').split('.').pop() || '').toLowerCase();
    return SUPPORTED_EXTS.has(ext);
  });

  if (!files.length) {
    throw new Error('Không tìm thấy ảnh hợp lệ (RAW/HEIC/JPG/PNG) trong thư mục Google Drive này.');
  }

  const token = await getValidAccessToken(accountId);
  const results: Array<{ name: string; format: string; localUri: string; sizeBytes?: number }> = [];

  for (const f of files) {
    const safeName = String(f.name).replace(/[^a-zA-Z0-9._-]/g, '_');
    const localTarget = `${FileSystem.cacheDirectory}drv_${f.id}_${safeName}`;
    const dlUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media&supportsAllDrives=true`;
    const dl = await FileSystem.downloadAsync(dlUrl, localTarget, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (dl.status >= 200 && dl.status < 300) {
      const ext = (String(f.name).split('.').pop() || 'JPG').toUpperCase();
      results.push({
        name: f.name,
        format: ext,
        localUri: dl.uri,
        sizeBytes: f.size ? Number(f.size) : undefined,
      });
    }
  }

  return results;
}
