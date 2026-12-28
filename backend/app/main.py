from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Optional
from urllib.parse import urlencode

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse

from .config import settings
from .engine.raw_loader import SUPPORTED_EXTENSIONS
from .models import (
    BatchJob,
    CreateFolderRequest,
    DriveAccountSummary,
    DriveDestination,
    DriveFolderInfo,
    DriveLinkJobRequest,
    ProcessingOptions,
    TogglePublicRequest,
)
from .services import drive_service, job_queue_service

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="API xử lý hàng loạt ảnh báo chí (RAW CR3/ARW/NEF, HEIC, JPG → JPG sRGB) bảo toàn khuôn mặt & chữ viết, đồng bộ Google Drive đa tài khoản.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/v1/health")
def health_check():
    return {
        "status": "ok",
        "app_name": settings.app_name,
        "google_oauth_configured": drive_service.is_oauth_configured(),
        "defaults": {
            "color_adjust": settings.default_color_adjust,
            "denoise_sharpen": settings.default_denoise_sharpen,
            "skin_smooth": settings.default_skin_smooth,
            "watermark_enabled": False,
            "long_edge": settings.default_long_edge,
            "jpeg_quality": settings.default_jpeg_quality,
            "icc_profile": "sRGB IEC61966-2.1",
        },
    }


# ============================================================
# WATERMARK LOGO UPLOAD (OPTIONAL IMAGE WATERMARK)
# ============================================================
@app.post("/api/v1/watermarks/image")
async def upload_watermark_image(file: UploadFile = File(...)):
    ext = Path(file.filename or "logo.png").suffix.lower() or ".png"
    if ext not in {".png", ".webp", ".jpg", ".jpeg"}:
        raise HTTPException(status_code=400, detail="Chỉ hỗ trợ ảnh logo định dạng PNG, WEBP hoặc JPG.")
    image_id = f"wm_{uuid.uuid4().hex[:10]}"
    dest = settings.watermarks_dir / f"{image_id}{ext}"
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="File ảnh Watermark rỗng.")
    dest.write_bytes(content)
    return {"image_id": image_id, "filename": file.filename}


# ============================================================
# MULTI-ACCOUNT GOOGLE DRIVE OAUTH & PUBLIC FOLDERS
# ============================================================
@app.get("/api/v1/drive/accounts", response_model=list[DriveAccountSummary])
def list_drive_accounts():
    return drive_service.list_accounts()


@app.get("/api/v1/drive/auth-url")
def get_drive_auth_url(mobile_redirect: Optional[str] = Query(default=None)):
    try:
        auth_url, state_token = drive_service.create_auth_url(mobile_redirect=mobile_redirect)
        return {"auth_url": auth_url, "state": state_token}
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/v1/drive/oauth/callback")
def drive_oauth_callback(code: str = Query(...), state: str = Query(...)):
    try:
        summary, mobile_redirect = drive_service.complete_oauth_callback(code=code, state_token=state)
        qs = urlencode({"account_id": summary.id, "email": summary.email})
        return RedirectResponse(url=f"{mobile_redirect}?{qs}")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Lỗi xác thực Google Drive: {exc}") from exc


@app.delete("/api/v1/drive/accounts/{account_id}")
def remove_drive_account(account_id: str):
    if not drive_service.remove_account(account_id):
        raise HTTPException(status_code=404, detail="Không tìm thấy tài khoản Google Drive.")
    return {"deleted": True, "account_id": account_id}


@app.get("/api/v1/drive/accounts/{account_id}/folders", response_model=list[DriveFolderInfo])
def list_account_folders(
    account_id: str,
    parent_id: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
):
    try:
        return drive_service.list_folders(account_id=account_id, parent_id=parent_id, query=q)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Không thể đọc thư mục Drive: {exc}") from exc


@app.post("/api/v1/drive/accounts/{account_id}/folders", response_model=DriveFolderInfo)
def create_account_folder(account_id: str, req: CreateFolderRequest):
    try:
        return drive_service.create_folder(
            account_id=account_id,
            name=req.name,
            parent_id=req.parent_id,
            make_public=req.make_public,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Không thể tạo thư mục Drive: {exc}") from exc


@app.patch("/api/v1/drive/accounts/{account_id}/folders/{folder_id}/public", response_model=DriveFolderInfo)
def toggle_folder_public(account_id: str, folder_id: str, req: TogglePublicRequest):
    try:
        return drive_service.set_folder_public(account_id=account_id, folder_id=folder_id, is_public=req.is_public)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Không thể cập nhật quyền Public: {exc}") from exc


# ============================================================
# BATCH PHOTO PROCESSING JOBS
# ============================================================
@app.get("/api/v1/jobs", response_model=list[BatchJob])
def list_jobs():
    return job_queue_service.list_jobs()


@app.get("/api/v1/jobs/{job_id}", response_model=BatchJob)
def get_job(job_id: str):
    job = job_queue_service.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Không tìm thấy hàng đợi xử lý.")
    return job


@app.post("/api/v1/jobs/upload", response_model=BatchJob)
async def create_upload_job(
    files: list[UploadFile] = File(...),
    options_json: str = Form(default="{}"),
    destination_json: Optional[str] = Form(default=None),
):
    if not files:
        raise HTTPException(status_code=400, detail="Chưa chọn ảnh nào để xử lý.")

    try:
        options = ProcessingOptions.model_validate(json.loads(options_json))
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Cấu hình xử lý không hợp lệ: {exc}") from exc

    destination: Optional[DriveDestination] = None
    if destination_json:
        try:
            destination = DriveDestination.model_validate(json.loads(destination_json))
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Cấu hình đích Drive không hợp lệ: {exc}") from exc

    staging_id = f"stg_{uuid.uuid4().hex[:8]}"
    staging_dir = settings.uploads_dir / staging_id
    staging_dir.mkdir(parents=True, exist_ok=True)

    saved_files: list[tuple[str, Path]] = []
    for f in files:
        fname = Path(f.filename or "photo.jpg").name
        ext = Path(fname).suffix.lower()
        if ext not in SUPPORTED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Định dạng không được hỗ trợ ({fname}). Hỗ trợ: RAW (CR3/ARW/NEF/DNG), HEIC, JPG, PNG.",
            )
        dest = staging_dir / f"{uuid.uuid4().hex[:6]}_{fname}"
        dest.write_bytes(await f.read())
        saved_files.append((fname, dest))

    return job_queue_service.create_upload_job(saved_files=saved_files, options=options, destination=destination)


@app.post("/api/v1/jobs/drive-folder", response_model=BatchJob)
def create_drive_folder_job(req: DriveLinkJobRequest):
    return job_queue_service.create_drive_folder_job(
        source_drive_url=req.source_drive_url,
        source_account_id=req.source_account_id,
        options=req.options,
        destination=req.destination,
    )


@app.get("/api/v1/jobs/{job_id}/items/{item_id}/before")
def get_item_before(job_id: str, item_id: str):
    before_path, _ = job_queue_service.get_item_paths(job_id, item_id)
    if not before_path or not before_path.exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy ảnh gốc.")
    return FileResponse(before_path)


@app.get("/api/v1/jobs/{job_id}/items/{item_id}/after")
def get_item_after(job_id: str, item_id: str):
    _, after_path = job_queue_service.get_item_paths(job_id, item_id)
    if not after_path or not after_path.exists():
        raise HTTPException(status_code=404, detail="Ảnh sau xử lý chưa sẵn sàng.")
    return FileResponse(after_path, media_type="image/jpeg", filename=after_path.name)
