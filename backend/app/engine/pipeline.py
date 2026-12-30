from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from ..models import PresetName, ProcessingOptions, WatermarkPosition
from .masks import ProtectionMasks, build_protection_masks
from .raw_loader import get_srgb_icc_bytes, load_image_to_srgb
from .straighten import safe_auto_straighten


@dataclass
class PipelineResult:
    output_path: Path
    source_format: str
    output_bytes: int
    rotation_applied_deg: float
    faces_locked: int
    text_regions_locked: int
    width: int
    height: int


def _gentle_auto_white_balance(rgb: np.ndarray, strength: float = 0.35) -> np.ndarray:
    """Subtle Gray-World white balance blended gently to preserve authentic press lighting."""
    img_f = rgb.astype(np.float32)
    means = img_f.mean(axis=(0, 1))
    gray_mean = float(means.mean())
    if gray_mean < 1.0:
        return rgb

    gains = gray_mean / np.maximum(means, 1.0)
    # Clamp per-channel gain so stage spotlights never shift colors unnaturally
    gains = np.clip(gains, 0.85, 1.18)
    blended_gains = 1.0 + strength * (gains - 1.0)
    balanced = np.clip(img_f * blended_gains[None, None, :], 0, 255).astype(np.uint8)
    return balanced


def _recover_light_and_contrast(rgb: np.ndarray, preset: PresetName) -> np.ndarray:
    """
    Balanced Auto-Light (Shadows ↑, Highlights ↓) in LAB luminance space:
    lifts dark shadow regions cleanly while pulling back blown bright highlights.
    """
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
    l_chan, a_chan, b_chan = cv2.split(lab)

    if preset == PresetName.lowlight:
        clip_limit = 2.4
        shadow_lift = 0.28
        highlight_pull = 0.14
        blend = 0.72
    elif preset == PresetName.portrait:
        clip_limit = 1.6
        shadow_lift = 0.18
        highlight_pull = 0.12
        blend = 0.56
    else:  # standard
        clip_limit = 2.0
        shadow_lift = 0.22
        highlight_pull = 0.16
        blend = 0.65

    clahe = cv2.createCLAHE(clipLimit=clip_limit, tileGridSize=(8, 8))
    l_clahe = clahe.apply(l_chan)
    l_mix = cv2.addWeighted(l_chan, 1.0 - blend, l_clahe, blend, 0).astype(np.float32) / 255.0

    # Shadows ↑ (smooth lift on dark regions, tapers to 0 in highlights)
    l_balanced = l_mix + shadow_lift * ((1.0 - l_mix) ** 2.1) * (l_mix * 2.5)
    # Highlights ↓ (smooth compression on overly bright/blown regions > 0.68)
    over_hi = np.clip((l_balanced - 0.68) / 0.32, 0.0, 1.0)
    l_balanced = l_balanced - highlight_pull * (over_hi ** 1.6) * 0.45

    l_out = np.clip(l_balanced, 0.0, 1.0)
    l_u8 = np.clip(l_out * 255.0, 0, 255).astype(np.uint8)

    merged = cv2.merge([l_u8, a_chan, b_chan])
    return cv2.cvtColor(merged, cv2.COLOR_LAB2RGB)


def _apply_vibrance_color_boost(rgb: np.ndarray, color_adjust: int, skin_mask: np.ndarray) -> np.ndarray:
    """
    Selective Vibrance (0-100%, default 10%): boosts richness in clothing, flags, and backdrops
    while dampening saturation gain on skin tones so portraits remain natural and journalistic.
    """
    if color_adjust <= 0:
        return rgb

    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV).astype(np.float32)
    h, s, v = cv2.split(hsv)
    s_norm = s / 255.0

    strength = (color_adjust / 100.0) * 0.55
    vibrance_gain = 1.0 + strength * (1.0 - 0.65 * s_norm)

    skin_damp = 1.0 - 0.65 * skin_mask
    effective_gain = 1.0 + (vibrance_gain - 1.0) * skin_damp

    s_new = np.clip(s * effective_gain, 0, 255)
    merged = cv2.merge([h, s_new, v]).astype(np.uint8)
    return cv2.cvtColor(merged, cv2.COLOR_HSV2RGB)


