import CoreImage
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
  let faceRects: [CGRect]       // Pixel coordinates (bottom-left CI origin)
  let lockRects: [CGRect]       // Eyes, eyebrows, nose, lips (never altered)
  let textRects: [CGRect]       // Press banner / backdrop text rectangles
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

    do {
      try handler.perform([faceReq, textReq])
    } catch {
      return DetectedRegions(faceRects: [], lockRects: [], textRects: [])
    }

    var faceRects: [CGRect] = []
    var lockRects: [CGRect] = []

    if let faces = faceReq.results {
      for face in faces {
        let bb = face.boundingBox
        let pxRect = CGRect(x: bb.origin.x * w, y: bb.origin.y * h, width: bb.size.width * w, height: bb.size.height * h)
        faceRects.append(pxRect)

        // Lock eyes, eyebrows, nose bridge, and lips strictly so facial identity never changes
        let eyeBand = CGRect(
          x: pxRect.minX + pxRect.width * 0.12,
          y: pxRect.minY + pxRect.height * 0.52,
          width: pxRect.width * 0.76,
          height: pxRect.height * 0.26
        )
        let noseMouthBand = CGRect(
          x: pxRect.minX + pxRect.width * 0.28,
          y: pxRect.minY + pxRect.height * 0.14,
          width: pxRect.width * 0.44,
          height: pxRect.height * 0.40
        )
        lockRects.append(eyeBand)
        lockRects.append(noseMouthBand)

        if let lm = face.landmarks {
          let regions: [VNFaceLandmarkRegion2D?] = [lm.leftEye, lm.rightEye, lm.leftEyebrow, lm.rightEyebrow, lm.nose, lm.outerLips]
          for reg in regions.compactMap({ $0 }) {
            let pts = reg.normalizedPoints
            guard !pts.isEmpty else { continue }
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
            let padX = max(5.0, pxRect.width * 0.035)
            let padY = max(5.0, pxRect.height * 0.035)
            lockRects.append(CGRect(x: minX - padX, y: minY - padY, width: (maxX - minX) + padX * 2, height: (maxY - minY) + padY * 2))
          }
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

    return DetectedRegions(faceRects: faceRects, lockRects: lockRects, textRects: textRects)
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
      ctx.fill(ex)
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

  /// Measure average RGB (0..1) inside the primary face skin region to adaptively neutralize yellow or excessive red casts.
  private func measureFaceAverageRGB(of image: CIImage, faceRects: [CGRect]) -> (r: Double, g: Double, b: Double) {
    guard let mainFace = faceRects.max(by: { ($0.width * $0.height) < ($1.width * $1.height) }) else {
      return (0.65, 0.52, 0.45)
    }
    let sampleRect = mainFace.insetBy(dx: mainFace.width * 0.22, dy: mainFace.height * 0.22).intersection(image.extent)
    guard !sampleRect.isEmpty else { return (0.65, 0.52, 0.45) }

    let avg = image.applyingFilter("CIAreaAverage", parameters: [
      kCIInputExtentKey: CIVector(cgRect: sampleRect)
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
    return (Double(bitmap[0]) / 255.0, Double(bitmap[1]) / 255.0, Double(bitmap[2]) / 255.0)
  }

  /// Canon-style white-pink smooth skin ("Mịn da", default 100%):
  /// - Smooths blemishes & uneven texture inside skin mask while strictly locking eyes, eyebrows, nose, lips & text.
  /// - Actively detects & removes yellow cast (da vàng) and excess red/flushed cast (da đỏ) -> clean bright white-pink skin (da trắng hồng).
  private func applyCanonSkinSmoothing(image: CIImage, opts: PressProcessOptions, regions: DetectedRegions) -> CIImage {
    let level = max(0.0, min(100.0, opts.skinSmooth)) / 100.0
    guard level > 0.01, !regions.faceRects.isEmpty else { return image }

    let feather = max(10.0, min(image.extent.width, image.extent.height) * 0.015)
    guard let skinMask = buildMaskCIImage(
      size: image.extent.size,
      includeRects: regions.faceRects,
      excludeRects: regions.lockRects + regions.textRects,
      ovalInclude: true,
      feather: feather
    ) else {
      return image
    }

    // 1. Analyze face color cast to detect yellow skin (high G relative to B) or overly red skin (R >> G)
    let skinAvg = measureFaceAverageRGB(of: image, faceRects: regions.faceRects)
    // Yellow cast metric: warm yellow/green tungsten light pushes G high while B drops far below G
    let yellowExcess = max(0.0, min(0.25, (skinAvg.g - skinAvg.b) - 0.04))
    // Red/flushed cast metric: sunburn or stage red light pushes R much higher than G
    let redExcess = max(0.0, min(0.25, (skinAvg.r - skinAvg.g) - 0.10))

    // 2. Clean skin smoothing (silky portrait polish while preserving face contour)
    let sigma = 3.6 + level * 3.2
    var canonSkin = image
      .clampedToExtent()
      .applyingGaussianBlur(sigma: sigma)
      .cropped(to: image.extent)

    // 3. De-saturate harsh yellow/red cast slightly on skin before lifting into clean white-pink
    let castPenalty = (yellowExcess + redExcess) * 0.75
    let skinSat = max(0.76, 1.0 - (0.08 + castPenalty) * level)
    let skinBright = (0.042 + 0.03 * level) * level
    canonSkin = canonSkin.applyingFilter("CIColorControls", parameters: [
      "inputSaturation": skinSat,
      "inputBrightness": skinBright,
      "inputContrast": 0.98
    ]).cropped(to: image.extent)

    // 4. Adaptive Anti-Yellow & Anti-Red matrix -> bright white-pink Canon skin (da trắng hồng)
    //    - If yellowExcess > 0: cut yellow-green G slightly & lift cool-clean B
    //    - If redExcess > 0: pull back harsh R while lifting clean G & B
    //    - Always add soft rosy-white luminance lift (R slightly > B >= G)
    let rGain = 1.0 + (0.048 - redExcess * 0.42) * level
    let gGain = 1.0 + (0.024 - yellowExcess * 0.28 + redExcess * 0.16) * level
    let bGain = 1.0 + (0.056 + yellowExcess * 0.52 + redExcess * 0.24) * level

    let rBias = (0.026 - redExcess * 0.08) * level
    let gBias = (0.018 - yellowExcess * 0.05) * level
    let bBias = (0.024 + yellowExcess * 0.09) * level

    canonSkin = canonSkin.applyingFilter("CIColorMatrix", parameters: [
      "inputRVector": CIVector(x: CGFloat(rGain), y: 0, z: 0, w: 0),
      "inputGVector": CIVector(x: 0, y: CGFloat(gGain), z: 0, w: 0),
      "inputBVector": CIVector(x: 0, y: 0, z: CGFloat(bGain), w: 0),
      "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1),
      "inputBiasVector": CIVector(x: CGFloat(rBias), y: CGFloat(gBias), z: CGFloat(bBias), w: 0)
    ]).cropped(to: image.extent)

    // Blend cleanly up to 62% at skinSmooth=100% strictly inside smoothable skin (eyes/eyebrows/nose/lips/text locked 100%)
    let strength = CGFloat(level * 0.62)
    let scaledMask = skinMask.applyingFilter("CIColorMatrix", parameters: [
      "inputRVector": CIVector(x: strength, y: 0, z: 0, w: 0),
      "inputGVector": CIVector(x: 0, y: strength, z: 0, w: 0),
      "inputBVector": CIVector(x: 0, y: 0, z: strength, w: 0),
      "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
    ])

    return canonSkin.applyingFilter("CIBlendWithMask", parameters: [
      kCIInputBackgroundImageKey: image,
      kCIInputMaskImageKey: scaledMask
    ]).cropped(to: image.extent)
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
