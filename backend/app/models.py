from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Literal, Optional

from pydantic import BaseModel, Field


class PresetName(str, Enum):
    standard = "standard"
    lowlight = "lowlight"
    portrait = "portrait"


class WatermarkPosition(str, Enum):
    br = "br"
    bl = "bl"
    tr = "tr"
    tl = "tl"


class WatermarkConfig(BaseModel):
    enabled: bool = False
    type: Literal["text", "image"] = "text"
    text: str = ""
    image_id: Optional[str] = None
    position: WatermarkPosition = WatermarkPosition.br
    opacity: int = Field(default=80, ge=20, le=100)


class ProcessingOptions(BaseModel):
    preset: PresetName = PresetName.standard
    auto_straighten: bool = True
    auto_light: bool = True
    color_adjust: int = Field(default=10, ge=0, le=100, description="Điều chỉnh màu sắc (0-100%, mặc định 10%)")
    denoise_sharpen: int = Field(default=80, ge=0, le=100, description="Khử nhiễu & làm nét (0-100%, mặc định 80%)")
    skin_smooth: int = Field(default=80, ge=0, le=100, description="Mịn da trắng hồng kiểu Canon (0-100%, mặc định 80%)")
    long_edge: Optional[int] = Field(default=2048, description="Cạnh dài tối đa px; None để giữ nguyên kích thước gốc")
    jpeg_quality: int = Field(default=88, ge=70, le=98)
    preserve_exif: bool = True
    file_prefix: str = ""
    rename_base: str = ""
    watermark: WatermarkConfig = Field(default_factory=WatermarkConfig)


class DriveDestination(BaseModel):
    account_id: str
    folder_id: str
    make_public: bool = False


class DriveAccountSummary(BaseModel):
    id: str
    email: str
    display_name: str
    initials: str
    connected_at: str


class DriveFolderInfo(BaseModel):
    id: str
    name: str
    web_view_link: Optional[str] = None
    is_public: bool = False


class CreateFolderRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    parent_id: Optional[str] = None
    make_public: bool = False


class TogglePublicRequest(BaseModel):
    is_public: bool


class JobItemStatus(str, Enum):
    queued = "queued"
    processing = "processing"
    done = "done"
    failed = "failed"


class JobItem(BaseModel):
    id: str
    original_filename: str
    source_format: str
    input_bytes: int = 0
    status: JobItemStatus = JobItemStatus.queued
    step_label: str = "Đang chờ"
    progress: int = 0
    output_filename: Optional[str] = None
    output_bytes: Optional[int] = None
    rotation_applied_deg: float = 0.0
    faces_locked: int = 0
    text_regions_locked: int = 0
    icc_profile: str = "sRGB IEC61966-2.1"
    before_url: Optional[str] = None
    after_url: Optional[str] = None
    drive_file_id: Optional[str] = None
    drive_web_link: Optional[str] = None
    error: Optional[str] = None


class BatchJob(BaseModel):
    id: str
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    source_type: Literal["upload", "drive_folder"]
    source_drive_url: Optional[str] = None
    options: ProcessingOptions
    destination: Optional[DriveDestination] = None
    destination_folder_link: Optional[str] = None
    status: Literal["queued", "processing", "completed", "completed_with_errors", "failed"] = "queued"
    total_items: int = 0
    completed_items: int = 0
    failed_items: int = 0
    items: list[JobItem] = Field(default_factory=list)
    error: Optional[str] = None


class DriveLinkJobRequest(BaseModel):
    source_drive_url: str
    source_account_id: Optional[str] = None
    options: ProcessingOptions = Field(default_factory=ProcessingOptions)
    destination: Optional[DriveDestination] = None
