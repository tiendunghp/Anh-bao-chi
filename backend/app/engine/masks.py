from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Tuple

import cv2
import numpy as np

Box = Tuple[int, int, int, int]  # (x, y, w, h)


@dataclass
class ProtectionMasks:
    face_boxes: list[Box]
    text_boxes: list[Box]
    skin_mask: np.ndarray           # float32 [0..1] smoothable skin only (eyes/nose/mouth excluded)
    identity_lock_mask: np.ndarray  # float32 [0..1] locked facial features (never altered)
    text_mask: np.ndarray           # float32 [0..1] detected banner/signage text regions


_FACE_CASCADE: cv2.CascadeClassifier | None = None
_EYE_CASCADE: cv2.CascadeClassifier | None = None


def _get_cascades() -> tuple[cv2.CascadeClassifier, cv2.CascadeClassifier]:
    global _FACE_CASCADE, _EYE_CASCADE
    if _FACE_CASCADE is None:
        haar_dir = Path(cv2.data.haarcascades)
        _FACE_CASCADE = cv2.CascadeClassifier(str(haar_dir / "haarcascade_frontalface_default.xml"))
        _EYE_CASCADE = cv2.CascadeClassifier(str(haar_dir / "haarcascade_eye.xml"))
    return _FACE_CASCADE, _EYE_CASCADE


def _detect_skin_color_mask(rgb: np.ndarray) -> np.ndarray:
    """Classic YCrCb + HSV skin-color segmentation (deterministic, fast)."""
    ycrcb = cv2.cvtColor(rgb, cv2.COLOR_RGB2YCrCb)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)

    ycrcb_mask = cv2.inRange(ycrcb, np.array([45, 133, 77], dtype=np.uint8), np.array([245, 175, 127], dtype=np.uint8))
    hsv_mask_1 = cv2.inRange(hsv, np.array([0, 22, 45], dtype=np.uint8), np.array([25, 185, 255], dtype=np.uint8))
    hsv_mask_2 = cv2.inRange(hsv, np.array([165, 22, 45], dtype=np.uint8), np.array([180, 185, 255], dtype=np.uint8))
    hsv_mask = cv2.bitwise_or(hsv_mask_1, hsv_mask_2)

    combined = cv2.bitwise_and(ycrcb_mask, hsv_mask)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    combined = cv2.morphologyEx(combined, cv2.MORPH_OPEN, kernel)
    combined = cv2.morphologyEx(combined, cv2.MORPH_CLOSE, kernel)
    return combined


