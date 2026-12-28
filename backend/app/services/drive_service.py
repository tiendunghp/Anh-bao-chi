from __future__ import annotations

import io
import json
import re
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import Flow
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload, MediaIoBaseDownload

from ..config import settings
from ..engine.raw_loader import SUPPORTED_EXTENSIONS
from ..models import DriveAccountSummary, DriveFolderInfo

DRIVE_SCOPES = [
    "https://www.googleapis.com/auth/drive",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
    "openid",
]


def extract_drive_folder_id(url_or_id: str) -> str:
    """Extract a Google Drive folder ID from a Drive URL or return raw ID."""
    text = url_or_id.strip()
    patterns = [
        r"/folders/([a-zA-Z0-9_-]{10,})",
        r"[?&]id=([a-zA-Z0-9_-]{10,})",
        r"^([a-zA-Z0-9_-]{10,})$",
    ]
    for pattern in patterns:
        match = re.search(pattern, text)
        if match:
            return match.group(1)
    raise ValueError("Link thư mục Google Drive không hợp lệ. Vui lòng dán link dạng drive.google.com/drive/folders/...")


class DriveService:
    """
    Multi-account Google Drive OAuth 2.0 manager.
    Starts completely empty — accounts are only stored when the user completes OAuth sign-in.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._pending_states: dict[str, dict[str, str]] = {}

    def _load_accounts_raw(self) -> dict[str, dict[str, Any]]:
        path = settings.tokens_file
        if not path.exists():
            return {}
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _save_accounts_raw(self, data: dict[str, dict[str, Any]]) -> None:
        settings.tokens_file.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    def is_oauth_configured(self) -> bool:
        return bool(settings.google_client_id and settings.google_client_secret)

    def _client_config(self) -> dict[str, Any]:
        if not self.is_oauth_configured():
            raise RuntimeError(
                "Chưa cấu hình GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET trong file backend/.env."
            )
        return {
            "web": {
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                "token_uri": "https://oauth2.googleapis.com/token",
                "redirect_uris": [settings.google_redirect_uri],
            }
        }

    def create_auth_url(self, mobile_redirect: Optional[str] = None) -> tuple[str, str]:
        flow = Flow.from_client_config(
            self._client_config(),
            scopes=DRIVE_SCOPES,
            redirect_uri=settings.google_redirect_uri,
        )
        state_token = uuid.uuid4().hex
        auth_url, _ = flow.authorization_url(
            access_type="offline",
            include_granted_scopes="true",
            prompt="consent select_account",
            state=state_token,
        )
        with self._lock:
            self._pending_states[state_token] = {
                "mobile_redirect": mobile_redirect or settings.mobile_oauth_redirect,
            }
        return auth_url, state_token

    def complete_oauth_callback(self, code: str, state_token: str) -> tuple[DriveAccountSummary, str]:
        with self._lock:
            pending = self._pending_states.pop(state_token, None)
        mobile_redirect = pending["mobile_redirect"] if pending else settings.mobile_oauth_redirect

        flow = Flow.from_client_config(
            self._client_config(),
            scopes=DRIVE_SCOPES,
            redirect_uri=settings.google_redirect_uri,
        )
        flow.fetch_token(code=code)
        creds = flow.credentials

        oauth2_service = build("oauth2", "v2", credentials=creds, cache_discovery=False)
        user_info = oauth2_service.userinfo().get().execute()
        email = user_info.get("email", "")
        display_name = user_info.get("name") or email
        initials = (email[:2] if email else "GD").upper()

        with self._lock:
            accounts = self._load_accounts_raw()
            # Reuse account_id if same email reconnects
            existing_id = next((aid for aid, rec in accounts.items() if rec.get("email") == email), None)
            account_id = existing_id or f"drv_{uuid.uuid4().hex[:10]}"
            connected_at = datetime.now(timezone.utc).isoformat()
            accounts[account_id] = {
                "id": account_id,
                "email": email,
                "display_name": display_name,
                "initials": initials,
                "connected_at": connected_at,
                "credentials": json.loads(creds.to_json()),
            }
            self._save_accounts_raw(accounts)

        summary = DriveAccountSummary(
            id=account_id,
            email=email,
            display_name=display_name,
            initials=initials,
            connected_at=connected_at,
        )
        return summary, mobile_redirect

    def list_accounts(self) -> list[DriveAccountSummary]:
        with self._lock:
            accounts = self._load_accounts_raw()
        return [
            DriveAccountSummary(
                id=rec["id"],
                email=rec["email"],
                display_name=rec.get("display_name", rec["email"]),
                initials=rec.get("initials", rec["email"][:2].upper()),
                connected_at=rec.get("connected_at", ""),
            )
            for rec in accounts.values()
        ]

    def remove_account(self, account_id: str) -> bool:
        with self._lock:
            accounts = self._load_accounts_raw()
            if account_id not in accounts:
                return False
            del accounts[account_id]
            self._save_accounts_raw(accounts)
            return True

    def _get_credentials(self, account_id: str) -> Credentials:
        with self._lock:
            accounts = self._load_accounts_raw()
            rec = accounts.get(account_id)
            if not rec:
                raise KeyError(f"Không tìm thấy tài khoản Google Drive: {account_id}")
            creds = Credentials.from_authorized_user_info(rec["credentials"], DRIVE_SCOPES)
            if creds.expired and creds.refresh_token:
                creds.refresh(Request())
                rec["credentials"] = json.loads(creds.to_json())
                self._save_accounts_raw(accounts)
            return creds

    def _drive_client(self, account_id: str):
        creds = self._get_credentials(account_id)
        return build("drive", "v3", credentials=creds, cache_discovery=False)

    @staticmethod
    def _is_folder_public(permissions: Optional[list[dict[str, Any]]]) -> bool:
        if not permissions:
            return False
        return any(p.get("type") == "anyone" for p in permissions)

    def list_folders(self, account_id: str, parent_id: Optional[str] = None, query: Optional[str] = None) -> list[DriveFolderInfo]:
        service = self._drive_client(account_id)
        parts = ["mimeType = 'application/vnd.google-apps.folder'", "trashed = false"]
        if parent_id:
            parts.append(f"'{parent_id}' in parents")
        if query:
            safe_q = query.replace("'", "\\'")
            parts.append(f"name contains '{safe_q}'")

        resp = (
            service.files()
            .list(
                q=" and ".join(parts),
                pageSize=50,
                orderBy="modifiedTime desc",
                fields="files(id, name, webViewLink, permissions(id, type, role))",
                supportsAllDrives=True,
                includeItemsFromAllDrives=True,
            )
            .execute()
        )
        return [
            DriveFolderInfo(
                id=f["id"],
                name=f["name"],
                web_view_link=f.get("webViewLink"),
                is_public=self._is_folder_public(f.get("permissions")),
            )
            for f in resp.get("files", [])
        ]

    def create_folder(
        self,
        account_id: str,
        name: str,
        parent_id: Optional[str] = None,
        make_public: bool = False,
    ) -> DriveFolderInfo:
        service = self._drive_client(account_id)
        metadata: dict[str, Any] = {
            "name": name.strip(),
            "mimeType": "application/vnd.google-apps.folder",
        }
        if parent_id:
            metadata["parents"] = [parent_id]

        created = (
            service.files()
            .create(body=metadata, fields="id, name, webViewLink", supportsAllDrives=True)
            .execute()
        )
        folder_id = created["id"]
        is_public = False
        if make_public:
            self.set_folder_public(account_id, folder_id, True)
            is_public = True

        return DriveFolderInfo(
            id=folder_id,
            name=created["name"],
            web_view_link=created.get("webViewLink") or f"https://drive.google.com/drive/folders/{folder_id}",
            is_public=is_public,
        )

    def set_folder_public(self, account_id: str, folder_id: str, is_public: bool) -> DriveFolderInfo:
        service = self._drive_client(account_id)
        if is_public:
            service.permissions().create(
                fileId=folder_id,
                body={"type": "anyone", "role": "reader"},
                supportsAllDrives=True,
            ).execute()
        else:
            perms = (
                service.permissions()
                .list(fileId=folder_id, fields="permissions(id, type)", supportsAllDrives=True)
                .execute()
                .get("permissions", [])
            )
            for perm in perms:
                if perm.get("type") == "anyone":
                    service.permissions().delete(
                        fileId=folder_id,
                        permissionId=perm["id"],
                        supportsAllDrives=True,
                    ).execute()

        info = (
            service.files()
            .get(
                fileId=folder_id,
                fields="id, name, webViewLink, permissions(id, type, role)",
                supportsAllDrives=True,
            )
            .execute()
        )
        return DriveFolderInfo(
            id=info["id"],
            name=info["name"],
            web_view_link=info.get("webViewLink") or f"https://drive.google.com/drive/folders/{folder_id}",
            is_public=self._is_folder_public(info.get("permissions")),
        )

    def download_folder_images(self, account_id: str, folder_url_or_id: str, target_dir: Path) -> list[Path]:
        folder_id = extract_drive_folder_id(folder_url_or_id)
        service = self._drive_client(account_id)
        resp = (
            service.files()
            .list(
                q=f"'{folder_id}' in parents and trashed = false",
                pageSize=200,
                fields="files(id, name, size, mimeType)",
                supportsAllDrives=True,
                includeItemsFromAllDrives=True,
            )
            .execute()
        )
        target_dir.mkdir(parents=True, exist_ok=True)
        downloaded: list[Path] = []
        for f in resp.get("files", []):
            name = f["name"]
            if Path(name).suffix.lower() not in SUPPORTED_EXTENSIONS:
                continue
            dest_path = target_dir / name
            request = service.files().get_media(fileId=f["id"], supportsAllDrives=True)
            with io.FileIO(dest_path, "wb") as fh:
                downloader = MediaIoBaseDownload(fh, request)
                done = False
                while not done:
                    _, done = downloader.next_chunk()
            downloaded.append(dest_path)
        return downloaded

    def upload_jpg(self, account_id: str, folder_id: str, file_path: Path, filename: str) -> tuple[str, str]:
        service = self._drive_client(account_id)
        metadata = {"name": filename, "parents": [folder_id]}
        media = MediaFileUpload(str(file_path), mimetype="image/jpeg", resumable=True)
        uploaded = (
            service.files()
            .create(
                body=metadata,
                media_body=media,
                fields="id, webViewLink",
                supportsAllDrives=True,
            )
            .execute()
        )
        file_id = uploaded["id"]
        web_link = uploaded.get("webViewLink") or f"https://drive.google.com/file/d/{file_id}/view"
        return file_id, web_link


drive_service = DriveService()
