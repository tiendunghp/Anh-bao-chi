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
  @Field var colorAdjust: Double = 20.0
  @Field var denoiseSharpen: Double = 60.0
  @Field var skinSmooth: Double = 50.0
  @Field var longEdge: Int = 2048
  @Field var jpegQuality: Double = 88.0
  @Field var preserveExif: Bool = true
  @Field var watermarkEnabled: Bool = false
  @Field var watermarkType: String = "text"
  @Field var watermarkText: String = ""
  @Field var watermarkImageUri: String = ""
  @Field var watermarkPosition: String = "br"
  @Field var watermarkOpacity: Double = 80.0
  @Field var outputFilename: String = "AnhBaoChi_sRGB.jpg"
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
        rawFilter.boostAmount = 0.25
        rawFilter.luminanceNoiseReductionAmount = 0.18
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

        // Lock anatomical eye, nose, and mouth regions so identity never changes
        let eyeBand = CGRect(
          x: pxRect.minX + pxRect.width * 0.10,
          y: pxRect.minY + pxRect.height * 0.50,
          width: pxRect.width * 0.80,
          height: pxRect.height * 0.30
        )
        let noseMouthBand = CGRect(
          x: pxRect.minX + pxRect.width * 0.25,
          y: pxRect.minY + pxRect.height * 0.12,
          width: pxRect.width * 0.50,
          height: pxRect.height * 0.44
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
            let padX = max(6.0, pxRect.width * 0.04)
            let padY = max(6.0, pxRect.height * 0.04)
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

    // CGContext uses bottom-left origin just like CIImage & Vision!
    ctx.setFillColor(gray: 0.0, alpha: 1.0)
    ctx.fill(CGRect(x: 0, y: 0, width: size.width, height: size.height))

    ctx.setFillColor(gray: 1.0, alpha: 1.0)
    for r in includeRects {
      if ovalInclude {
        let expanded = r.insetBy(dx: -r.width * 0.04, dy: -r.height * 0.08)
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

  private func applyLightAndColor(image: CIImage, opts: PressProcessOptions) -> CIImage {
    var current = image

    // 1. Highlight & Shadow Recovery calibrated per journalistic preset
    let shadowAmt: Double
    let highlightAmt: Double
    let contrastBoost: Double
    let brightnessLift: Double
    switch opts.preset {
    case "lowlight":
      shadowAmt = 0.36
      highlightAmt = 0.90
      contrastBoost = 1.08
      brightnessLift = 0.045
    case "portrait":
      shadowAmt = 0.18
      highlightAmt = 0.94
      contrastBoost = 1.04
      brightnessLift = 0.025
    default: // standard
      shadowAmt = 0.24
      highlightAmt = 0.92
      contrastBoost = 1.06
      brightnessLift = 0.03
    }

    current = current.applyingFilter("CIHighlightShadowAdjust", parameters: [
      "inputShadowAmount": shadowAmt,
      "inputHighlightAmount": highlightAmt
    ])

    // 2. Editorial micro-contrast & clean brightness lift
    let colorLevel = max(0.0, min(100.0, opts.colorAdjust)) / 100.0
    current = current.applyingFilter("CIColorControls", parameters: [
      "inputContrast": contrastBoost,
      "inputBrightness": brightnessLift,
      "inputSaturation": 1.0 + colorLevel * 0.18
    ])

    // 3. Selective Vibrance (0-100%, default 20%) — boosts muted backdrops/clothing while protecting skin tones
    if colorLevel > 0.0 {
      current = current.applyingFilter("CIVibrance", parameters: [
        "inputAmount": colorLevel * 0.75
      ])
    }

    // 4. Subtle S-curve punch
    current = current.applyingFilter("CIToneCurve", parameters: [
      "inputPoint0": CIVector(x: 0.0, y: 0.0),
      "inputPoint1": CIVector(x: 0.25, y: 0.235),
      "inputPoint2": CIVector(x: 0.50, y: 0.515),
      "inputPoint3": CIVector(x: 0.75, y: 0.775),
      "inputPoint4": CIVector(x: 1.0, y: 1.0)
    ])

    return current.cropped(to: image.extent)
  }

  private func applyDenoiseAndSharpen(image: CIImage, opts: PressProcessOptions, regions: DetectedRegions) -> CIImage {
    let level = max(0.0, min(100.0, opts.denoiseSharpen)) / 100.0
    guard level > 0.01 else { return image }

    var current = image

    // Edge-preserving Noise Reduction
    let denoised = current.applyingFilter("CINoiseReduction", parameters: [
      "inputNoiseLevel": 0.012 + level * 0.036,
      "inputSharpness": 0.35 + level * 0.35
    ]).cropped(to: image.extent)

    let protectRects = regions.textRects + regions.lockRects
    if let protectMask = buildMaskCIImage(size: image.extent.size, includeRects: protectRects, excludeRects: [], ovalInclude: false, feather: 5.0) {
      // Keep original crisp pixels over text & eyes/mouth, denoised pixels everywhere else
      current = current.applyingFilter("CIBlendWithMask", parameters: [
        kCIInputBackgroundImageKey: denoised,
        kCIInputMaskImageKey: protectMask
      ]).cropped(to: image.extent)
    } else {
      current = denoised
    }

    // Crisp journalistic luminance sharpening (halo-free)
    current = current.applyingFilter("CISharpenLuminance", parameters: [
      "inputSharpness": 0.24 + level * 0.52,
      "inputRadius": 1.25
    ]).cropped(to: image.extent)

    return current
  }

  private func applySubtleSkinSmoothing(image: CIImage, opts: PressProcessOptions, regions: DetectedRegions) -> CIImage {
    let level = max(0.0, min(100.0, opts.skinSmooth)) / 100.0
    guard level > 0.01, !regions.faceRects.isEmpty else { return image }

    let feather = max(8.0, min(image.extent.width, image.extent.height) * 0.012)
    guard let skinMask = buildMaskCIImage(
      size: image.extent.size,
      includeRects: regions.faceRects,
      excludeRects: regions.lockRects + regions.textRects,
      ovalInclude: true,
      feather: feather
    ) else {
      return image
    }

    // Gentle low-frequency soft layer blended at max 38% so skin pores stay natural and eyes/mouth stay 100% locked
    let sigma = 2.8 + level * 2.4
    let soft = image
      .clampedToExtent()
      .applyingGaussianBlur(sigma: sigma)
      .cropped(to: image.extent)

    let strength = CGFloat(level * 0.38)
    let scaledMask = skinMask.applyingFilter("CIColorMatrix", parameters: [
      "inputRVector": CIVector(x: strength, y: 0, z: 0, w: 0),
      "inputGVector": CIVector(x: 0, y: strength, z: 0, w: 0),
      "inputBVector": CIVector(x: 0, y: 0, z: strength, w: 0),
      "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)
    ])

    return soft.applyingFilter("CIBlendWithMask", parameters: [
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

    let rendered = renderer.image { ctx in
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

    // Ensure final CGImage is tagged with true sRGB color space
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
    default: // br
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
        // Re-detect exact regions on straightened geometry so face/text masks stay pixel-accurate
        regions = detectRegions(in: working)
      }
    }

    working = applyLightAndColor(image: working, opts: opts)
    working = applyDenoiseAndSharpen(image: working, opts: opts, regions: regions)
    working = applySubtleSkinSmoothing(image: working, opts: opts, regions: regions)
    working = resizeIfNeeded(image: working, longEdge: opts.longEdge)

    guard var cgRendered = ciContext.createCGImage(working, from: working.extent, format: .RGBA8, colorSpace: srgbSpace) else {
      throw NSError(domain: "PressImageEngine", code: 1002, userInfo: [NSLocalizedDescriptionKey: "Không thể kết xuất ảnh sRGB."])
    }

    cgRendered = drawWatermarkIfEnabled(cgImage: cgRendered, opts: opts)

    let safeName = opts.outputFilename.isEmpty ? "AnhBaoChi_sRGB.jpg" : opts.outputFilename
    let uniqueName = "\(UUID().uuidString.prefix(6))_\(safeName)"
    let outUrl = FileManager.default.temporaryDirectory.appendingPathComponent(uniqueName)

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
