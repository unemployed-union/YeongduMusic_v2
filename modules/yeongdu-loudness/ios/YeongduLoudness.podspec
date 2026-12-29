Pod::Spec.new do |s|
  s.name = 'YeongduLoudness'
  s.version = '1.0.0'
  s.summary = 'Offline audio measurement for YeongduMusic'
  s.license = 'MIT'
  s.author = 'Yeongdu'
  s.homepage = 'https://expo.dev'
  s.source = { :git => 'https://github.com/expo/expo.git' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.{swift,c,h}'
  s.frameworks = 'AVFoundation', 'Network'
end