def _denoise_and_selective_sharpen(
    rgb: np.ndarray,
    denoise_sharpen: int,
    masks: ProtectionMasks,
) -> np.ndarray:
    """
    Edge-preserving denoise + halo-free selective sharpening (default 80%).
    Strictly skips heavy denoising over detected banner text and locked facial features (eyes/mouth).
    """
    if denoise_sharpen <= 0:
        return rgb

    level = denoise_sharpen / 100.0
    sigma_color = 12.0 + level * 36.0
    sigma_space = 4.0 + level * 6.0
    denoised = cv2.bilateralFilter(rgb, d=7, sigmaColor=sigma_color, sigmaSpace=sigma_space)

    protect = np.clip(np.maximum(masks.text_mask, masks.identity_lock_mask), 0.0, 1.0)[..., None]
    blend_denoise = (0.30 + 0.65 * level) * (1.0 - protect)
    base = np.clip(rgb.astype(np.float32) * (1.0 - blend_denoise) + denoised.astype(np.float32) * blend_denoise, 0, 255)

    gaussian = cv2.GaussianBlur(base, (0, 0), sigmaX=1.1)
    detail = np.clip(base - gaussian, -28.0, 28.0)

    sharp_amount = (0.28 + 0.55 * level) * (1.0 + 0.30 * protect - 0.45 * masks.skin_mask[..., None])
    sharpened = np.clip(base + detail * sharp_amount, 0, 255).astype(np.uint8)
    return sharpened


def _frequency_separation_skin_smooth(
    rgb: np.ndarray,
    skin_smooth: int,
    masks: ProtectionMasks,
) -> np.ndarray:
    """
    Canon-style bright, rosy, smooth skin ("Mịn da", default 80%) using Frequency Separation
    inside skin_mask while strictly locking eyes/eyebrows/nose/mouth via identity_lock_mask.
    """
    if skin_smooth <= 0 or not np.any(masks.skin_mask > 0.02):
        return rgb

    level = skin_smooth / 100.0
    strength = level * 0.68
    img_f = rgb.astype(np.float32)

    low_freq = cv2.GaussianBlur(img_f, (0, 0), sigmaX=5.8)
    high_freq = img_f - low_freq

    low_smoothed = cv2.bilateralFilter(low_freq.astype(np.uint8), d=9, sigmaColor=32, sigmaSpace=15).astype(np.float32)

    # Canon rosy-fair skin tone calibration in RGB (brighter fair luminance + clean subtle pink warmth)
    r_gain = 1.0 + 0.055 * level
    g_gain = 1.0 + 0.026 * level
    b_gain = 1.0 + 0.036 * level
    bias = np.array([5.8 * level, 4.4 * level, 4.8 * level], dtype=np.float32)
    gains = np.array([r_gain, g_gain, b_gain], dtype=np.float32)
    canon_tone = np.clip(low_smoothed * gains[None, None, :] + bias[None, None, :], 0, 255)

    texture_retention = 0.68 - 0.14 * level
    reconstructed = np.clip(canon_tone + high_freq * texture_retention, 0, 255)

    alpha = np.clip(masks.skin_mask * (1.0 - masks.identity_lock_mask) * strength, 0.0, 0.72)[..., None]
    out = np.clip(img_f * (1.0 - alpha) + reconstructed * alpha, 0, 255).astype(np.uint8)
    return out


def _load_unicode_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def _apply_watermark(
    pil_img: Image.Image,
    options: ProcessingOptions,
    watermark_image_path: Optional[Path] = None,
) -> Image.Image:
    """Apply optional Text OR Image Logo watermark at chosen corner with opacity."""
    wm = options.watermark
    if not wm.enabled:
        return pil_img

    w, h = pil_img.size
    pad = max(16, int(min(w, h) * 0.025))
    alpha_scale = wm.opacity / 100.0
    base = pil_img.convert("RGBA")

    if wm.type == "image" and watermark_image_path and watermark_image_path.exists():
        with Image.open(watermark_image_path) as logo_raw:
            logo = logo_raw.convert("RGBA")
            target_w = max(96, int(w * 0.18))
            ratio = target_w / max(logo.width, 1)
            target_h = max(24, int(logo.height * ratio))
            logo = logo.resize((target_w, target_h), Image.Resampling.LANCZOS)

            # Scale alpha channel by configured opacity
            r, g, b, a = logo.split()
            a = a.point(lambda p: int(p * alpha_scale))
            logo = Image.merge("RGBA", (r, g, b, a))

            x, y = _corner_coords(w, h, target_w, target_h, pad, wm.position)
            overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
            overlay.paste(logo, (x, y), logo)
            return Image.alpha_composite(base, overlay).convert("RGB")

    if wm.type == "text" and wm.text.strip():
        text = wm.text.strip()
        font_size = max(18, int(w * 0.022))
        font = _load_unicode_font(font_size)
        overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay)
        bbox = draw.textbbox((0, 0), text, font=font)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        box_pad_x = max(12, int(font_size * 0.6))
        box_pad_y = max(6, int(font_size * 0.35))
        box_w = tw + box_pad_x * 2
        box_h = th + box_pad_y * 2

        x, y = _corner_coords(w, h, box_w, box_h, pad, wm.position)
        bg_alpha = int(125 * alpha_scale)
        fg_alpha = int(245 * alpha_scale)

        draw.rounded_rectangle([x, y, x + box_w, y + box_h], radius=8, fill=(0, 0, 0, bg_alpha))
        draw.text((x + box_pad_x - bbox[0], y + box_pad_y - bbox[1]), text, font=font, fill=(255, 255, 255, fg_alpha))
        return Image.alpha_composite(base, overlay).convert("RGB")

    return pil_img


