from __future__ import annotations

import io
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import numpy as np
import piexif
from PIL import Image, ImageCms, ImageOps

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
except Exception:  # pragma: no cover - optional runtime guard
    pillow_heif = None

try:
    import rawpy
except Exception:  # pragma: no cover - optional runtime guard
    rawpy = None

RAW_EXTENSIONS = {".cr3", ".cr2", ".arw", ".nef", ".dng", ".raf", ".orf", ".rw2", ".pef", ".srw"}
SUPPORTED_EXTENSIONS = RAW_EXTENSIONS | {".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp", ".tif", ".tiff"}

_SRGB_PROFILE_BYTES: Optional[bytes] = None


def get_srgb_icc_bytes() -> bytes:
    """Return a valid sRGB ICC profile byte payload for embedding in output JPEGs."""
    global _SRGB_PROFILE_BYTES
    if _SRGB_PROFILE_BYTES is None:
        profile = ImageCms.createProfile("sRGB")
        _SRGB_PROFILE_BYTES = ImageCms.ImageCmsProfile(profile).tobytes()
    return _SRGB_PROFILE_BYTES


@dataclass
class LoadedImage:
    rgb: np.ndarray  # uint8 HxWx3 in true sRGB
    source_format: str
    exif_bytes: Optional[bytes]
    had_non_srgb_icc: bool


def _normalize_exif_orientation(exif_bytes: Optional[bytes]) -> Optional[bytes]:
    """Reset EXIF orientation tag to 1 after pixel transposition so viewers do not double-rotate."""
    if not exif_bytes:
        return None
    try:
        exif_dict = piexif.load(exif_bytes)
        if "0th" in exif_dict and piexif.ImageIFD.Orientation in exif_dict["0th"]:
            exif_dict["0th"][piexif.ImageIFD.Orientation] = 1
        # Strip embedded thumbnail to avoid stale pre-processed thumbnails in output JPEG
        exif_dict["thumbnail"] = None
        return piexif.dump(exif_dict)
    except Exception:
        return None


def _convert_pil_to_srgb(img: Image.Image) -> tuple[Image.Image, bool]:
    """Convert a PIL image with any embedded ICC profile (AdobeRGB, Display P3, etc.) to true sRGB."""
    icc_raw = img.info.get("icc_profile")
    rgb_img = img.convert("RGB")
    if not icc_raw:
        return rgb_img, False

    try:
        src_profile = ImageCms.ImageCmsProfile(io.BytesIO(icc_raw))
        desc = (ImageCms.getProfileDescription(src_profile) or "").lower()
        is_already_srgb = "srgb" in desc
        if is_already_srgb:
            return rgb_img, False

        dst_profile = ImageCms.createProfile("sRGB")
        converted = ImageCms.profileToProfile(
            rgb_img,
            src_profile,
            dst_profile,
            renderingIntent=ImageCms.Intent.PERCEPTUAL,
            outputMode="RGB",
        )
        return converted, True
    except Exception:
        return rgb_img, False


def load_image_to_srgb(file_path: Path) -> LoadedImage:
    """Load RAW (CR3/ARW/NEF/DNG), HEIC, or JPG/PNG/TIFF and return uint8 RGB in true sRGB."""
    ext = file_path.suffix.lower()
    source_format = ext.lstrip(".").upper() or "IMG"

    if ext in RAW_EXTENSIONS:
        if rawpy is None:
            raise RuntimeError(f"Thiếu thư viện rawpy/LibRaw để giải mã định dạng RAW ({source_format}).")
        with rawpy.imread(str(file_path)) as raw:
            rgb = raw.postprocess(
                use_camera_wb=True,
                half_size=False,
                no_auto_bright=False,
                output_color=rawpy.ColorSpace.sRGB,
                output_bps=8,
                demosaic_algorithm=rawpy.DemosaicAlgorithm.AHD,
                highlight_mode=rawpy.HighlightMode.Blend,
            )
        return LoadedImage(
            rgb=np.ascontiguousarray(rgb, dtype=np.uint8),
            source_format=source_format,
            exif_bytes=None,
            had_non_srgb_icc=True,
        )

    with Image.open(file_path) as pil_img:
        raw_exif = pil_img.info.get("exif")
        transposed = ImageOps.exif_transpose(pil_img)
        srgb_img, converted = _convert_pil_to_srgb(transposed)
        rgb = np.ascontiguousarray(np.array(srgb_img, dtype=np.uint8))
        clean_exif = _normalize_exif_orientation(raw_exif)

    return LoadedImage(
        rgb=rgb,
        source_format=source_format,
        exif_bytes=clean_exif,
        had_non_srgb_icc=converted,
    )
