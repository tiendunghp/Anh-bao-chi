import CoreImage
import CoreVideo
import ExpoModulesCore
import Foundation
import ImageIO
import UIKit
import UniformTypeIdentifiers
import Vision

struct PressProcessOptions: Record {
  @Field var preset: String = "standard"
  @Field var autoStraighten: Bool = true
  @Field var autoLight: Bool = true
  @Field var colorAdjust: Double = 5.0
  @Field var denoiseSharpen: Double = 100.0
  @Field var skinSmooth: Double = 100.0
  @Field var longEdge: Int = 2048
  @Field var jpegQuality: Double = 88.0
  @Field var preserveExif: Bool = true
  @Field var watermarkEnabled: Bool = false
  @Field var watermarkType: String = "text"
  @Field var watermarkText: String = ""
  @Field var watermarkImageUri: String = ""
  @Field var watermarkPosition: String = "br"
  @Field var watermarkOpacity: Double = 80.0
  @Field var outputFilename: String = "AnhBaoChi.jpg"
}

private struct DetectedRegions {
  let faceRects: [CGRect]          // Pixel coordinates (bottom-left CI origin)
  let lockRects: [CGRect]          // Eyes, eyebrows, nose contour, lips (never blurred/distorted)
  let colorExcludeRects: [CGRect]  // Tight eyes, eyebrows, lips only (skin color still corrects nose & cheeks!)
  let textRects: [CGRect]          // Press banner / backdrop text rectangles
  let personMask: CIImage?         // Apple Neural Engine person silhouette mask (face + neck + hands + arms)
}

public class PressImageEngineModule: Module {
  private let srgbSpace = CGColorSpace(name: CGColorSpace.sRGB)!
  private lazy var ciContext: CIContext = {
    CIContext(options: [
      .workingColorSpace: srgbSpace,
      .outputColorSpace: srgbSpace,
      .useSoftwareRenderer: false
    ])
  }()