def _corner_coords(w: int, h: int, bw: int, bh: int, pad: int, pos: WatermarkPosition) -> tuple[int, int]:
    if pos == WatermarkPosition.bl:
        return pad, h - bh - pad
    if pos == WatermarkPosition.tr:
        return w - bw - pad, pad
    if pos == WatermarkPosition.tl:
        return pad, pad
    return w - bw - pad, h - bh - pad


class PressPhotoPipeline:
    """Deterministic journalistic image enhancement pipeline (zero Generative AI)."""

    def process_file(
        self,
        input_path: Path,
        output_path: Path,
        options: ProcessingOptions,
        watermark_image_path: Optional[Path] = None,
        progress_cb: Optional[Callable[[str, int], None]] = None,
    ) -> PipelineResult:
        def report(label: str, pct: int) -> None:
            if progress_cb:
                progress_cb(label, pct)

        report("Giải mã RAW/EXIF & sRGB", 15)
        loaded = load_image_to_srgb(input_path)
        rgb = loaded.rgb

        report("Khóa khuôn mặt & chữ OCR", 35)
        masks = build_protection_masks(rgb)

        rotation_deg = 0.0
        if options.auto_straighten:
            report("Cân thẳng an toàn", 50)
            rgb, masks, rotation_deg = safe_auto_straighten(rgb, masks)

        report("Cân ánh sáng & màu sắc", 68)
        if options.auto_light:
            rgb = _gentle_auto_white_balance(rgb, strength=0.35)
            rgb = _recover_light_and_contrast(rgb, options.preset)
        rgb = _apply_vibrance_color_boost(rgb, options.color_adjust, masks.skin_mask)

        report("Khử nhiễu, nét & mịn da nhẹ", 84)
        rgb = _denoise_and_selective_sharpen(rgb, options.denoise_sharpen, masks)
        rgb = _frequency_separation_skin_smooth(rgb, options.skin_smooth, masks)

        report("Xuất JPG sRGB chuẩn báo chí", 94)
        pil_out = Image.fromarray(rgb, mode="RGB")

        # Resize long edge if requested (never upscale smaller originals)
        if options.long_edge and max(pil_out.size) > options.long_edge:
            pil_out.thumbnail((options.long_edge, options.long_edge), Image.Resampling.LANCZOS)

        pil_out = _apply_watermark(pil_out, options, watermark_image_path=watermark_image_path)

        output_path.parent.mkdir(parents=True, exist_ok=True)
        save_kwargs: dict = {
            "format": "JPEG",
            "quality": options.jpeg_quality,
            "optimize": True,
            "subsampling": 0,  # 4:4:4 chroma keeps Vietnamese banner text razor sharp
            "icc_profile": get_srgb_icc_bytes(),
        }
        if options.preserve_exif and loaded.exif_bytes:
            save_kwargs["exif"] = loaded.exif_bytes

        pil_out.save(output_path, **save_kwargs)

        return PipelineResult(
            output_path=output_path,
            source_format=loaded.source_format,
            output_bytes=output_path.stat().st_size,
            rotation_applied_deg=rotation_deg,
            faces_locked=len(masks.face_boxes),
            text_regions_locked=len(masks.text_boxes),
            width=pil_out.width,
            height=pil_out.height,
        )
