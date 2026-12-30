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
  @Field var shadowLift: Double = 30.0
  @Field var highlightRecover: Double = 30.0
  @Field var colorTempK: Double = 4800.0
  @Field var dehaze: Double = 10.0
  @Field var colorAdjust: Double = 10.0
  @Field var denoise: Double = 80.0
  @Field var sharpen: Double = 10.0
  @Field var texture: Double = 5.0
  @Field var clarity: Double = 5.0
  @Field var skinBrighten: Double = 20.0
  @Field var skinSmooth: Double = 50.0
  @Field var blemishRemoval: Double = 30.0
  @Field var faceContour: Double = 0.0
  @Field var makeup: Double = 0.0
  @Field var reduceLowLightCast: Bool = true
  @Field var longEdge: Int = 0
  @Field var jpegQuality: Double = 95.0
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
  let colorExcludeRects: [CGRect]  // Tight eyes, eyebrows, lips only
  let textRects: [CGRect]          // Press banner / backdrop text rectangles
  let lipPolygons: [[CGPoint]]     // Exact Vision outerLips polygons for natural makeup
  let eyePolygons: [[CGPoint]]     // Exact Vision leftEye/rightEye polygons for subtle eye sparkle
  let noseRects: [CGRect]          // Nose bridge rects for subtle Studio Dodge contour
  let personMask: CIImage?
}