  public func definition() -> ModuleDefinition {
    Name("PressImageEngine")

    AsyncFunction("processImageAsync") { (inputUri: String, opts: PressProcessOptions) -> [String: Any] in
      return try self.processImage(inputUri: inputUri, opts: opts)
    }

    AsyncFunction("shareItemsAsync") { (fileUris: [String], message: String?, promise: Promise) in
      DispatchQueue.main.async {
        var activityItems: [Any] = []
        for uri in fileUris {
          let url = self.resolveFileURL(uri)
          if FileManager.default.fileExists(atPath: url.path) {
            activityItems.append(url)
          }
        }
        if let msg = message, !msg.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
          activityItems.append(msg)
        }
        guard !activityItems.isEmpty else {
          promise.reject("ERR_NO_ITEMS", "Không có tệp ảnh hoặc nội dung nào để chia sẻ.")
          return
        }

        guard let topVC = self.findTopViewController() else {
          promise.reject("ERR_NO_VC", "Không tìm thấy màn hình hiện tại để mở bảng chia sẻ iOS.")
          return
        }

        let activityVC = UIActivityViewController(activityItems: activityItems, applicationActivities: nil)
        if let popover = activityVC.popoverPresentationController {
          popover.sourceView = topVC.view
          popover.sourceRect = CGRect(x: topVC.view.bounds.midX, y: topVC.view.bounds.midY, width: 1, height: 1)
          popover.permittedArrowDirections = []
        }
        activityVC.completionWithItemsHandler = { _, completed, _, _ in
          promise.resolve(completed)
        }
        topVC.present(activityVC, animated: true)
      }
    }
  }

  private func findTopViewController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let keyWindow = scenes.flatMap { $0.windows }.first(where: { $0.isKeyWindow }) ?? scenes.first?.windows.first
    var top = keyWindow?.rootViewController
    while let presented = top?.presentedViewController {
      top = presented
    }
    return top
  }

  private func resolveFileURL(_ uriString: String) -> URL {
    if let url = URL(string: uriString), url.isFileURL {
      return url
    }
    return URL(fileURLWithPath: uriString)
  }

  private func loadSourceImageAndMetadata(from url: URL) throws -> (CIImage, [CFString: Any]?) {
    var metadata: [CFString: Any]? = nil
    if let src = CGImageSourceCreateWithURL(url as CFURL, nil),
       let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] {
      var cleaned = props
      cleaned.removeValue(forKey: kCGImagePropertyOrientation)
      if var tiff = cleaned[kCGImagePropertyTIFFDictionary] as? [CFString: Any] {
        tiff[kCGImagePropertyTIFFOrientation] = 1
        cleaned[kCGImagePropertyTIFFDictionary] = tiff
      }
      metadata = cleaned
    }

    let ext = url.pathExtension.lowercased()
    let rawExts: Set<String> = ["cr3", "cr2", "arw", "nef", "dng", "raf", "orf", "rw2", "pef", "srw"]
    if rawExts.contains(ext), #available(iOS 15.0, *) {
      if let rawFilter = CIRAWFilter(imageURL: url) {
        rawFilter.boostAmount = 0.28
        rawFilter.luminanceNoiseReductionAmount = 0.22
        if let rawOut = rawFilter.outputImage {
          let normalized = rawOut.transformed(by: CGAffineTransform(translationX: -rawOut.extent.origin.x, y: -rawOut.extent.origin.y))
          return (normalized, metadata)
        }
      }
    }

    guard let loaded = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else {
      throw NSError(
        domain: "PressImageEngine",
        code: 1001,
        userInfo: [NSLocalizedDescriptionKey: "Không thể giải mã tệp ảnh đầu vào (\(url.lastPathComponent))."]
      )
    }

    let normalized = loaded.transformed(by: CGAffineTransform(translationX: -loaded.extent.origin.x, y: -loaded.extent.origin.y))
    return (normalized, metadata)
  }

  private func detectRegions(in image: CIImage) -> DetectedRegions {
    let w = image.extent.width
    let h = image.extent.height
    let handler = VNImageRequestHandler(ciImage: image, options: [:])

    let faceReq = VNDetectFaceLandmarksRequest()
    let textReq = VNDetectTextRectanglesRequest()
    textReq.reportCharacterBoxes = false

    var requests: [VNRequest] = [faceReq, textReq]
    var personSegReq: Any? = nil
    if #available(iOS 15.0, *) {
      let seg = VNGeneratePersonSegmentationRequest()
      seg.qualityLevel = .balanced
      seg.outputPixelFormat = kCVPixelFormatType_OneComponent8
      personSegReq = seg
      requests.append(seg)
    }

    do {
      try handler.perform(requests)
    } catch {
      return DetectedRegions(faceRects: [], lockRects: [], colorExcludeRects: [], textRects: [], personMask: nil)
    }

    var faceRects: [CGRect] = []
    var lockRects: [CGRect] = []
    var colorExcludeRects: [CGRect] = []

    func landmarkRect(_ reg: VNFaceLandmarkRegion2D, in pxRect: CGRect, padFrac: CGFloat) -> CGRect? {
      let pts = reg.normalizedPoints
      guard !pts.isEmpty else { return nil }
      var minX = CGFloat.greatestFiniteMagnitude
      var minY = CGFloat.greatestFiniteMagnitude
      var maxX = -CGFloat.greatestFiniteMagnitude
      var maxY = -CGFloat.greatestFiniteMagnitude
      for p in pts {
        let gx = pxRect.minX + p.x * pxRect.width
        let gy = pxRect.minY + p.y * pxRect.height
        minX = min(minX, gx); minY = min(minY, gy)
        maxX = max(maxX, gx); maxY = max(maxY, gy)
      }
      let padX = max(3.0, pxRect.width * padFrac)
      let padY = max(3.0, pxRect.height * padFrac)
      return CGRect(x: minX - padX, y: minY - padY, width: (maxX - minX) + padX * 2, height: (maxY - minY) + padY * 2)
    }

    if let faces = faceReq.results {
      for face in faces {
        let bb = face.boundingBox
        let pxRect = CGRect(x: bb.origin.x * w, y: bb.origin.y * h, width: bb.size.width * w, height: bb.size.height * h)
        faceRects.append(pxRect)

        if let lm = face.landmarks {
          // Strict non-skin features excluded from BOTH Studio color grading and smoothing (eyes, eyebrows, lips)
          let colorProtected: [VNFaceLandmarkRegion2D?] = [lm.leftEye, lm.rightEye, lm.leftEyebrow, lm.rightEyebrow, lm.outerLips]
          for reg in colorProtected.compactMap({ $0 }) {
            if let r = landmarkRect(reg, in: pxRect, padFrac: 0.022) {
              colorExcludeRects.append(r)
              lockRects.append(r)
            }
          }
          // Nose contour excluded from blur/smoothing only — nose skin still gets Studio white-pink color grading!
          if let nose = lm.nose, let nr = landmarkRect(nose, in: pxRect, padFrac: 0.025) {
            lockRects.append(nr)
          }
        } else {
          // Compact fallback ONLY when Vision couldn't resolve landmarks on a very small distant face
          let leftEyeFallback = CGRect(
            x: pxRect.minX + pxRect.width * 0.18,
            y: pxRect.minY + pxRect.height * 0.56,
            width: pxRect.width * 0.24,
            height: pxRect.height * 0.14
          )
          let rightEyeFallback = CGRect(
            x: pxRect.minX + pxRect.width * 0.58,
            y: pxRect.minY + pxRect.height * 0.56,
            width: pxRect.width * 0.24,
            height: pxRect.height * 0.14
          )
          let lipsFallback = CGRect(
            x: pxRect.minX + pxRect.width * 0.34,
            y: pxRect.minY + pxRect.height * 0.16,
            width: pxRect.width * 0.32,
            height: pxRect.height * 0.14
          )
          colorExcludeRects.append(contentsOf: [leftEyeFallback, rightEyeFallback, lipsFallback])
          lockRects.append(contentsOf: [leftEyeFallback, rightEyeFallback, lipsFallback])
        }
      }
    }

    var textRects: [CGRect] = []
    if let texts = textReq.results {
      for t in texts {
        let bb = t.boundingBox
        let pxRect = CGRect(
          x: max(0, bb.origin.x * w - 4),
          y: max(0, bb.origin.y * h - 4),
          width: bb.size.width * w + 8,
          height: bb.size.height * h + 8
        )
        if pxRect.width >= 16 && pxRect.height >= 8 {
          textRects.append(pxRect)
        }
      }
    }

    var personMask: CIImage? = nil
    if #available(iOS 15.0, *),
       let seg = personSegReq as? VNGeneratePersonSegmentationRequest,
       let pb = seg.results?.first?.pixelBuffer {
      let rawMask = CIImage(cvPixelBuffer: pb)
      let sx = w / max(1.0, rawMask.extent.width)
      let sy = h / max(1.0, rawMask.extent.height)
      personMask = rawMask
        .transformed(by: CGAffineTransform(scaleX: sx, y: sy))
        .cropped(to: image.extent)
    }

    return DetectedRegions(
      faceRects: faceRects,
      lockRects: lockRects,
      colorExcludeRects: colorExcludeRects,
      textRects: textRects,
      personMask: personMask
    )
  }

  private func detectHorizonDegrees(in image: CIImage, maxDeg: Double = 4.8) -> Double {
    let handler = VNImageRequestHandler(ciImage: image, options: [:])
    let req = VNDetectHorizonRequest()
    do {
      try handler.perform([req])
    } catch {
      return 0.0
    }
    guard let obs = req.results?.first, obs.confidence >= 0.35 else {
      return 0.0
    }
    let deg = Double(obs.angle) * 180.0 / Double.pi
    if abs(deg) < 0.25 {
      return 0.0
    }
    return max(-maxDeg, min(maxDeg, deg))
  }

  private func largestRotatedRect(w: CGFloat, h: CGFloat, angleRad: CGFloat) -> CGSize {
    let a = abs(angleRad)
    if a < 1e-6 { return CGSize(width: w, height: h) }
    let widthIsLonger = w >= h
    let sideLong = widthIsLonger ? w : h
    let sideShort = widthIsLonger ? h : w
    let sinA = sin(a)
    let cosA = cos(a)
    let wr: CGFloat
    let hr: CGFloat
    if sideShort <= 2.0 * sinA * cosA * sideLong {
      let x = 0.5 * sideShort
      wr = widthIsLonger ? x / sinA : x / cosA
      hr = widthIsLonger ? x / cosA : x / sinA
    } else {
      let cos2A = cosA * cosA - sinA * sinA
      wr = (w * cosA - h * sinA) / cos2A
      hr = (h * cosA - w * sinA) / cos2A
    }
    return CGSize(width: max(1, floor(wr)), height: max(1, floor(hr)))
  }

  private func rectsSafeAfterCrop(rects: [CGRect], transform: CGAffineTransform, cropRect: CGRect) -> Bool {
    let expandedCrop = cropRect.insetBy(dx: -4, dy: -4)
    for r in rects {
      let corners = [
        CGPoint(x: r.minX, y: r.minY),
        CGPoint(x: r.maxX, y: r.minY),
        CGPoint(x: r.minX, y: r.maxY),
        CGPoint(x: r.maxX, y: r.maxY)
      ]
      for pt in corners {
        let t = pt.applying(transform)
        if !expandedCrop.contains(t) {
          return false
        }
      }
    }
    return true
  }

  private func safeAutoStraighten(image: CIImage, regions: DetectedRegions) -> (CIImage, Double) {
    let rawDeg = detectHorizonDegrees(in: image, maxDeg: 4.8)
    if abs(rawDeg) < 0.25 {
      return (image, 0.0)
    }

    let w = image.extent.width
    let h = image.extent.height
    let cx = w / 2.0
    let cy = h / 2.0
    let protected = regions.faceRects + regions.textRects

    for factor in [1.0, 0.75, 0.5, 0.25] {
      let candDeg = rawDeg * factor
      if abs(candDeg) < 0.25 { break }
      let rad = CGFloat(candDeg * Double.pi / 180.0)
      let tf = CGAffineTransform(translationX: cx, y: cy)
        .rotated(by: rad)
        .translatedBy(x: -cx, y: -cy)
      let cropSize = largestRotatedRect(w: w, h: h, angleRad: rad)
      let cropRect = CGRect(
        x: (w - cropSize.width) / 2.0,
        y: (h - cropSize.height) / 2.0,
        width: cropSize.width,
        height: cropSize.height
      )
      if rectsSafeAfterCrop(rects: protected, transform: tf, cropRect: cropRect) {
        let rotated = image.transformed(by: tf).cropped(to: cropRect)
        let normalized = rotated.transformed(by: CGAffineTransform(translationX: -cropRect.origin.x, y: -cropRect.origin.y))
        return (normalized, (candDeg * 100).rounded() / 100)
      }
    }

    return (image, 0.0)
  }

  private func buildMaskCIImage(size: CGSize, includeRects: [CGRect], excludeRects: [CGRect], ovalInclude: Bool, feather: CGFloat) -> CIImage? {
    guard !includeRects.isEmpty else { return nil }
    let intW = max(1, Int(size.width))
    let intH = max(1, Int(size.height))
    let graySpace = CGColorSpaceCreateDeviceGray()
    guard let ctx = CGContext(
      data: nil,
      width: intW,
      height: intH,
      bitsPerComponent: 8,
      bytesPerRow: intW,
      space: graySpace,
      bitmapInfo: CGImageAlphaInfo.none.rawValue
    ) else { return nil }

    ctx.setFillColor(gray: 0.0, alpha: 1.0)
    ctx.fill(CGRect(x: 0, y: 0, width: size.width, height: size.height))

    ctx.setFillColor(gray: 1.0, alpha: 1.0)
    for r in includeRects {
      if ovalInclude {
        let expanded = r.insetBy(dx: -r.width * 0.06, dy: -r.height * 0.10)
        ctx.fillEllipse(in: expanded)
      } else {
        ctx.fill(r)
      }
    }

    ctx.setFillColor(gray: 0.0, alpha: 1.0)
    for ex in excludeRects {
      ctx.fillEllipse(in: ex)
    }

    guard let cgMask = ctx.makeImage() else { return nil }
    let ciMask = CIImage(cgImage: cgMask)
    if feather > 0 {
      return ciMask
        .clampedToExtent()
        .applyingGaussianBlur(sigma: Double(feather))
        .cropped(to: CGRect(origin: .zero, size: size))
    }
    return ciMask
  }

  /// Measure image average luminance (0..1) quickly via CIAreaAverage so autoLight adapts to dark/bright scenes.
  private func measureAverageLuminance(of image: CIImage) -> Double {
    let avg = image.applyingFilter("CIAreaAverage", parameters: [
      kCIInputExtentKey: CIVector(cgRect: image.extent)
    ])
    var bitmap = [UInt8](repeating: 0, count: 4)
    ciContext.render(
      avg,
      toBitmap: &bitmap,
      rowBytes: 4,
      bounds: CGRect(x: 0, y: 0, width: 1, height: 1),
      format: .RGBA8,
      colorSpace: srgbSpace
    )
    let r = Double(bitmap[0]) / 255.0
    let g = Double(bitmap[1]) / 255.0
    let b = Double(bitmap[2]) / 255.0
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }

  private func applyAutoLightAndColor(image: CIImage, opts: PressProcessOptions) -> CIImage {
    var current = image

    if opts.autoLight {
      let avgLuma = measureAverageLuminance(of: current)
      // Adaptive Shadows ↑ (lift dark areas) & Highlights ↓ (recover blown bright lights/shirts/sky)
      var shadowAmt: Double
      var highlightAmt: Double // CoreImage: 1.0 = untouched, lower (0.55..0.75) = pull down blown highlights!
      var contrastBoost: Double
      var brightnessLift: Double

      switch opts.preset {
      case "lowlight":
        shadowAmt = avgLuma < 0.35 ? 0.56 : 0.44
        highlightAmt = 0.64
        contrastBoost = 1.08
        brightnessLift = avgLuma < 0.35 ? 0.045 : 0.02
      case "portrait":
        shadowAmt = avgLuma < 0.42 ? 0.42 : 0.30
        highlightAmt = 0.68
        contrastBoost = 1.05
        brightnessLift = 0.02
      default: // standard
        shadowAmt = avgLuma < 0.40 ? 0.48 : 0.36
        highlightAmt = avgLuma > 0.58 ? 0.58 : 0.66
        contrastBoost = 1.07
        brightnessLift = avgLuma < 0.38 ? 0.03 : 0.01
      }

      // 1. Strong Shadow Lift + Highlight Recovery for balanced journalistic exposure
      current = current.applyingFilter("CIHighlightShadowAdjust", parameters: [
        "inputShadowAmount": shadowAmt,
        "inputHighlightAmount": highlightAmt
      ])

      // 2. Balanced Tone Curve: lift dark shadows gently & smoothly roll off bright highlights
      current = current.applyingFilter("CIToneCurve", parameters: [
        "inputPoint0": CIVector(x: 0.0, y: 0.0),
        "inputPoint1": CIVector(x: 0.22, y: 0.255),
        "inputPoint2": CIVector(x: 0.50, y: 0.52),
        "inputPoint3": CIVector(x: 0.78, y: 0.765),
        "inputPoint4": CIVector(x: 1.0, y: 0.985)
      ])

      // 3. Clean micro-contrast
      current = current.applyingFilter("CIColorControls", parameters: [
        "inputContrast": contrastBoost,
        "inputBrightness": brightnessLift,
        "inputSaturation": 1.0
      ])
    }

    // Selective Color Adjustment (0-100%, default 10%) — boosts muted outfits/backdrops while protecting skin
    let colorLevel = max(0.0, min(100.0, opts.colorAdjust)) / 100.0
    if colorLevel > 0.0 {
      current = current.applyingFilter("CIColorControls", parameters: [
        "inputContrast": 1.0,
        "inputBrightness": 0.0,
        "inputSaturation": 1.0 + colorLevel * 0.20
      ])
      current = current.applyingFilter("CIVibrance", parameters: [
        "inputAmount": colorLevel * 0.75
      ])
    }

    return current.cropped(to: image.extent)
  }

  private func applyDenoiseAndSharpen(image: CIImage, opts: PressProcessOptions, regions: DetectedRegions) -> CIImage {
    let level = max(0.0, min(100.0, opts.denoiseSharpen)) / 100.0
    guard level > 0.01 else { return image }

    var current = image

    let denoised = current.applyingFilter("CINoiseReduction", parameters: [
      "inputNoiseLevel": 0.015 + level * 0.042,
      "inputSharpness": 0.38 + level * 0.38
    ]).cropped(to: image.extent)

    let protectRects = regions.textRects + regions.lockRects
    if let protectMask = buildMaskCIImage(size: image.extent.size, includeRects: protectRects, excludeRects: [], ovalInclude: false, feather: 5.0) {
      current = current.applyingFilter("CIBlendWithMask", parameters: [
        kCIInputBackgroundImageKey: denoised,
        kCIInputMaskImageKey: protectMask
      ]).cropped(to: image.extent)
    } else {
      current = denoised
    }

    current = current.applyingFilter("CISharpenLuminance", parameters: [
      "inputSharpness": 0.28 + level * 0.56,
      "inputRadius": 1.2
    ]).cropped(to: image.extent)

    return current
  }

  // MARK: - Studio White-Pink Skin Color Grading (CIELAB 3D LUT) & Silky Smoothing

  private func srgbToLinear(_ c: Double) -> Double {
    return c <= 0.04045 ? (c / 12.92) : pow((c + 0.055) / 1.055, 2.4)
  }

  private func linearToSrgb(_ c: Double) -> Double {
    let clamped = max(0.0, min(1.0, c))
    return clamped <= 0.0031308 ? (12.92 * clamped) : (1.055 * pow(clamped, 1.0 / 2.4) - 0.055)
  }

  private func rgbToLab(r: Double, g: Double, b: Double) -> (L: Double, a: Double, b: Double) {
    let rl = srgbToLinear(r)
    let gl = srgbToLinear(g)
    let bl = srgbToLinear(b)
    let x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047
    let y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750)
    let z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883
    let fx = x > 0.008856 ? pow(x, 1.0 / 3.0) : (7.787 * x + 16.0 / 116.0)
    let fy = y > 0.008856 ? pow(y, 1.0 / 3.0) : (7.787 * y + 16.0 / 116.0)
    let fz = z > 0.008856 ? pow(z, 1.0 / 3.0) : (7.787 * z + 16.0 / 116.0)
    return (116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz))
  }

  private func labToRgb(L: Double, a: Double, b: Double) -> (r: Double, g: Double, b: Double) {
    let fy = (L + 16.0) / 116.0
    let fx = a / 500.0 + fy
    let fz = fy - b / 200.0
    let fx3 = fx * fx * fx
    let fy3 = fy * fy * fy
    let fz3 = fz * fz * fz
    let x = 0.95047 * (fx3 > 0.008856 ? fx3 : (fx - 16.0 / 116.0) / 7.787)
    let y = (fy3 > 0.008856 ? fy3 : (fy - 16.0 / 116.0) / 7.787)
    let z = 1.08883 * (fz3 > 0.008856 ? fz3 : (fz - 16.0 / 116.0) / 7.787)
    let rl =  3.2404542 * x - 1.5371385 * y - 0.4985314 * z
    let gl = -0.9692660 * x + 1.8760108 * y + 0.0415560 * z
    let bl =  0.0556434 * x - 0.2040259 * y + 1.0572252 * z
    return (linearToSrgb(rl), linearToSrgb(gl), linearToSrgb(bl))
  }

  private func smoothstep(_ edge0: Double, _ edge1: Double, _ x: Double) -> Double {
    let t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)
  }

  /// Continuous pixel-level skin probability (0..1) that strictly excludes dark subjects (hair, eyebrows, eyelashes,
  /// pupils, eye sockets, dark clothes), neutral whites (sclera, teeth, white shirts), vivid red flags/banners,
  /// and naturally protects darker rose-red lips — ZERO rectangular cutouts needed!
  private func studioSkinWeight(r: Double, g: Double, b: Double, labL: Double) -> Double {
    let mx = max(r, max(g, b))
    let mn = min(r, min(g, b))
    let d = mx - mn
    let s = mx > 1e-6 ? (d / mx) : 0.0
    var h = 0.0
    if d > 1e-6 {
      if mx == r {
        var seg = ((g - b) / d).truncatingRemainder(dividingBy: 6.0)
        if seg < 0 { seg += 6.0 }
        h = 60.0 * seg
      } else if mx == g {
        h = 60.0 * (((b - r) / d) + 2.0)
      } else {
        h = 60.0 * (((r - g) / d) + 4.0)
      }
    }
    let hSigned = h > 180.0 ? (h - 360.0) : h
    // Covers red-flushed skin (-14..0), peach/pink (0..26), and yellow tungsten lighting (26..50)
    let wH = smoothstep(-14.0, -2.0, hSigned) * (1.0 - smoothstep(42.0, 56.0, hSigned))
    // Protect neutral white sclera/shirts (S < 0.08) and vivid red flags/gold stars (S > 0.72)
    let wS = smoothstep(0.08, 0.19, s) * (1.0 - smoothstep(0.66, 0.82, s))
    // Strict dark-subject protection: black hair, eyebrows, eyelashes, pupils & hairline shadows stay 100% crisp & dark
    let wV = smoothstep(0.26, 0.44, mx) * (1.0 - smoothstep(0.96, 1.0, mx))
    let wL = smoothstep(28.0, 44.0, labL)
    // All warm/yellow/red/pink skin pixels have R > B
    let wRB = smoothstep(0.02, 0.07, r - b)

    var w = wH * wS * wV * wL * wRB
    if w < 1e-4 { return 0.0 }

    // Continuous pixel-level lip protection (protects actual rose/red lip pixels while grading surrounding skin seamlessly)
    let lipLike = (1.0 - smoothstep(2.0, 13.0, hSigned))
      * smoothstep(0.22, 0.40, s)
      * (1.0 - smoothstep(48.0, 64.0, labL))
    w *= (1.0 - 0.82 * lipLike)
    return max(0.0, min(1.0, w))
  }

  /// Transform any skin pixel from yellow/orange or flushed-red into warm, luminous Studio White-Pink (trắng hồng Studio)
  /// with ZERO purple/lavender cast and ZERO hard mask boundaries.
  private func transformToStudioSkin(r: Double, g: Double, b: Double, level: Double) -> (r: Double, g: Double, b: Double) {
    let lab = rgbToLab(r: r, g: g, b: b)
    let w = studioSkinWeight(r: r, g: g, b: b, labL: lab.L) * level
    if w < 1e-4 {
      return (r, g, b)
    }

    // 1. Eliminate yellow cast (da vàng) cleanly into creamy Studio ivory (b* ~ +10.5..14, never cold purple-blue!)
    let targetB = 10.5
    let bNew: Double
    if lab.b > targetB {
      bNew = targetB + (lab.b - targetB) * (1.0 - 0.80 * w)
    } else {
      bNew = lab.b + (targetB - lab.b) * (0.35 * w)
    }

    // 2. Eliminate harsh red (da đỏ) into soft, healthy Studio rose-pink blush (a* ~ +10.5)
    let targetA = 10.5
    let aNew: Double
    if lab.a > targetA {
      aNew = targetA + (lab.a - targetA) * (1.0 - 0.80 * w)
    } else {
      aNew = lab.a + (targetA - lab.a) * (0.45 * w)
    }

    // 3. Natural Studio Softbox key-light lift (bright & radiant while preserving 3D facial depth)
    let headroom = max(0.0, (90.0 - lab.L) / 36.0)
    let lBoost = min(8.5, 7.5 * headroom) * w
    let lNew = min(92.0, lab.L + lBoost)

    return labToRgb(L: lNew, a: aNew, b: bNew)
  }

  /// Build a 33x33x33 sRGB 3D Color Cube for ultra-fast Apple GPU Studio White-Pink skin grading.
  private func buildStudioSkinCubeData(dim: Int = 33, level: Double) -> Data {
    var cube = [Float](repeating: 0, count: dim * dim * dim * 4)
    let denom = Double(dim - 1)
    var offset = 0
    for bIdx in 0..<dim {
      let b = Double(bIdx) / denom
      for gIdx in 0..<dim {
        let g = Double(gIdx) / denom
        for rIdx in 0..<dim {
          let r = Double(rIdx) / denom
          let out = transformToStudioSkin(r: r, g: g, b: b, level: level)
          cube[offset] = Float(out.r)
          cube[offset + 1] = Float(out.g)
          cube[offset + 2] = Float(out.b)
          cube[offset + 3] = 1.0
          offset += 4
        }
      }
    }
    return cube.withUnsafeBufferPointer { Data(buffer: $0) }
  }

  /// Build a compact 17x17x17 GPU LUT outputting pixel-exact skin probability (0..1) so skin smoothing
  /// strictly polishes skin pixels and NEVER blurs eyebrows, eyelashes, eyes, lips, hair, or dark subjects.
  private func buildSkinMaskCubeData(dim: Int = 17) -> Data {
    var cube = [Float](repeating: 0, count: dim * dim * dim * 4)
    let denom = Double(dim - 1)
    var offset = 0
    for bIdx in 0..<dim {
      let b = Double(bIdx) / denom
      for gIdx in 0..<dim {
        let g = Double(gIdx) / denom
        for rIdx in 0..<dim {
          let r = Double(rIdx) / denom
          let lab = rgbToLab(r: r, g: g, b: b)
          let w = Float(studioSkinWeight(r: r, g: g, b: b, labL: lab.L))
          cube[offset] = w
          cube[offset + 1] = w
          cube[offset + 2] = w
          cube[offset + 3] = 1.0
          offset += 4
        }
      }
    }
    return cube.withUnsafeBufferPointer { Data(buffer: $0) }
  }

  /// Studio White-Pink Skin Engine ("Mịn da", default 100%):
  /// - Stage 1 (Seamless Studio Color Grading): Uses Apple Vision Person Segmentation + 33x33x33 CIELAB 3D LUT with
  ///   pixel-exact continuous skin gating (ZERO rectangular eye/eyebrow/mouth cutouts!). Completely removes yellow & red
  ///   casts into natural rosy Studio white-pink while leaving dark hair, eyebrows, eyes, lips & background untouched.
  /// - Stage 2 (Pixel-Gated Studio Silky Smoothing): Pure zero-brightness-shift skin texture smoothing gated by both
  ///   pixel-level skin probability and soft elliptical feature protection — ZERO boxes, ZERO seams, tack-sharp eyes/brows/lips.
  private func applyCanonSkinSmoothing(image: CIImage, opts: PressProcessOptions, regions: DetectedRegions) -> CIImage {
    let level = max(0.0, min(100.0, opts.skinSmooth)) / 100.0
    guard level > 0.01 else { return image }
    guard regions.personMask != nil || !regions.faceRects.isEmpty else { return image }

    let extent = image.extent
    let size = extent.size

    // --- STAGE 1: SEAMLESS STUDIO WHITE-PINK COLOR GRADING (NO RECTANGULAR CUTOUTS!) ---
    let dim = 33
    let cubeData = buildStudioSkinCubeData(dim: dim, level: level)
    let studioGraded = image.applyingFilter("CIColorCubeWithColorSpace", parameters: [
      "inputCubeDimension": dim,
      "inputCubeData": cubeData,
      "inputColorSpace": srgbSpace
    ]).cropped(to: extent)

    let faceNeckRects: [CGRect] = regions.faceRects.map { r in
      CGRect(
        x: r.minX - r.width * 0.14,
        y: max(0, r.minY - r.height * 0.45),
        width: r.width * 1.28,
        height: r.height * 1.62
      )
    }

    // Prefer Apple Neural Engine person mask (smooth pixel-accurate silhouette); fall back to soft face+neck ovals only if nil
    let colorZoneMask: CIImage?
    if let pm = regions.personMask {
      // Softly feather person silhouette edge (2px) for seamless transition along collars & hairlines
      colorZoneMask = pm
        .clampedToExtent()
        .applyingGaussianBlur(sigma: 2.0)
        .cropped(to: extent)
    } else {
      let faceFeather = max(12.0, min(size.width, size.height) * 0.018)
      colorZoneMask = buildMaskCIImage(
        size: size,
        includeRects: faceNeckRects,
        excludeRects: [],
        ovalInclude: true,
        feather: faceFeather
      )
    }

    guard let zone = colorZoneMask else { return image }

    // Apply Studio White-Pink LUT seamlessly across person skin — dark eyebrows, eyelashes, eyes, hair & lips
    // are protected pixel-by-pixel inside the 3D LUT with ZERO rectangular seams!
    var current = studioGraded.applyingFilter("CIBlendWithMask", parameters: [
      kCIInputBackgroundImageKey: image,
      kCIInputMaskImageKey: zone
    ]).cropped(to: extent)

    // --- STAGE 2: PIXEL-GATED STUDIO SILKY SKIN SMOOTHING (ZERO BRIGHTNESS SHIFT, ZERO BOXES) ---
    if !regions.faceRects.isEmpty {
      let smoothFeather = max(10.0, min(size.width, size.height) * 0.016)
      if let faceZoneMask = buildMaskCIImage(
        size: size,
        includeRects: faceNeckRects,
        excludeRects: regions.lockRects + regions.textRects,
        ovalInclude: true,
        feather: smoothFeather
      ) {
        // Gate blur by pixel-level skin probability so dark hair, eyebrows, eyelashes & pupils are NEVER blurred
        let maskDim = 17
        let skinMaskData = buildSkinMaskCubeData(dim: maskDim)
        let pixelSkinMask = current.applyingFilter("CIColorCubeWithColorSpace", parameters: [
          "inputCubeDimension": maskDim,
          "inputCubeData": skinMaskData,
          "inputColorSpace": srgbSpace
        ]).cropped(to: extent)

        let combinedSmoothMask = faceZoneMask.applyingFilter("CIMultiplyCompositing", parameters: [
          kCIInputBackgroundImageKey: pixelSkinMask
        ]).cropped(to: extent)

        let sigma = 2.4 + level * 2.4
        let silky = current
          .clampedToExtent()
          .applyingGaussianBlur(sigma: sigma)
          .cropped(to: extent)

        let smoothStrength = CGFloat(level * 0.42)
        let scaledSmoothMask = combinedSmoothMask.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: smoothStrength, y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: smoothStrength, z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: smoothStrength, w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ])

        current = silky.applyingFilter("CIBlendWithMask", parameters: [
          kCIInputBackgroundImageKey: current,
          kCIInputMaskImageKey: scaledSmoothMask
        ]).cropped(to: extent)
      }
    }

    return current
  }

  private func resizeIfNeeded(image: CIImage, longEdge: Int) -> CIImage {
    guard longEdge > 0 else { return image }
    let w = image.extent.width
    let h = image.extent.height
    let longest = max(w, h)
    guard longest > CGFloat(longEdge) else { return image }

    let scale = CGFloat(longEdge) / longest
    let scaled = image.applyingFilter("CILanczosScaleTransform", parameters: [
      kCIInputScaleKey: scale,
      kCIInputAspectRatioKey: 1.0
    ])
    return scaled.transformed(by: CGAffineTransform(translationX: -scaled.extent.origin.x, y: -scaled.extent.origin.y))
  }

  private func drawWatermarkIfEnabled(cgImage: CGImage, opts: PressProcessOptions) -> CGImage {
    guard opts.watermarkEnabled else { return cgImage }
    let w = CGFloat(cgImage.width)
    let h = CGFloat(cgImage.height)
    let alpha = CGFloat(max(20.0, min(100.0, opts.watermarkOpacity)) / 100.0)
    let pad = max(16.0, min(w, h) * 0.025)

    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = true
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: w, height: h), format: format)

    let rendered = renderer.image { _ in
      UIImage(cgImage: cgImage).draw(in: CGRect(x: 0, y: 0, width: w, height: h))

      if opts.watermarkType == "image", !opts.watermarkImageUri.isEmpty {
        let logoUrl = self.resolveFileURL(opts.watermarkImageUri)
        if let logoImg = UIImage(contentsOfFile: logoUrl.path), logoImg.size.width > 0 {
          let targetW = max(96.0, w * 0.20)
          let targetH = max(24.0, (logoImg.size.height / logoImg.size.width) * targetW)
          let rect = self.cornerRect(canvasW: w, canvasH: h, boxW: targetW, boxH: targetH, pad: pad, pos: opts.watermarkPosition)
          logoImg.draw(in: rect, blendMode: .normal, alpha: alpha)
        }
      } else if opts.watermarkType == "text" {
        let text = opts.watermarkText.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.isEmpty {
          let fontSize = max(18.0, w * 0.023)
          let font = UIFont.monospacedSystemFont(ofSize: fontSize, weight: .semibold)
          let attrs: [NSAttributedString.Key: Any] = [
            .font: font,
            .foregroundColor: UIColor.white.withAlphaComponent(0.95 * alpha)
          ]
          let ns = text as NSString
          let textSize = ns.size(withAttributes: attrs)
          let padX = max(12.0, fontSize * 0.55)
          let padY = max(6.0, fontSize * 0.32)
          let boxW = textSize.width + padX * 2
          let boxH = textSize.height + padY * 2
          let boxRect = self.cornerRect(canvasW: w, canvasH: h, boxW: boxW, boxH: boxH, pad: pad, pos: opts.watermarkPosition)

          let bgPath = UIBezierPath(roundedRect: boxRect, cornerRadius: 8.0)
          UIColor.black.withAlphaComponent(0.48 * alpha).setFill()
          bgPath.fill()

          ns.draw(
            at: CGPoint(x: boxRect.minX + padX, y: boxRect.minY + padY),
            withAttributes: attrs
          )
        }
      }
    }

    if let outCG = rendered.cgImage,
       let srgbCtx = CGContext(
         data: nil,
         width: outCG.width,
         height: outCG.height,
         bitsPerComponent: 8,
         bytesPerRow: 0,
         space: srgbSpace,
         bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
       ) {
      srgbCtx.draw(outCG, in: CGRect(x: 0, y: 0, width: outCG.width, height: outCG.height))
      if let finalCG = srgbCtx.makeImage() {
        return finalCG
      }
    }
    return rendered.cgImage ?? cgImage
  }

  private func cornerRect(canvasW: CGFloat, canvasH: CGFloat, boxW: CGFloat, boxH: CGFloat, pad: CGFloat, pos: String) -> CGRect {
    switch pos {
    case "bl":
      return CGRect(x: pad, y: canvasH - boxH - pad, width: boxW, height: boxH)
    case "tr":
      return CGRect(x: canvasW - boxW - pad, y: pad, width: boxW, height: boxH)
    case "tl":
      return CGRect(x: pad, y: pad, width: boxW, height: boxH)
    default:
      return CGRect(x: canvasW - boxW - pad, y: canvasH - boxH - pad, width: boxW, height: boxH)
    }
  }

  private func processImage(inputUri: String, opts: PressProcessOptions) throws -> [String: Any] {
    let inputUrl = resolveFileURL(inputUri)
    let (loadedImage, sourceMetadata) = try loadSourceImageAndMetadata(from: inputUrl)

    var working = loadedImage
    var regions = detectRegions(in: working)
    var rotationApplied = 0.0

    if opts.autoStraighten {
      let (straightened, deg) = safeAutoStraighten(image: working, regions: regions)
      working = straightened
      rotationApplied = deg
      if abs(deg) >= 0.25 {
        regions = detectRegions(in: working)
      }
    }

    working = applyAutoLightAndColor(image: working, opts: opts)
    working = applyDenoiseAndSharpen(image: working, opts: opts, regions: regions)
    working = applyCanonSkinSmoothing(image: working, opts: opts, regions: regions)
    working = resizeIfNeeded(image: working, longEdge: opts.longEdge)

    guard var cgRendered = ciContext.createCGImage(working, from: working.extent, format: .RGBA8, colorSpace: srgbSpace) else {
      throw NSError(domain: "PressImageEngine", code: 1002, userInfo: [NSLocalizedDescriptionKey: "Không thể kết xuất ảnh sRGB."])
    }

    cgRendered = drawWatermarkIfEnabled(cgImage: cgRendered, opts: opts)

    // Preserve exact chosen filename (NO _sRGB suffix)
    let safeName = opts.outputFilename.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      ? "AnhBaoChi.jpg"
      : opts.outputFilename
    let outDir = FileManager.default.temporaryDirectory.appendingPathComponent("press_out_\(UUID().uuidString.prefix(8))", isDirectory: true)
    try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
    let outUrl = outDir.appendingPathComponent(safeName)

    guard let dest = CGImageDestinationCreateWithURL(outUrl as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else {
      throw NSError(domain: "PressImageEngine", code: 1003, userInfo: [NSLocalizedDescriptionKey: "Không thể tạo tệp JPG đầu ra."])
    }

    var saveProps: [CFString: Any] = [
      kCGImageDestinationLossyCompressionQuality: max(0.70, min(0.98, opts.jpegQuality / 100.0)),
      kCGImagePropertyOrientation: 1
    ]
    if opts.preserveExif, let meta = sourceMetadata {
      for (k, v) in meta {
        if k != kCGImagePropertyOrientation && k != kCGImagePropertyPixelWidth && k != kCGImagePropertyPixelHeight {
          saveProps[k] = v
        }
      }
    }

    CGImageDestinationAddImage(dest, cgRendered, saveProps as CFDictionary)
    guard CGImageDestinationFinalize(dest) else {
      throw NSError(domain: "PressImageEngine", code: 1004, userInfo: [NSLocalizedDescriptionKey: "Lỗi ghi tệp JPG sRGB."])
    }

    let fileSize = (try? FileManager.default.attributesOfItem(atPath: outUrl.path)[.size] as? Int) ?? 0

    return [
      "outputUri": outUrl.absoluteString,
      "outputFilename": safeName,
      "outputBytes": fileSize,
      "width": cgRendered.width,
      "height": cgRendered.height,
      "rotationAppliedDeg": rotationApplied,
      "facesLocked": regions.faceRects.count,
      "textRegionsLocked": regions.textRects.count,
      "iccProfile": "sRGB IEC61966-2.1"
    ]
  }
}
