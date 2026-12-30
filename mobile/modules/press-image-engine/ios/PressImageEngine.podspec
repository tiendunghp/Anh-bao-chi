Pod::Spec.new do |s|
  s.name           = 'PressImageEngine'
  s.version        = '1.0.0'
  s.summary        = 'Native iOS deterministic journalistic photo engine (CoreImage + Vision + sRGB)'
  s.description    = 'On-device RAW/HEIC/JPG photo enhancement with safe auto-straighten, face/text masking, light/color/denoise/skin processing, optional watermark, and sRGB EXIF export.'
  s.author         = 'Le Tien Dung'
  s.homepage       = 'https://github.com/tiendunghp/Anh-bao-chi'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreImage', 'Vision', 'ImageIO', 'UIKit', 'UniformTypeIdentifiers'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = '**/*.{h,m,mm,swift}'
end
