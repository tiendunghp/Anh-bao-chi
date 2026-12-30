from __future__ import annotations

import math
from typing import Sequence

import cv2
import numpy as np

from .masks import Box, ProtectionMasks


def _weighted_median(values: np.ndarray, weights: np.ndarray) -> float:
    order = np.argsort(values)
    values = values[order]
    weights = weights[order]
    cum_w = np.cumsum(weights)
    cutoff = 0.5 * cum_w[-1]
    idx = int(np.searchsorted(cum_w, cutoff))
    return float(values[min(idx, len(values) - 1)])


def estimate_tilt_angle(rgb: np.ndarray, max_deg: float = 5.0) -> float:
    """
    Estimate horizon/architectural tilt angle using near-horizontal and near-vertical
    Hough lines only (rejecting diagonal microphone stands, rows, and stage beams).
    Returns the clockwise-correction angle in degrees to pass to cv2.getRotationMatrix2D.
    """
    h, w = rgb.shape[:2]
    max_dim = 1000
    scale = min(1.0, max_dim / max(h, w))
    small = cv2.resize(rgb, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA) if scale < 1.0 else rgb

    gray = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blurred, 50, 150, apertureSize=3)

    min_line_len = max(45, int(min(small.shape[:2]) * 0.11))
    lines = cv2.HoughLinesP(edges, 1, np.pi / 360.0, threshold=65, minLineLength=min_line_len, maxLineGap=14)
    if lines is None or len(lines) == 0:
        return 0.0

    angles: list[float] = []
    weights: list[float] = []

    for line in lines[:, 0, :]:
        x1, y1, x2, y2 = line
        dx = float(x2 - x1)
        dy = float(y2 - y1)
        length = math.hypot(dx, dy)
        if length < min_line_len:
            continue

        deg = math.degrees(math.atan2(dy, dx))
        # Normalize to [-90, 90]
        if deg > 90.0:
            deg -= 180.0
        elif deg < -90.0:
            deg += 180.0

        # Near-horizontal lines
        if abs(deg) <= max_deg + 0.5:
            angles.append(deg)
            weights.append(length)
        # Near-vertical lines (walls, pillars, backdrop edges)
        elif abs(abs(deg) - 90.0) <= max_deg + 0.5:
            v_err = deg - 90.0 if deg > 0 else deg + 90.0
            angles.append(v_err)
            weights.append(length * 0.9)

    if len(angles) < 2:
        return 0.0

    median_deg = _weighted_median(np.array(angles, dtype=np.float64), np.array(weights, dtype=np.float64))
    if abs(median_deg) < 0.25:
        return 0.0

    return float(max(-max_deg, min(max_deg, median_deg)))


def _largest_rotated_rect(w: int, h: int, angle_rad: float) -> tuple[int, int]:
    """Compute the largest inscribed axis-aligned rectangle inside a rotated w x h image."""
    angle_rad = abs(angle_rad)
    if angle_rad < 1e-6:
        return w, h

    width_is_longer = w >= h
    side_long, side_short = (w, h) if width_is_longer else (h, w)
    sin_a, cos_a = math.sin(angle_rad), math.cos(angle_rad)

    if side_short <= 2.0 * sin_a * cos_a * side_long:
        x = 0.5 * side_short
        wr, hr = (x / sin_a, x / cos_a) if width_is_longer else (x / cos_a, x / sin_a)
    else:
        cos_2a = cos_a * cos_a - sin_a * sin_a
        wr = (w * cos_a - h * sin_a) / cos_2a
        hr = (h * cos_a - w * sin_a) / cos_2a

    return max(1, int(math.floor(wr))), max(1, int(math.floor(hr)))


def _boxes_safe_after_crop(
    boxes: Sequence[Box],
    mat: np.ndarray,
    crop_x1: int,
    crop_y1: int,
    crop_x2: int,
    crop_y2: int,
) -> bool:
    """Return True if all face/text boxes remain safely inside the post-rotation crop."""
    for x, y, bw, bh in boxes:
        corners = np.array(
            [[x, y, 1.0], [x + bw, y, 1.0], [x, y + bh, 1.0], [x + bw, y + bh, 1.0]],
            dtype=np.float64,
        )
        transformed = (mat @ corners.T).T
        min_x, max_x = transformed[:, 0].min(), transformed[:, 0].max()
        min_y, max_y = transformed[:, 1].min(), transformed[:, 1].max()
        # Allow a tiny 4px tolerance on box edges, never clip faces or banner text
        if min_x < crop_x1 - 4 or max_x > crop_x2 + 4 or min_y < crop_y1 - 4 or max_y > crop_y2 + 4:
            return False
    return True


def safe_auto_straighten(
    rgb: np.ndarray,
    masks: ProtectionMasks,
    max_deg: float = 4.8,
) -> tuple[np.ndarray, ProtectionMasks, float]:
    """
    Straighten image & masks deterministically while guaranteeing zero clipping
    of detected face boxes or press banner text boxes.
    """
    deg = estimate_tilt_angle(rgb, max_deg=max_deg)
    if abs(deg) < 0.25:
        return rgb, masks, 0.0

    h, w = rgb.shape[:2]
    center = (w / 2.0, h / 2.0)
    protected_boxes = list(masks.face_boxes) + list(masks.text_boxes)

    # Try full estimated angle, backing off smoothly if crop would touch any face or text
    chosen_deg = 0.0
    chosen_mat = None
    chosen_crop = (0, 0, w, h)

    for factor in (1.0, 0.75, 0.5, 0.25):
        cand_deg = deg * factor
        if abs(cand_deg) < 0.25:
            break
        mat = cv2.getRotationMatrix2D(center, cand_deg, 1.0)
        cw, ch = _largest_rotated_rect(w, h, math.radians(cand_deg))
        x1 = (w - cw) // 2
        y1 = (h - ch) // 2
        x2 = x1 + cw
        y2 = y1 + ch
        if _boxes_safe_after_crop(protected_boxes, mat, x1, y1, x2, y2):
            chosen_deg = cand_deg
            chosen_mat = mat
            chosen_crop = (x1, y1, x2, y2)
            break

    if chosen_mat is None or abs(chosen_deg) < 0.25:
        return rgb, masks, 0.0

    x1, y1, x2, y2 = chosen_crop
    rot_rgb = cv2.warpAffine(rgb, chosen_mat, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT_101)
    rot_rgb = np.ascontiguousarray(rot_rgb[y1:y2, x1:x2])

    rot_skin = cv2.warpAffine(masks.skin_mask, chosen_mat, (w, h), flags=cv2.INTER_LINEAR)[y1:y2, x1:x2]
    rot_lock = cv2.warpAffine(masks.identity_lock_mask, chosen_mat, (w, h), flags=cv2.INTER_LINEAR)[y1:y2, x1:x2]
    rot_text = cv2.warpAffine(masks.text_mask, chosen_mat, (w, h), flags=cv2.INTER_LINEAR)[y1:y2, x1:x2]

    new_masks = ProtectionMasks(
        face_boxes=masks.face_boxes,
        text_boxes=masks.text_boxes,
        skin_mask=np.ascontiguousarray(rot_skin, dtype=np.float32),
        identity_lock_mask=np.ascontiguousarray(rot_lock, dtype=np.float32),
        text_mask=np.ascontiguousarray(rot_text, dtype=np.float32),
    )
    return rot_rgb, new_masks, round(chosen_deg, 2)