def _detect_text_regions(rgb: np.ndarray) -> tuple[list[Box], np.ndarray]:
    """
    Deterministic banner/backdrop text region detector using high-contrast horizontal
    stroke gradients and morphological text-line grouping. Protects Vietnamese press banners
    and signage from denoise smearing without generative or heavyweight OCR models.
    """
    h, w = rgb.shape[:2]
    max_dim = 1024
    scale = min(1.0, max_dim / max(h, w))
    small = cv2.resize(rgb, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA) if scale < 1.0 else rgb
    sh, sw = small.shape[:2]

    gray = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)
    # Emphasize vertical strokes of characters using Sobel X + TopHat/BlackHat contrast
    grad_x = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    grad_x = cv2.convertScaleAbs(grad_x)

    _, thresh = cv2.threshold(grad_x, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)

    # Connect adjacent letters horizontally into text-line bands
    kx = max(11, int(sw * 0.022))
    ky = max(3, int(sh * 0.008))
    morph_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (kx, ky))
    connected = cv2.morphologyEx(thresh, cv2.MORPH_CLOSE, morph_kernel)

    # Remove tiny isolated speckle noise
    open_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 3))
    connected = cv2.morphologyEx(connected, cv2.MORPH_OPEN, open_kernel)

    contours, _ = cv2.findContours(connected, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    text_boxes: list[Box] = []
    small_mask = np.zeros((sh, sw), dtype=np.uint8)

    for cnt in contours:
        x, y, bw, bh = cv2.boundingRect(cnt)
        aspect = bw / max(bh, 1)
        area_ratio = (bw * bh) / float(sw * sh)
        if bh < 8 or bw < 24:
            continue
        if aspect < 1.8 or bh > sh * 0.22:
            continue
        if area_ratio < 0.0005 or area_ratio > 0.28:
            continue

        # Verify stroke density inside box (text has moderate-high edge density, not solid blocks)
        roi_edge = thresh[y : y + bh, x : x + bw]
        density = float(np.count_nonzero(roi_edge)) / float(bw * bh)
        if 0.10 <= density <= 0.78:
            cv2.rectangle(small_mask, (x, y), (x + bw, y + bh), 255, -1)
            inv = 1.0 / scale
            text_boxes.append((int(x * inv), int(y * inv), int(bw * inv), int(bh * inv)))

    if scale < 1.0:
        full_mask = cv2.resize(small_mask, (w, h), interpolation=cv2.INTER_LINEAR)
    else:
        full_mask = small_mask

    if np.any(full_mask):
        full_mask = cv2.GaussianBlur(full_mask, (9, 9), 0)

    return text_boxes, (full_mask.astype(np.float32) / 255.0)


def build_protection_masks(rgb: np.ndarray) -> ProtectionMasks:
    """Build deterministic face-identity lock, smoothable skin, and text protection masks."""
    h, w = rgb.shape[:2]
    face_cascade, eye_cascade = _get_cascades()

    max_dim = 1024
    scale = min(1.0, max_dim / max(h, w))
    small = cv2.resize(rgb, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA) if scale < 1.0 else rgb
    gray_small = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)
    gray_small = cv2.equalizeHist(gray_small)

    raw_faces = face_cascade.detectMultiScale(
        gray_small,
        scaleFactor=1.12,
        minNeighbors=5,
        minSize=(max(28, int(min(small.shape[:2]) * 0.04)), max(28, int(min(small.shape[:2]) * 0.04))),
    )

    inv = 1.0 / scale
    face_boxes: list[Box] = []
    face_region_mask = np.zeros((h, w), dtype=np.uint8)
    identity_lock = np.zeros((h, w), dtype=np.uint8)

    for fx_s, fy_s, fw_s, fh_s in raw_faces:
        fx, fy, fw, fh = int(fx_s * inv), int(fy_s * inv), int(fw_s * inv), int(fh_s * inv)
        face_boxes.append((fx, fy, fw, fh))

        # Face + upper neck oval eligible for gentle skin smoothing
        center = (fx + fw // 2, fy + int(fh * 0.54))
        axes = (int(fw * 0.48), int(fh * 0.62))
        cv2.ellipse(face_region_mask, center, axes, 0, 0, 360, 255, -1)

        # Lock eyes, eyebrows, nose bridge, and mouth strictly so facial identity never changes
        # 1. Anatomical eye & eyebrow band
        eye_y1 = fy + int(fh * 0.20)
        eye_y2 = fy + int(fh * 0.47)
        cv2.rectangle(identity_lock, (fx + int(fw * 0.10), eye_y1), (fx + int(fw * 0.90), eye_y2), 255, -1)

        # 2. Nose & mouth vertical central lock
        cv2.rectangle(
            identity_lock,
            (fx + int(fw * 0.34), fy + int(fh * 0.42)),
            (fx + int(fw * 0.66), fy + int(fh * 0.68)),
            255,
            -1,
        )
        cv2.ellipse(
            identity_lock,
            (fx + fw // 2, fy + int(fh * 0.77)),
            (int(fw * 0.27), int(fh * 0.12)),
            0,
            0,
            360,
            255,
            -1,
        )

        # 3. Any explicitly detected eye boxes inside the face ROI
        roi_gray = gray_small[fy_s : fy_s + fh_s // 2, fx_s : fx_s + fw_s]
        eyes = eye_cascade.detectMultiScale(roi_gray, scaleFactor=1.1, minNeighbors=4)
        for ex_s, ey_s, ew_s, eh_s in eyes:
            ex, ey = fx + int(ex_s * inv), fy + int(ey_s * inv)
            ew, eh = int(ew_s * inv), int(eh_s * inv)
            cv2.rectangle(identity_lock, (ex - 4, ey - 4), (ex + ew + 4, ey + eh + 4), 255, -1)

    # Combine detected face region with skin-tone mask, then subtract identity lock
    skin_color = _detect_skin_color_mask(rgb)
    if face_boxes:
        smoothable_skin = cv2.bitwise_and(skin_color, face_region_mask)
    else:
        # If no frontal face box (e.g. side profile), allow gentle skin mask outside text
        smoothable_skin = skin_color

    text_boxes, text_mask_f = _detect_text_regions(rgb)
    text_mask_u8 = (text_mask_f > 0.2).astype(np.uint8) * 255

    # Strictly exclude locked facial features and text regions from skin smoothing
    excluded = cv2.bitwise_or(identity_lock, text_mask_u8)
    smoothable_skin = cv2.bitwise_and(smoothable_skin, cv2.bitwise_not(excluded))

    # Feather masks for seamless, artifact-free transitions
    blur_k = max(11, (min(h, w) // 80) | 1)
    skin_mask_f = cv2.GaussianBlur(smoothable_skin, (blur_k, blur_k), 0).astype(np.float32) / 255.0
    identity_lock_f = cv2.GaussianBlur(identity_lock, (blur_k, blur_k), 0).astype(np.float32) / 255.0

    # Ensure identity lock suppresses skin mask cleanly
    skin_mask_f = np.clip(skin_mask_f * (1.0 - identity_lock_f), 0.0, 1.0)

    return ProtectionMasks(
        face_boxes=face_boxes,
        text_boxes=text_boxes,
        skin_mask=skin_mask_f,
        identity_lock_mask=identity_lock_f,
        text_mask=text_mask_f,
    )