public class PressImageEngineModule: Module {
  private let srgbSpace = CGColorSpace(name: CGColorSpace.sRGB)!
  private let linearSRGBSpace = CGColorSpace(name: CGColorSpace.extendedLinearSRGB)!
  private lazy var ciContext: CIContext = {
    CIContext(options: [
      .workingColorSpace: linearSRGBSpace,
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

    do {
      try handler.perform([faceReq, textReq])
    } catch {
      return DetectedRegions(
        faceRects: [],
        lockRects: [],
        colorExcludeRects: [],
        textRects: [],
        lipPolygons: [],
        eyePolygons: [],
        noseRects: [],
        personMask: nil
      )
    }

    var faceRects: [CGRect] = []
    var lockRects: [CGRect] = []
    var colorExcludeRects: [CGRect] = []
    var lipPolygons: [[CGPoint]] = []
    var eyePolygons: [[CGPoint]] = []
    var noseRects: [CGRect] = []

    func landmarkPoints(_ reg: VNFaceLandmarkRegion2D, in pxRect: CGRect) -> [CGPoint] {
      return reg.normalizedPoints.map { p in
        CGPoint(x: pxRect.minX + p.x * pxRect.width, y: pxRect.minY + p.y * pxRect.height)
      }
    }

    func landmarkRect(_ reg: VNFaceLandmarkRegion2D, in pxRect: CGRect, padFrac: CGFloat) -> CGRect? {
      let pts = landmarkPoints(reg, in: pxRect)
      guard !pts.isEmpty else { return nil }
      var minX = CGFloat.greatestFiniteMagnitude
      var minY = CGFloat.greatestFiniteMagnitude
      var maxX = -CGFloat.greatestFiniteMagnitude
      var maxY = -CGFloat.greatestFiniteMagnitude
      for p in pts {
        minX = min(minX, p.x); minY = min(minY, p.y)
        maxX = max(maxX, p.x); maxY = max(maxY, p.y)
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
          let colorProtected: [VNFaceLandmarkRegion2D?] = [lm.leftEye, lm.rightEye, lm.leftEyebrow, lm.rightEyebrow, lm.outerLips]
          for reg in colorProtected.compactMap({ $0 }) {
            if let r = landmarkRect(reg, in: pxRect, padFrac: 0.022) {
              colorExcludeRects.append(r)
              lockRects.append(r)
            }
          }
          if let lips = lm.outerLips {
            let pts = landmarkPoints(lips, in: pxRect)
            if pts.count >= 3 { lipPolygons.append(pts) }
          }
          if let le = lm.leftEye {
            let pts = landmarkPoints(le, in: pxRect)
            if pts.count >= 3 { eyePolygons.append(pts) }
          }
          if let re = lm.rightEye {
            let pts = landmarkPoints(re, in: pxRect)
            if pts.count >= 3 { eyePolygons.append(pts) }
          }
          if let nose = lm.nose, let nr = landmarkRect(nose, in: pxRect, padFrac: 0.025) {
            lockRects.append(nr)
            noseRects.append(nr)
          }
        } else {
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

    return DetectedRegions(
      faceRects: faceRects,
      lockRects: lockRects,
      colorExcludeRects: colorExcludeRects,
      textRects: textRects,
      lipPolygons: lipPolygons,
      eyePolygons: eyePolygons,
      noseRects: noseRects,
      personMask: nil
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

  private struct LightingStats {
    let p10: Double             // Dark shadow floor (10th percentile luminance, 0..1)
    let p50: Double             // Midtone environment brightness (median luminance, 0..1)
    let p90: Double             // Bright highlight ceiling (90th percentile luminance, 0..1)
    let lowLightFactor: Double  // 0.0 = well-lit daylight -> 1.0 = dim / indoor low-light
  }

  /// Measure 10th / 50th / 90th luminance percentiles on a fast 32x32 sRGB sample BEFORE all edits.
  private func measureLightingStats(of image: CIImage, preset: String) -> LightingStats {
    let grid = 32
    let sx = CGFloat(grid) / max(1.0, image.extent.width)
    let sy = CGFloat(grid) / max(1.0, image.extent.height)
    let thumb = image
      .transformed(by: CGAffineTransform(scaleX: sx, y: sy))
      .cropped(to: CGRect(x: 0, y: 0, width: grid, height: grid))

    var bitmap = [UInt8](repeating: 0, count: grid * grid * 4)
    ciContext.render(
      thumb,
      toBitmap: &bitmap,
      rowBytes: grid * 4,
      bounds: CGRect(x: 0, y: 0, width: grid, height: grid),
      format: .RGBA8,
      colorSpace: srgbSpace
    )

    var lumas: [Double] = []
    lumas.reserveCapacity(grid * grid)
    var idx = 0
    while idx < bitmap.count {
      let r = Double(bitmap[idx]) / 255.0
      let g = Double(bitmap[idx + 1]) / 255.0
      let b = Double(bitmap[idx + 2]) / 255.0
      lumas.append(0.2126 * r + 0.7152 * g + 0.0722 * b)
      idx += 4
    }
    lumas.sort()
    guard !lumas.isEmpty else {
      return LightingStats(p10: 0.15, p50: 0.45, p90: 0.80, lowLightFactor: preset == "lowlight" ? 0.75 : 0.0)
    }

    let n = lumas.count
    let p10 = lumas[min(n - 1, Int(Double(n) * 0.10))]
    let p50 = lumas[min(n - 1, Int(Double(n) * 0.50))]
    let p90 = lumas[min(n - 1, Int(Double(n) * 0.90))]

    // Smooth low-light detector: 0.0 in bright light (p50 >= 0.44), ramps cleanly to 1.0 in dim indoor/night (p50 <= 0.26)
    var ll = 1.0 - smoothstep(0.26, 0.44, p50)
    if p10 < 0.12 && p50 < 0.42 {
      ll = max(ll, 0.40)
    }
    if preset == "lowlight" {
      ll = max(ll, 0.70)
    }
    return LightingStats(p10: p10, p50: p50, p90: p90, lowLightFactor: max(0.0, min(1.0, ll)))
  }

  /// STEP 1 (FIRST): Respectful, Linear-light environment exposure balancing:
  /// - Only lifts dark shadows (Shadows ↑) when shadows are genuinely dark; keeps black suits/hair rich black.
  /// - Only pulls back bright highlights (Highlights ↓) when highlights are genuinely hot; keeps whites crisp white.
  /// - In "lowlight" ("Sự kiện tối"), gives extra shadow priority and gentle clean brightness lift for dim halls.
  private func applyAutoExposureBalance(image: CIImage, stats: LightingStats, opts: PressProcessOptions) -> CIImage {
    if !opts.autoLight {
      let shadowLevel = max(0.0, min(100.0, opts.shadowLift)) / 100.0
      let highlightLevel = max(0.0, min(100.0, opts.highlightRecover)) / 100.0
      guard shadowLevel > 0.005 || highlightLevel > 0.005 else { return image }

      let shadowAmt = shadowLevel * 0.72
      let highlightAmt = 1.0 - highlightLevel * 0.62
      return image.applyingFilter("CIHighlightShadowAdjust", parameters: [
        "inputShadowAmount": shadowAmt,
        "inputHighlightAmount": highlightAmt,
        "inputRadius": 2.5
      ]).cropped(to: image.extent)
    }
    var current = image
    let isLowLightPreset = (opts.preset == "lowlight")

    // 1. Gentle environment EV normalization
    var evAdjust = 0.0
    let targetMid = isLowLightPreset ? 0.44 : 0.38
    if stats.p50 < targetMid {
      let maxLift = isLowLightPreset ? 0.58 : 0.45
      let rawLift = min(maxLift, (targetMid - stats.p50) * (isLowLightPreset ? 1.65 : 1.45))
      let highlightCap = stats.p90 > 0.88 ? (isLowLightPreset ? 0.22 : 0.14) : (stats.p90 > 0.80 ? 0.34 : maxLift)
      evAdjust = min(rawLift, highlightCap)
    } else if stats.p50 > 0.65 {
      evAdjust = max(-0.35, (0.65 - stats.p50) * 1.25)
    }
    if isLowLightPreset && evAdjust < 0.14 && stats.p90 < 0.90 {
      evAdjust = max(evAdjust, 0.14)
    }
    if abs(evAdjust) > 0.02 {
      current = current.applyingFilter("CIExposureAdjust", parameters: [
        kCIInputEVKey: evAdjust
      ])
    }

    // 2. Surgical Shadows ↑ & Highlights ↓ (extra shadow priority in "Sự kiện tối")
    let darkNeed = max(0.0, min(1.0, (0.20 - stats.p10) / 0.18))
    let brightNeed = max(0.0, min(1.0, (stats.p90 - 0.78) / 0.18))

    var shadowAmt = 0.05 + darkNeed * 0.29       // 0.05 (well-lit) .. 0.34 (deep backlit shadows)
    let highlightAmt = 0.97 - brightNeed * 0.33  // 0.97 (clean whites) .. 0.64 (hot/blown highlights)
    if isLowLightPreset {
      shadowAmt = min(0.50, shadowAmt + 0.14)
    }

    current = current.applyingFilter("CIHighlightShadowAdjust", parameters: [
      "inputShadowAmount": shadowAmt,
      "inputHighlightAmount": highlightAmt,
      "inputRadius": 2.5
    ])

    // 3. Clean photographic tone curve anchored strictly at true black (0.0) & true white (1.0)
    let midPointY: CGFloat = isLowLightPreset ? 0.522 : 0.508
    current = current.applyingFilter("CIToneCurve", parameters: [
      "inputPoint0": CIVector(x: 0.0, y: 0.0),
      "inputPoint1": CIVector(x: 0.18, y: isLowLightPreset ? 0.192 : 0.176),
      "inputPoint2": CIVector(x: 0.50, y: midPointY),
      "inputPoint3": CIVector(x: 0.82, y: 0.832),
      "inputPoint4": CIVector(x: 1.0, y: 1.0)
    ])

    return current.cropped(to: image.extent)
  }

  /// Kelvin White Balance ("Nhiệt độ màu K", default 4800K in Sự kiện tối & Chân dung; 0 = keep original WB).
  /// Matches Canon/Sony/Lightroom camera Kelvin scale: 4800K slightly cools warm indoor lights vs 5500K neutral.
  private func applyColorTemperature(image: CIImage, opts: PressProcessOptions) -> CIImage {
    guard opts.colorTempK >= 2000.0 else { return image }
    let clampedK = max(2500.0, min(8500.0, opts.colorTempK))
    guard abs(clampedK - 5500.0) >= 25.0 else { return image }

    let shifted = image.applyingFilter("CITemperatureAndTint", parameters: [
      "inputNeutral": CIVector(x: CGFloat(clampedK), y: 0),
      "inputTargetNeutral": CIVector(x: 5500, y: 0)
    ]).cropped(to: image.extent)

    // Blend cleanly at 78% so strong Kelvin moves (e.g. 4800K) look natural and balanced like camera RAW WB
    let mixAlpha = CGFloat(0.78)
    let blendMask = CIImage(color: CIColor(red: mixAlpha, green: mixAlpha, blue: mixAlpha, alpha: 1.0))
      .cropped(to: image.extent)
    return shifted.applyingFilter("CIBlendWithMask", parameters: [
      kCIInputBackgroundImageKey: image,
      kCIInputMaskImageKey: blendMask
    ]).cropped(to: image.extent)
  }

  /// Atmospheric Dehaze ("Khử khói - mù", default 10%): removes indoor/stage smoke & outdoor haze veil cleanly
  /// via Linear shadow-veil toe trim + wide atmospheric contrast + subtle color restoration.
  private func applyDehaze(image: CIImage, opts: PressProcessOptions) -> CIImage {
    let level = max(0.0, min(100.0, opts.dehaze)) / 100.0
    guard level > 0.01 else { return image }

    let extent = image.extent
    let resScale = max(1.0, max(extent.width, extent.height) / 2048.0)

    // 1. Cut atmospheric haze veil cleanly in shadows without crushing true details
    let toeDrop = CGFloat(level * 0.048)
    var current = image.applyingFilter("CIToneCurve", parameters: [
      "inputPoint0": CIVector(x: 0.0, y: 0.0),
      "inputPoint1": CIVector(x: 0.18, y: max(0.08, 0.18 - toeDrop)),
      "inputPoint2": CIVector(x: 0.50, y: 0.50 - toeDrop * 0.35),
      "inputPoint3": CIVector(x: 0.82, y: 0.825),
      "inputPoint4": CIVector(x: 1.0, y: 1.0)
    ]).cropped(to: extent)

    // 2. Broad atmospheric clarity to penetrate stage smoke / fog
    current = current.applyingFilter("CIUnsharpMask", parameters: [
      "inputRadius": 34.0 * resScale,
      "inputIntensity": level * 0.42
    ]).cropped(to: extent)

    // 3. Restore haze-washed color richness gently
    current = current.applyingFilter("CIVibrance", parameters: [
      "inputAmount": level * 0.26
    ]).cropped(to: extent)

    return current
  }

  /// Subtle selective color vibrancy (default 5% for clean, rich natural press color).
  private func applyColorAdjustment(image: CIImage, opts: PressProcessOptions) -> CIImage {
    let colorLevel = max(0.0, min(100.0, opts.colorAdjust)) / 100.0
    guard colorLevel > 0.005 else { return image }

    var current = image.applyingFilter("CIColorControls", parameters: [
      "inputContrast": 1.0,
      "inputBrightness": 0.0,
      "inputSaturation": 1.0 + colorLevel * 0.16
    ])
    current = current.applyingFilter("CIVibrance", parameters: [
      "inputAmount": colorLevel * 0.55
    ])
    return current.cropped(to: image.extent)
  }

  /// Lightroom-calibrated Noise Reduction ("Khử nhiễu", default 80% -> ~0.0166; stronger clean grain removal in Sự kiện tối).
  private func applyDenoise(image: CIImage, opts: PressProcessOptions, regions: DetectedRegions) -> CIImage {
    let level = max(0.0, min(100.0, opts.denoise)) / 100.0
    guard level > 0.01 else { return image }

    let lowLightBoost = (opts.preset == "lowlight") ? 0.0045 : 0.0
    let denoised = image.applyingFilter("CINoiseReduction", parameters: [
      "inputNoiseLevel": 0.003 + level * 0.017 + lowLightBoost,
      "inputSharpness": 0.45
    ]).cropped(to: image.extent)

    var protectMask: CIImage? = nil
    if !regions.textRects.isEmpty {
      protectMask = buildMaskCIImage(
        size: image.extent.size,
        includeRects: regions.textRects,
        excludeRects: [],
        ovalInclude: false,
        feather: 4.0
      )
    }
    if !regions.lockRects.isEmpty,
       let faceFeatureMask = buildMaskCIImage(
         size: image.extent.size,
         includeRects: regions.lockRects,
         excludeRects: [],
         ovalInclude: true,
         feather: 5.0
       ) {
      if let existing = protectMask {
        protectMask = existing.applyingFilter("CIMaximumCompositing", parameters: [
          kCIInputBackgroundImageKey: faceFeatureMask
        ]).cropped(to: image.extent)
      } else {
        protectMask = faceFeatureMask
      }
    }

    if let mask = protectMask {
      return image.applyingFilter("CIBlendWithMask", parameters: [
        kCIInputBackgroundImageKey: denoised,
        kCIInputMaskImageKey: mask
      ]).cropped(to: image.extent)
    }
    return denoised
  }

  /// Detect foreground subject mask (people + faces + banner text) at output resolution so Sharpening,
  /// Texture, and Clarity focus full crispness on the subject while keeping the background clean & noise-free.
  /// Returns nil for non-person scenes (landscapes/architecture) so full-frame sharpening applies automatically.
  private func detectSubjectMask(in image: CIImage, regions: DetectedRegions) -> CIImage? {
    let extent = image.extent
    let w = extent.width
    let h = extent.height

    var subjectMask: CIImage? = nil
    if #available(iOS 15.0, *) {
      let segReq = VNGeneratePersonSegmentationRequest()
      segReq.qualityLevel = .accurate
      segReq.outputPixelFormat = kCVPixelFormatType_OneComponent8
      let handler = VNImageRequestHandler(ciImage: image, options: [:])
      if (try? handler.perform([segReq])) != nil,
         let pb = segReq.results?.first?.pixelBuffer {
        let raw = CIImage(cvPixelBuffer: pb)
        let sx = w / max(1.0, raw.extent.width)
        let sy = h / max(1.0, raw.extent.height)
        let scaled = raw
          .transformed(by: CGAffineTransform(scaleX: sx, y: sy))
          .cropped(to: extent)

        // Check coverage: if < 2% of frame is a person (e.g. architecture/wide scene), skip person-only masking
        let avg = scaled.applyingFilter("CIAreaAverage", parameters: [
          kCIInputExtentKey: CIVector(cgRect: extent)
        ])
        var px = [UInt8](repeating: 0, count: 4)
        ciContext.render(
          avg,
          toBitmap: &px,
          rowBytes: 4,
          bounds: CGRect(x: 0, y: 0, width: 1, height: 1),
          format: .RGBA8,
          colorSpace: srgbSpace
        )
        let coverage = Double(px[0]) / 255.0
        if coverage >= 0.02 {
          subjectMask = scaled
        }
      }
    }

    // Union detected banner/podium text & faces so text and faces ALWAYS receive 100% subject sharpness
    if let base = subjectMask {
      let extraRects = regions.textRects + regions.faceRects
      if !extraRects.isEmpty,
         let extraMask = buildMaskCIImage(size: extent.size, includeRects: extraRects, excludeRects: [], ovalInclude: false, feather: 5.0) {
        subjectMask = base.applyingFilter("CIMaximumCompositing", parameters: [
          kCIInputBackgroundImageKey: extraMask
        ]).cropped(to: extent)
      }
      return subjectMask?
        .clampedToExtent()
        .applyingGaussianBlur(sigma: 6.0)
        .cropped(to: extent)
    }

    return nil
  }

  /// Helper to blend an enhanced image with a base image using subjectMask (1.0 on subject, bgWeight on background).
  private func blendWithSubjectMask(
    enhanced: CIImage,
    base: CIImage,
    subjectMask: CIImage?,
    bgWeight: CGFloat
  ) -> CIImage {
    guard let mask = subjectMask else { return enhanced }
    // Remap mask [0, 1] -> [bgWeight, 1.0] so background gets subtle clean enhancement and subject gets 100%
    let slope = 1.0 - bgWeight
    let remappedMask = mask.applyingFilter("CIColorMatrix", parameters: [
      "inputRVector": CIVector(x: slope, y: 0, z: 0, w: 0),
      "inputGVector": CIVector(x: 0, y: slope, z: 0, w: 0),
      "inputBVector": CIVector(x: 0, y: 0, z: slope, w: 0),
      "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1),
      "inputBiasVector": CIVector(x: bgWeight, y: bgWeight, z: bgWeight, w: 0)
    ]).cropped(to: base.extent)

    return enhanced.applyingFilter("CIBlendWithMask", parameters: [
      kCIInputBackgroundImageKey: base,
      kCIInputMaskImageKey: remappedMask
    ]).cropped(to: base.extent)
  }

  /// FINAL STEP (AFTER RESIZE): Subject-Selective Clarity + Texture + Multi-Scale Sharpening
  /// - Clarity ("Độ trong nổi khối", default 25%): Local midtone 3D contrast (radius ~18px), clears indoor haze.
  /// - Texture ("Chi tiết bề mặt", default 30%): Medium-fine surface detail (radius ~2.6px) for hair, fabric, eyes & text.
  /// - Sharpen ("Làm nét chủ thể", default 80%): Dual-stage crisp acutance focused 100% on Subject & Text, 22% on background.
  private func applySubjectDetailAndSharpen(
    image: CIImage,
    opts: PressProcessOptions,
    regions: DetectedRegions
  ) -> CIImage {
    let clarityLevel = max(0.0, min(100.0, opts.clarity)) / 100.0
    let textureLevel = max(0.0, min(100.0, opts.texture)) / 100.0
    let sharpenLevel = max(0.0, min(100.0, opts.sharpen)) / 100.0
    guard clarityLevel > 0.01 || textureLevel > 0.01 || sharpenLevel > 0.01 else { return image }

    let extent = image.extent
    let resScale = max(1.0, max(extent.width, extent.height) / 2048.0)
    let subjectMask = detectSubjectMask(in: image, regions: regions)
    var current = image

    // 1. Clarity ("Độ trong nổi khối") — large-radius local midtone contrast (100% subject, 40% background)
    if clarityLevel > 0.01 {
      let clarified = current.applyingFilter("CIUnsharpMask", parameters: [
        "inputRadius": 18.0 * resScale,
        "inputIntensity": clarityLevel * 0.52
      ]).cropped(to: extent)
      current = blendWithSubjectMask(enhanced: clarified, base: current, subjectMask: subjectMask, bgWeight: 0.40)
    }

    // 2. Texture ("Chi tiết bề mặt") — crisp medium-fine surface detail (100% subject, 25% background)
    if textureLevel > 0.01 {
      let textured = current.applyingFilter("CIUnsharpMask", parameters: [
        "inputRadius": 2.6 * resScale,
        "inputIntensity": textureLevel * 0.72
      ]).cropped(to: extent)
      current = blendWithSubjectMask(enhanced: textured, base: current, subjectMask: subjectMask, bgWeight: 0.25)
    }

    // 3. Subject-Selective Sharpening ("Làm nét chủ thể") — unmistakable crispness on subject & text (100% subject, 22% background)
    if sharpenLevel > 0.01 {
      var sharpened = current.applyingFilter("CIUnsharpMask", parameters: [
        "inputRadius": 1.15 * resScale,
        "inputIntensity": 0.14 + sharpenLevel * 0.56
      ]).cropped(to: extent)

      sharpened = sharpened.applyingFilter("CISharpenLuminance", parameters: [
        "inputSharpness": 0.18 + sharpenLevel * 0.62,
        "inputRadius": 0.90 * resScale
      ]).cropped(to: extent)

      current = blendWithSubjectMask(enhanced: sharpened, base: current, subjectMask: subjectMask, bgWeight: 0.22)
    }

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

  /// Lightroom-Style Natural Skin Pass (ZERO cutout halo, ZERO artificial white-pink tint):
  /// 1) "Giảm đỏ, vàng ở da khi thiếu sáng": When low-light (lowLightFactor > 0.05), gently calms ONLY muddy
  ///    excess indoor yellow (b* > 18.5) and flushed excess red (a* > 15.0) back to natural human skin.
  /// 2) "Sáng da" (Lightroom HSL Orange Luminance, default +20%): Smoothly lifts luminance of orange/skin tones
  ///    while preserving 100% authentic Hue — zero person-mask halo around hair, ears, or collars!
  private func processSkinColorPixel(
    r: Double,
    g: Double,
    b: Double,
    brightenLevel: Double,
    lowLightFactor: Double
  ) -> (r: Double, g: Double, b: Double) {
    guard brightenLevel > 1e-4 || lowLightFactor > 0.05 else { return (r, g, b) }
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
    let lab = rgbToLab(r: r, g: g, b: b)

    var aOut = lab.a
    var bOut = lab.b

    // 1. Low-light anti-red / anti-yellow on skin ONLY (subtle & natural, never turns fake pink/grey)
    if lowLightFactor > 0.05 {
      let wH = smoothstep(-10.0, 2.0, hSigned) * (1.0 - smoothstep(40.0, 52.0, hSigned))
      let wS = smoothstep(0.10, 0.22, s) * (1.0 - smoothstep(0.65, 0.80, s))
      let wL = smoothstep(26.0, 42.0, lab.L) * (1.0 - smoothstep(90.0, 98.0, lab.L))
      let wRB = smoothstep(0.03, 0.08, r - b)
      var skinW = wH * wS * wL * wRB
      if skinW > 1e-4 {
        let lipLike = (1.0 - smoothstep(2.0, 12.0, hSigned))
          * smoothstep(0.24, 0.42, s)
          * (1.0 - smoothstep(48.0, 62.0, lab.L))
        skinW *= (1.0 - 0.88 * lipLike)
        if skinW > 1e-4 {
          if bOut > 18.5 {
            bOut = 18.5 + (bOut - 18.5) * (1.0 - 0.42 * lowLightFactor * skinW)
          }
          if aOut > 15.0 {
            aOut = 15.0 + (aOut - 15.0) * (1.0 - 0.45 * lowLightFactor * skinW)
          }
        }
      }
    }

    // 2. Smooth Lightroom HSL Orange Luminance ("Sáng da", default +20% -> ~+4 L* clean lift)
    var lOut = lab.L
    if brightenLevel > 1e-4 {
      let owH = smoothstep(2.0, 15.0, hSigned) * (1.0 - smoothstep(38.0, 52.0, hSigned))
      let owS = smoothstep(0.10, 0.22, s) * (1.0 - smoothstep(0.72, 0.86, s))
      let owL = smoothstep(26.0, 42.0, lab.L) * (1.0 - smoothstep(88.0, 96.0, lab.L))
      let ow = owH * owS * owL
      if ow > 1e-4 {
        let headroom = max(0.0, (94.0 - lab.L) / 42.0)
        let lLift = (brightenLevel * 22.0) * min(1.10, headroom) * ow
        lOut = min(94.5, lab.L + lLift)
        let chromaScale = 1.0 - 0.08 * smoothstep(80.0, 94.0, lOut) * brightenLevel * ow
        aOut *= chromaScale
        bOut *= chromaScale
      }
    }

    if abs(lOut - lab.L) < 1e-4 && abs(aOut - lab.a) < 1e-4 && abs(bOut - lab.b) < 1e-4 {
      return (r, g, b)
    }
    return labToRgb(L: lOut, a: aOut, b: bOut)
  }

  /// Build a 33x33x33 sRGB 3D Color Cube for ultra-fast Apple GPU Orange skin brightening + low-light de-cast.
  private func buildSkinColorCubeData(dim: Int = 33, brightenLevel: Double, lowLightFactor: Double) -> Data {
    var cube = [Float](repeating: 0, count: dim * dim * dim * 4)
    let denom = Double(dim - 1)
    var offset = 0
    for bIdx in 0..<dim {
      let b = Double(bIdx) / denom
      for gIdx in 0..<dim {
        let g = Double(gIdx) / denom
        for rIdx in 0..<dim {
          let r = Double(rIdx) / denom
          let out = processSkinColorPixel(
            r: r,
            g: g,
            b: b,
            brightenLevel: brightenLevel,
            lowLightFactor: lowLightFactor
          )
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

  /// Natural Journalism Skin Engine:
  /// - Stage A ("Sáng da" +20% & "Giảm đỏ, vàng khi thiếu sáng"): Global smooth Lightroom HSL 3D LUT —
  ///   ZERO person-cutout halo, ZERO boxes, 100% real skin hue.
  /// - Stage B ("Mịn da" 80%): Texture-preserving edge-aware polish (light edge-preserving denoise + very gentle
  ///   14% low-frequency tone evening strictly inside skin pixels) so pores, eyes, brows & hair stay tack-sharp!
  private func applyCanonSkinSmoothing(
    image: CIImage,
    opts: PressProcessOptions,
    regions: DetectedRegions,
    lowLightFactor: Double
  ) -> CIImage {
    let brightenLevel = max(0.0, min(100.0, opts.skinBrighten)) / 100.0
    let smoothLevel = max(0.0, min(100.0, opts.skinSmooth)) / 100.0
    let activeLowLight = opts.reduceLowLightCast ? lowLightFactor : 0.0
    guard brightenLevel > 0.005 || activeLowLight > 0.05 || smoothLevel > 0.01 else { return image }

    let extent = image.extent
    let size = extent.size
    var current = image

    // --- STAGE A: LIGHTROOM-STYLE ORANGE SÁNG DA (+20%) & LOW-LIGHT ANTI-RED/YELLOW (HALO-FREE) ---
    if brightenLevel > 0.005 || activeLowLight > 0.05 {
      let dim = 33
      let cubeData = buildSkinColorCubeData(
        dim: dim,
        brightenLevel: brightenLevel,
        lowLightFactor: activeLowLight
      )
      current = current.applyingFilter("CIColorCubeWithColorSpace", parameters: [
        "inputCubeDimension": dim,
        "inputCubeData": cubeData,
        "inputColorSpace": srgbSpace
      ]).cropped(to: extent)
    }

    // --- STAGE B: TEXTURE-PRESERVING MỊN DA (GIỮ VÂN DA SẮC NÉT, KHÔNG LÀM MỜ NHỰA) ---
    if smoothLevel > 0.01, !regions.faceRects.isEmpty {
      let faceNeckRects: [CGRect] = regions.faceRects.map { r in
        CGRect(
          x: r.minX - r.width * 0.12,
          y: max(0, r.minY - r.height * 0.38),
          width: r.width * 1.24,
          height: r.height * 1.50
        )
      }
      let smoothFeather = max(10.0, min(size.width, size.height) * 0.015)
      if let faceZoneMask = buildMaskCIImage(
        size: size,
        includeRects: faceNeckRects,
        excludeRects: regions.lockRects + regions.textRects,
        ovalInclude: true,
        feather: smoothFeather
      ) {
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

        // 1) Edge-preserving micro-polish (smooths uneven pores/blotches without blurring sharp contours)
        let resScale = max(1.0, max(size.width, size.height) / 2048.0)
        let edgePolished = current.applyingFilter("CINoiseReduction", parameters: [
          "inputNoiseLevel": 0.012 * smoothLevel,
          "inputSharpness": 0.35
        ]).cropped(to: extent)

        // 2) Very subtle low-frequency tone evenness (14% at 80% slider) — preserves fine natural skin texture!
        let softTone = edgePolished
          .clampedToExtent()
          .applyingGaussianBlur(sigma: 1.8 * resScale)
          .cropped(to: extent)

        let toneMix = CGFloat(0.18 * smoothLevel)
        let toneMask = combinedSmoothMask.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: toneMix, y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: toneMix, z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: toneMix, w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ])

        let skinPolished = softTone.applyingFilter("CIBlendWithMask", parameters: [
          kCIInputBackgroundImageKey: edgePolished,
          kCIInputMaskImageKey: toneMask
        ]).cropped(to: extent)

        let masterStrength = CGFloat(0.55 * smoothLevel)
        let scaledSkinMask = combinedSmoothMask.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: masterStrength, y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: masterStrength, z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: masterStrength, w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ])

        current = skinPolished.applyingFilter("CIBlendWithMask", parameters: [
          kCIInputBackgroundImageKey: current,
          kCIInputMaskImageKey: scaledSkinMask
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

  /// Render soft-feathered exact closed polygons (e.g. Vision outerLips / leftEye / rightEye) into a grayscale CIImage mask.
  private func buildPolygonMaskCIImage(size: CGSize, polygons: [[CGPoint]], feather: CGFloat) -> CIImage? {
    guard !polygons.isEmpty else { return nil }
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
    for poly in polygons {
      guard poly.count >= 3 else { continue }
      ctx.beginPath()
      ctx.move(to: poly[0])
      for pt in poly.dropFirst() {
        ctx.addLine(to: pt)
      }
      ctx.closePath()
      ctx.fillPath()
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

  /// Portrait Retouching Suite ("Chân dung" — strictly deterministic, zero geometry distortion, zero boxes):
  /// 1) Nhặt mụn (blemishRemoval, default 50%): Median + Lighten spot-healing strictly inside skin pixels to heal dark/red spots.
  /// 2) Đánh khối mặt (faceContour, default 30%): Subtle Studio Dodge (nose bridge, center forehead, chin) & Burn (jaw/temples).
  /// 3) Trang điểm (makeup, default 30%): Exact lip polygon natural rose tint, ultra-soft cheek blush & subtle eye sparkle.
  private func applyPortraitRetouch(image: CIImage, opts: PressProcessOptions, regions: DetectedRegions) -> CIImage {
    let blemishLevel = max(0.0, min(100.0, opts.blemishRemoval)) / 100.0
    let contourLevel = max(0.0, min(100.0, opts.faceContour)) / 100.0
    let makeupLevel = max(0.0, min(100.0, opts.makeup)) / 100.0
    guard blemishLevel > 0.01 || contourLevel > 0.01 || makeupLevel > 0.01 else { return image }
    guard !regions.faceRects.isEmpty else { return image }

    let extent = image.extent
    let size = extent.size
    var current = image

    // Compute pixel-level skin mask once for blemish, contour & blush gating
    let maskDim = 17
    let skinMaskData = buildSkinMaskCubeData(dim: maskDim)
    let pixelSkinMask = current.applyingFilter("CIColorCubeWithColorSpace", parameters: [
      "inputCubeDimension": maskDim,
      "inputCubeData": skinMaskData,
      "inputColorSpace": srgbSpace
    ]).cropped(to: extent)

    // 1. XOÁ MỤN, MỤN RUỒI (Deterministic spot-healing for both red acne & small dark moles inside smoothable face skin)
    if blemishLevel > 0.01 {
      let resScale = max(1.0, max(size.width, size.height) / 2048.0)
      let feather = max(8.0, min(size.width, size.height) * 0.014)
      if let faceSkinZone = buildMaskCIImage(
        size: size,
        includeRects: regions.faceRects,
        excludeRects: regions.lockRects + regions.textRects,
        ovalInclude: true,
        feather: feather
      ) {
        // Close tiny dark mole holes inside skin regions while keeping eyes/eyebrows/lips/hair excluded by faceSkinZone
        let dilatedSkinMask = pixelSkinMask
          .clampedToExtent()
          .applyingFilter("CIMorphologyMaximum", parameters: [
            kCIInputRadiusKey: 4.0 * resScale
          ])
          .cropped(to: extent)

        let spotMask = faceSkinZone.applyingFilter("CIMultiplyCompositing", parameters: [
          kCIInputBackgroundImageKey: dilatedSkinMask
        ]).cropped(to: extent)

        // Multi-pass median heals small dark moles & red pimples while keeping facial contours sharp
        let med1 = current.applyingFilter("CIMedianFilter").cropped(to: extent)
        let med2 = med1.applyingFilter("CIMedianFilter").cropped(to: extent)
        let med3 = med2.applyingFilter("CIMedianFilter").cropped(to: extent)
        let healedSpots = med3.applyingFilter("CILightenBlendMode", parameters: [
          kCIInputBackgroundImageKey: current
        ]).cropped(to: extent)

        let strength = CGFloat(blemishLevel * 0.78)
        let scaledSpotMask = spotMask.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: strength, y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: strength, z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: strength, w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ])

        current = healedSpots.applyingFilter("CIBlendWithMask", parameters: [
          kCIInputBackgroundImageKey: current,
          kCIInputMaskImageKey: scaledSpotMask
        ]).cropped(to: extent)
      }
    }

    // 2. ĐÁNH KHỐI MẶT (Subtle Studio Dodge & Burn — brightens nose bridge/forehead/chin, sculpts outer jaw/temples)
    if contourLevel > 0.01 {
      var dodgeRects: [CGRect] = []
      var burnRects: [CGRect] = []
      for f in regions.faceRects {
        // Center forehead highlight
        dodgeRects.append(CGRect(
          x: f.minX + f.width * 0.30,
          y: f.minY + f.height * 0.72,
          width: f.width * 0.40,
          height: f.height * 0.18
        ))
        // Nose bridge highlight
        dodgeRects.append(CGRect(
          x: f.minX + f.width * 0.43,
          y: f.minY + f.height * 0.36,
          width: f.width * 0.14,
          height: f.height * 0.28
        ))
        // Center chin subtle highlight
        dodgeRects.append(CGRect(
          x: f.minX + f.width * 0.36,
          y: f.minY + f.height * 0.04,
          width: f.width * 0.28,
          height: f.height * 0.12
        ))
        // Left & right outer cheek/jawline subtle contour shadow
        burnRects.append(CGRect(
          x: f.minX - f.width * 0.02,
          y: f.minY + f.height * 0.12,
          width: f.width * 0.20,
          height: f.height * 0.46
        ))
        burnRects.append(CGRect(
          x: f.maxX - f.width * 0.18,
          y: f.minY + f.height * 0.12,
          width: f.width * 0.20,
          height: f.height * 0.46
        ))
      }

      let contourFeather = max(14.0, min(size.width, size.height) * 0.022)
      if let dodgeZone = buildMaskCIImage(
        size: size,
        includeRects: dodgeRects,
        excludeRects: regions.colorExcludeRects + regions.textRects,
        ovalInclude: true,
        feather: contourFeather
      ) {
        let dodgeMask = dodgeZone.applyingFilter("CIMultiplyCompositing", parameters: [
          kCIInputBackgroundImageKey: pixelSkinMask
        ]).cropped(to: extent)
        let dodged = current.applyingFilter("CIExposureAdjust", parameters: [
          kCIInputEVKey: 0.24 * contourLevel
        ]).cropped(to: extent)
        let dStrength = CGFloat(0.65)
        let scaledDodge = dodgeMask.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: dStrength, y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: dStrength, z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: dStrength, w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ])
        current = dodged.applyingFilter("CIBlendWithMask", parameters: [
          kCIInputBackgroundImageKey: current,
          kCIInputMaskImageKey: scaledDodge
        ]).cropped(to: extent)
      }

      if let burnZone = buildMaskCIImage(
        size: size,
        includeRects: burnRects,
        excludeRects: regions.colorExcludeRects + regions.textRects,
        ovalInclude: true,
        feather: contourFeather
      ) {
        let burnMask = burnZone.applyingFilter("CIMultiplyCompositing", parameters: [
          kCIInputBackgroundImageKey: pixelSkinMask
        ]).cropped(to: extent)
        let burned = current.applyingFilter("CIExposureAdjust", parameters: [
          kCIInputEVKey: -0.22 * contourLevel
        ]).cropped(to: extent)
        let bStrength = CGFloat(0.60)
        let scaledBurn = burnMask.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: bStrength, y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: bStrength, z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: bStrength, w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ])
        current = burned.applyingFilter("CIBlendWithMask", parameters: [
          kCIInputBackgroundImageKey: current,
          kCIInputMaskImageKey: scaledBurn
        ]).cropped(to: extent)
      }
    }

    // 3. TRANG ĐIỂM TỰ NHIÊN (Môi hồng tươi theo viền môi thật + má hồng siêu mềm + sáng mắt)
    if makeupLevel > 0.01 {
      // 3a. Exact lip polygon vitality (rosy healthy lips without box edges)
      if !regions.lipPolygons.isEmpty,
         let lipMask = buildPolygonMaskCIImage(size: size, polygons: regions.lipPolygons, feather: 3.0) {
        var rosyLips = current.applyingFilter("CIColorControls", parameters: [
          "inputSaturation": 1.0 + makeupLevel * 0.26,
          "inputBrightness": 0.0,
          "inputContrast": 1.03
        ]).cropped(to: extent)
        rosyLips = rosyLips.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: CGFloat(1.0 + 0.09 * makeupLevel), y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: CGFloat(1.0 - 0.04 * makeupLevel), z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: CGFloat(1.0 - 0.02 * makeupLevel), w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ]).cropped(to: extent)

        let lipMix = CGFloat(0.55 * makeupLevel)
        let scaledLipMask = lipMask.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: lipMix, y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: lipMix, z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: lipMix, w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ])
        current = rosyLips.applyingFilter("CIBlendWithMask", parameters: [
          kCIInputBackgroundImageKey: current,
          kCIInputMaskImageKey: scaledLipMask
        ]).cropped(to: extent)
      }

      // 3b. Ultra-soft natural rose cheek blush (gated by pixelSkinMask so hair/glasses stay untouched)
      var blushRects: [CGRect] = []
      for f in regions.faceRects {
        blushRects.append(CGRect(
          x: f.minX + f.width * 0.14,
          y: f.minY + f.height * 0.34,
          width: f.width * 0.22,
          height: f.height * 0.16
        ))
        blushRects.append(CGRect(
          x: f.minX + f.width * 0.64,
          y: f.minY + f.height * 0.34,
          width: f.width * 0.22,
          height: f.height * 0.16
        ))
      }
      let blushFeather = max(14.0, min(size.width, size.height) * 0.024)
      if let blushZone = buildMaskCIImage(
        size: size,
        includeRects: blushRects,
        excludeRects: regions.colorExcludeRects + regions.textRects,
        ovalInclude: true,
        feather: blushFeather
      ) {
        let blushMask = blushZone.applyingFilter("CIMultiplyCompositing", parameters: [
          kCIInputBackgroundImageKey: pixelSkinMask
        ]).cropped(to: extent)
        let blushed = current.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: CGFloat(1.0 + 0.065 * makeupLevel), y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: CGFloat(1.0 - 0.015 * makeupLevel), z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: CGFloat(1.0 + 0.010 * makeupLevel), w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ]).cropped(to: extent)
        let blushMix = CGFloat(0.45 * makeupLevel)
        let scaledBlush = blushMask.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: blushMix, y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: blushMix, z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: blushMix, w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ])
        current = blushed.applyingFilter("CIBlendWithMask", parameters: [
          kCIInputBackgroundImageKey: current,
          kCIInputMaskImageKey: scaledBlush
        ]).cropped(to: extent)
      }

      // 3c. Subtle eye clarity & sparkle inside exact Vision eye polygons
      if !regions.eyePolygons.isEmpty,
         let eyeMask = buildPolygonMaskCIImage(size: size, polygons: regions.eyePolygons, feather: 2.5) {
        var brightEyes = current.applyingFilter("CIExposureAdjust", parameters: [
          kCIInputEVKey: 0.14 * makeupLevel
        ]).cropped(to: extent)
        brightEyes = brightEyes.applyingFilter("CISharpenLuminance", parameters: [
          "inputSharpness": 0.35 * makeupLevel,
          "inputRadius": 0.8
        ]).cropped(to: extent)
        let eyeMix = CGFloat(0.60 * makeupLevel)
        let scaledEyeMask = eyeMask.applyingFilter("CIColorMatrix", parameters: [
          "inputRVector": CIVector(x: eyeMix, y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: eyeMix, z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: eyeMix, w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
        ])
        current = brightEyes.applyingFilter("CIBlendWithMask", parameters: [
          kCIInputBackgroundImageKey: current,
          kCIInputMaskImageKey: scaledEyeMask
        ]).cropped(to: extent)
      }
    }

    return current
  }

