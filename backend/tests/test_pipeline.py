from __future__ import annotations

import io
import json
import time
from pathlib import Path

import cv2
import numpy as np
import piexif
from fastapi.testclient import TestClient
from PIL import Image, ImageCms, ImageDraw

from app.config import settings
from app.engine.pipeline import PressPhotoPipeline
from app.models import ProcessingOptions, WatermarkConfig, WatermarkPosition
from app.services.drive_service import extract_drive_folder_id


def _create_tilted_press_photo(path: Path, tilt_deg: float = 2.5) -> None:
    """Create a synthetic tilted press backdrop image with crisp banner text and EXIF."""
    w, h = 1200, 900
    canvas = np.full((h, w, 3), (30, 48, 86), dtype=np.uint8)
    # Horizontal & vertical architectural reference lines
    for y in (120, 260, 740):
        cv2.line(canvas, (40, y), (w - 40, y), (200, 200, 210), 4)
    for x in (100, 1100):
        cv2.line(canvas, (x, 80), (x, 820), (190, 190, 200), 4)

    pil_img = Image.fromarray(canvas, mode="RGB")
    draw = ImageDraw.Draw(pil_img)
    draw.rectangle([160, 140, 1040, 240], fill=(18, 40, 95), outline=(235, 200, 100), width=4)
    draw.text((220, 178), "HOI NGHI BAO CHI TOAN QUOC 2026", fill=(255, 248, 220))

    # Rotate slightly to simulate handheld camera tilt
    rotated = pil_img.rotate(-tilt_deg, resample=Image.Resampling.BICUBIC, fillcolor=(30, 48, 86))

    # Add realistic high-ISO grain noise
    rng = np.random.default_rng(42)
    arr = np.array(rotated, dtype=np.int16)
    noise = rng.integers(-12, 13, size=arr.shape)
    noisy = np.clip(arr + noise, 0, 255).astype(np.uint8)

    exif_bytes = piexif.dump(
        {
            "0th": {
                piexif.ImageIFD.Make: b"Canon",
                piexif.ImageIFD.Model: b"Canon EOS R5",
                piexif.ImageIFD.Orientation: 1,
            },
            "Exif": {},
        }
    )
    Image.fromarray(noisy, mode="RGB").save(path, format="JPEG", quality=92, exif=exif_bytes)


def test_default_processing_options():
    opts = ProcessingOptions()
    assert opts.auto_straighten is True
    assert opts.auto_light is True
    assert opts.color_adjust == 10
    assert opts.denoise_sharpen == 80
    assert opts.skin_smooth == 80
    assert opts.long_edge == 2048
    assert opts.watermark.enabled is False


def test_pipeline_srgb_exif_straighten_and_watermarks(tmp_path: Path):
    src = tmp_path / "press_sample.jpg"
    _create_tilted_press_photo(src, tilt_deg=2.4)

    pipeline = PressPhotoPipeline()

    # 1. Default run (no watermark)
    out_default = tmp_path / "out_default.jpg"
    res = pipeline.process_file(src, out_default, ProcessingOptions())
    assert out_default.exists()
    assert res.output_bytes > 0
    assert abs(res.rotation_applied_deg) > 0.5  # Straightened tilted frame

    with Image.open(out_default) as img:
        assert img.format == "JPEG"
        icc_bytes = img.info.get("icc_profile")
        assert icc_bytes is not None
        desc = (ImageCms.getProfileDescription(ImageCms.ImageCmsProfile(io.BytesIO(icc_bytes))) or "").lower()
        assert "srgb" in desc

        exif_raw = img.info.get("exif")
        assert exif_raw is not None
        exif_dict = piexif.load(exif_raw)
        assert exif_dict["0th"].get(piexif.ImageIFD.Make) == b"Canon"
        assert exif_dict["0th"].get(piexif.ImageIFD.Model) == b"Canon EOS R5"

    # 2. Text Watermark run
    out_text_wm = tmp_path / "out_text_wm.jpg"
    opts_text = ProcessingOptions(
        watermark=WatermarkConfig(enabled=True, type="text", text="Photo@letiendung", position=WatermarkPosition.br, opacity=85)
    )
    pipeline.process_file(src, out_text_wm, opts_text)
    assert out_text_wm.exists()
    assert out_text_wm.read_bytes() != out_default.read_bytes()

    # 3. Image Logo Watermark run
    logo_path = tmp_path / "logo.png"
    logo_img = Image.new("RGBA", (180, 60), (255, 255, 255, 0))
    ImageDraw.Draw(logo_img).rounded_rectangle([4, 4, 176, 56], radius=12, fill=(220, 38, 38, 220))
    logo_img.save(logo_path, format="PNG")

    out_img_wm = tmp_path / "out_img_wm.jpg"
    opts_img = ProcessingOptions(
        watermark=WatermarkConfig(enabled=True, type="image", position=WatermarkPosition.bl, opacity=75)
    )
    pipeline.process_file(src, out_img_wm, opts_img, watermark_image_path=logo_path)
    assert out_img_wm.exists()
    assert out_img_wm.read_bytes() != out_default.read_bytes()


def test_extract_drive_folder_id():
    assert extract_drive_folder_id("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr") == "1AbCdEfGhIjKlMnOpQr"
    assert extract_drive_folder_id("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQr") == "1AbCdEfGhIjKlMnOpQr"


def test_fastapi_endpoints_clean_start_and_upload_job(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    from app.main import app

    client = TestClient(app)

    # Health check & exact defaults
    health = client.get("/api/v1/health")
    assert health.status_code == 200
    body = health.json()
    assert body["app_name"] == "Ảnh Báo Chí - Lê Tiến Dũng"
    assert body["defaults"]["color_adjust"] == 10
    assert body["defaults"]["denoise_sharpen"] == 80
    assert body["defaults"]["skin_smooth"] == 80
    assert body["defaults"]["watermark_enabled"] is False

    # Drive accounts MUST start completely empty
    accts = client.get("/api/v1/drive/accounts")
    assert accts.status_code == 200
    assert accts.json() == []

    # Upload real image batch and wait for completion
    sample_file = tmp_path / "test_upload.jpg"
    _create_tilted_press_photo(sample_file, tilt_deg=1.8)
    with open(sample_file, "rb") as fh:
        resp = client.post(
            "/api/v1/jobs/upload",
            files=[("files", ("test_upload.jpg", fh, "image/jpeg"))],
            data={"options_json": json.dumps({"auto_light": True, "color_adjust": 10, "denoise_sharpen": 80, "skin_smooth": 80})},
        )
    assert resp.status_code == 200
    job_id = resp.json()["id"]

    # Poll until worker finishes
    final_job = None
    for _ in range(50):
        poll = client.get(f"/api/v1/jobs/{job_id}")
        assert poll.status_code == 200
        final_job = poll.json()
        if final_job["status"] in ("completed", "failed", "completed_with_errors"):
            break
        time.sleep(0.1)

    assert final_job is not None
    assert final_job["status"] == "completed"
    assert final_job["completed_items"] == 1

    item = final_job["items"][0]
    assert item["output_filename"] == "test_upload.jpg"
    assert "_sRGB" not in item["output_filename"]
    after_resp = client.get(item["after_url"])
    assert after_resp.status_code == 200
    assert after_resp.headers["content-type"] == "image/jpeg"
    assert len(after_resp.content) > 1000