  private func scaleRegions(_ r: DetectedRegions, sx: CGFloat, sy: CGFloat) -> DetectedRegions {
    func mapRects(_ list: [CGRect]) -> [CGRect] {
      return list.map { CGRect(x: $0.origin.x * sx, y: $0.origin.y * sy, width: $0.width * sx, height: $0.height * sy) }
    }
    func mapPolys(_ polys: [[CGPoint]]) -> [[CGPoint]] {
      return polys.map { poly in poly.map { CGPoint(x: $0.x * sx, y: $0.y * sy) } }
    }
    return DetectedRegions(
      faceRects: mapRects(r.faceRects),
      lockRects: mapRects(r.lockRects),
      colorExcludeRects: mapRects(r.colorExcludeRects),
      textRects: mapRects(r.textRects),
      lipPolygons: mapPolys(r.lipPolygons),
      eyePolygons: mapPolys(r.eyePolygons),
      noseRects: mapRects(r.noseRects),
      personMask: nil
    )
  }

  /// Extract clean, human-readable EXIF & technical metadata from an ImageIO properties dictionary.
  private func extractExifSummary(from props: [CFString: Any]?, fallbackColorSpace: String? = nil) -> [String: String] {
    var out: [String: String] = [:]
    guard let props = props else {
      if let cs = fallbackColorSpace { out["colorSpace"] = cs }
      return out
    }

    let tiff = props[kCGImagePropertyTIFFDictionary] as? [CFString: Any]
    let exif = props[kCGImagePropertyExifDictionary] as? [CFString: Any]

    if let make = (tiff?[kCGImagePropertyTIFFMake] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !make.isEmpty {
      out["cameraMake"] = make
    }
    if let model = (tiff?[kCGImagePropertyTIFFModel] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !model.isEmpty {
      out["cameraModel"] = model
    }
    if let sw = (tiff?[kCGImagePropertyTIFFSoftware] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !sw.isEmpty {
      out["software"] = sw
    }
    if let lens = (exif?[kCGImagePropertyExifLensModel] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !lens.isEmpty {
      out["lensModel"] = lens
    }

    if let fl = (exif?[kCGImagePropertyExifFocalLength] as? NSNumber)?.doubleValue, fl > 0 {
      if abs(fl.rounded() - fl) < 0.05 {
        out["focalLength"] = "\(Int(fl.rounded()))mm"
      } else {
        out["focalLength"] = String(format: "%.1fmm", fl)
      }
    }

    if let fn = (exif?[kCGImagePropertyExifFNumber] as? NSNumber)?.doubleValue, fn > 0 {
      out["fNumber"] = String(format: "f/%.1f", fn)
    }

    if let exp = (exif?[kCGImagePropertyExifExposureTime] as? NSNumber)?.doubleValue, exp > 0 {
      if exp >= 1.0 {
        out["exposureTime"] = String(format: "%.1fs", exp)
      } else {
        let denom = max(1, Int((1.0 / exp).rounded()))
        out["exposureTime"] = "1/\(denom)s"
      }
    }

    if let isoArr = exif?[kCGImagePropertyExifISOSpeedRatings] as? [NSNumber], let firstIso = isoArr.first {
      out["iso"] = "ISO \(firstIso.intValue)"
    } else if let isoNum = exif?[kCGImagePropertyExifISOSpeedRatings] as? NSNumber {
      out["iso"] = "ISO \(isoNum.intValue)"
    }

    if let dt = (exif?[kCGImagePropertyExifDateTimeOriginal] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !dt.isEmpty {
      out["dateTimeOriginal"] = dt
    } else if let dt2 = (tiff?[kCGImagePropertyTIFFDateTime] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !dt2.isEmpty {
      out["dateTimeOriginal"] = dt2
    }

    if let wb = (exif?[kCGImagePropertyExifWhiteBalance] as? NSNumber)?.intValue {
      out["whiteBalance"] = (wb == 0) ? "Tự động" : "Thủ công"
    }

    if let flash = (exif?[kCGImagePropertyExifFlash] as? NSNumber)?.intValue {
      out["flash"] = ((flash & 1) == 1) ? "Có bật" : "Không bật"
    }

    let dpiW = (props[kCGImagePropertyDPIWidth] as? NSNumber)?.doubleValue ?? 0
    let dpiH = (props[kCGImagePropertyDPIHeight] as? NSNumber)?.doubleValue ?? 0
    if dpiW > 0 && dpiH > 0 {
      out["dpi"] = "\(Int(dpiW.rounded())) × \(Int(dpiH.rounded())) DPI"
    }

    if let profileName = (props[kCGImagePropertyProfileName] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !profileName.isEmpty {
      out["colorSpace"] = profileName
    } else if let csCode = (exif?[kCGImagePropertyExifColorSpace] as? NSNumber)?.intValue {
      if csCode == 1 {
        out["colorSpace"] = "sRGB IEC61966-2.1"
      } else if csCode == 65535 {
        out["colorSpace"] = fallbackColorSpace ?? "Uncalibrated / Wide Gamut"
      }
    } else if let cs = fallbackColorSpace {
      out["colorSpace"] = cs
    }

    return out
  }

  private func processImage(inputUri: String, opts: PressProcessOptions) throws -> [String: Any] {
    let inputUrl = resolveFileURL(inputUri)
    let originalBytes = (try? FileManager.default.attributesOfItem(atPath: inputUrl.path)[.size] as? Int) ?? 0
    let isSmallPhoto = (originalBytes > 0 && originalBytes < 3 * 1024 * 1024)
    let effectiveLongEdge = isSmallPhoto ? 0 : opts.longEdge
    let effectiveJpegQuality = isSmallPhoto ? 100.0 : opts.jpegQuality

    let (loadedImage, sourceMetadata) = try loadSourceImageAndMetadata(from: inputUrl)

    let originalWidth = Int(loadedImage.extent.width.rounded())
    let originalHeight = Int(loadedImage.extent.height.rounded())
    let originalLongEdge = max(originalWidth, originalHeight)
    let sourceExifSummary = extractExifSummary(from: sourceMetadata)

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

    // STEP 1 (FIRST): Measure environment lighting and balance Shadows ↑ / Highlights ↓ in Linear space BEFORE all other edits
    let lightingStats = measureLightingStats(of: working, preset: opts.preset)
    working = applyAutoExposureBalance(image: working, stats: lightingStats, opts: opts)

    // STEP 2: Optional Kelvin White Balance ("Nhiệt độ màu K", default 4800K)
    working = applyColorTemperature(image: working, opts: opts)

    // STEP 3: Resize to target press long edge in Linear space BEFORE dehaze/denoise/skin/portrait/sharpen
    // When effectiveLongEdge == 0 ("Gốc", or auto-enforced for photos < 3MB), original resolution is preserved 100%.
    let preW = working.extent.width
    let preH = working.extent.height
    working = resizeIfNeeded(image: working, longEdge: effectiveLongEdge)
    if working.extent.width != preW || working.extent.height != preH {
      let sx = working.extent.width / max(1.0, preW)
      let sy = working.extent.height / max(1.0, preH)
      regions = scaleRegions(regions, sx: sx, sy: sy)
    }

    // STEP 4..9: Dehaze -> Color -> Denoise -> Skin -> Portrait/Blemish Retouch -> Subject Detail & Output Sharpen
    working = applyDehaze(image: working, opts: opts)
    working = applyColorAdjustment(image: working, opts: opts)
    working = applyDenoise(image: working, opts: opts, regions: regions)
    working = applyCanonSkinSmoothing(
      image: working,
      opts: opts,
      regions: regions,
      lowLightFactor: lightingStats.lowLightFactor
    )
    working = applyPortraitRetouch(image: working, opts: opts, regions: regions)
    working = applySubjectDetailAndSharpen(image: working, opts: opts, regions: regions)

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

    // Allow full 70..100% JPEG quality (auto-forced to 100% for input photos < 3MB)
    let clampedQualityPct = max(70.0, min(100.0, effectiveJpegQuality))
    let qualityFactor = clampedQualityPct / 100.0

    var saveProps: [CFString: Any] = [
      kCGImageDestinationLossyCompressionQuality: qualityFactor,
      kCGImagePropertyOrientation: 1,
      kCGImagePropertyDPIWidth: 300,
      kCGImagePropertyDPIHeight: 300
    ]

    if opts.preserveExif, let meta = sourceMetadata {
      let skipKeys: Set<CFString> = [
        kCGImagePropertyOrientation,
        kCGImagePropertyPixelWidth,
        kCGImagePropertyPixelHeight,
        kCGImagePropertyColorModel,
        kCGImagePropertyProfileName,
        kCGImagePropertyHasAlpha,
        kCGImagePropertyDepth
      ]
      for (k, v) in meta {
        if !skipKeys.contains(k) {
          saveProps[k] = v
        }
      }

      // Preserve source DPI if valid
      if let dpiW = (meta[kCGImagePropertyDPIWidth] as? NSNumber)?.doubleValue, dpiW >= 72 {
        saveProps[kCGImagePropertyDPIWidth] = dpiW
      }
      if let dpiH = (meta[kCGImagePropertyDPIHeight] as? NSNumber)?.doubleValue, dpiH >= 72 {
        saveProps[kCGImagePropertyDPIHeight] = dpiH
      }

      // Keep full EXIF dictionary and update final pixel dimensions + sRGB ColorSpace (1)
      var exifDict = (meta[kCGImagePropertyExifDictionary] as? [CFString: Any]) ?? [:]
      exifDict[kCGImagePropertyExifPixelXDimension] = cgRendered.width
      exifDict[kCGImagePropertyExifPixelYDimension] = cgRendered.height
      exifDict[kCGImagePropertyExifColorSpace] = 1
      saveProps[kCGImagePropertyExifDictionary] = exifDict

      var tiffDict = (meta[kCGImagePropertyTIFFDictionary] as? [CFString: Any]) ?? [:]
      tiffDict[kCGImagePropertyTIFFOrientation] = 1
      if tiffDict[kCGImagePropertyTIFFSoftware] == nil {
        tiffDict[kCGImagePropertyTIFFSoftware] = "Anh Bao Chi - Le Tien Dung"
      }
      saveProps[kCGImagePropertyTIFFDictionary] = tiffDict
    } else {
      saveProps[kCGImagePropertyExifDictionary] = [
        kCGImagePropertyExifPixelXDimension: cgRendered.width,
        kCGImagePropertyExifPixelYDimension: cgRendered.height,
        kCGImagePropertyExifColorSpace: 1
      ]
    }

    CGImageDestinationAddImage(dest, cgRendered, saveProps as CFDictionary)
    guard CGImageDestinationFinalize(dest) else {
      throw NSError(domain: "PressImageEngine", code: 1004, userInfo: [NSLocalizedDescriptionKey: "Lỗi ghi tệp JPG sRGB."])
    }

    let fileSize = (try? FileManager.default.attributesOfItem(atPath: outUrl.path)[.size] as? Int) ?? 0
    var outputMeta: [CFString: Any]? = nil
    if let outSrc = CGImageSourceCreateWithURL(outUrl as CFURL, nil) {
      outputMeta = CGImageSourceCopyPropertiesAtIndex(outSrc, 0, nil) as? [CFString: Any]
    }
    let outputExifSummary = extractExifSummary(from: outputMeta, fallbackColorSpace: "sRGB IEC61966-2.1")

    return [
      "outputUri": outUrl.absoluteString,
      "outputFilename": safeName,
      "outputBytes": fileSize,
      "width": cgRendered.width,
      "height": cgRendered.height,
      "outputLongEdge": max(cgRendered.width, cgRendered.height),
      "originalWidth": originalWidth,
      "originalHeight": originalHeight,
      "originalLongEdge": originalLongEdge,
      "originalBytes": originalBytes,
      "requestedLongEdge": effectiveLongEdge,
      "jpegQualityApplied": Int(clampedQualityPct.rounded()),
      "smallPhotoAutoMax": isSmallPhoto,
      "rotationAppliedDeg": rotationApplied,
      "facesLocked": regions.faceRects.count,
      "textRegionsLocked": regions.textRects.count,
      "iccProfile": "sRGB IEC61966-2.1",
      "sourceExif": sourceExifSummary,
      "outputExif": outputExifSummary
    ]
  }
}
