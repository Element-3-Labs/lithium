Pod::Spec.new do |s|
  s.name           = 'BassTap'
  s.version        = '1.0.0'
  s.summary        = "The playing song's bass, for the full player's cover"
  s.author         = 'Lithium'
  s.homepage       = 'https://lithium.computer'
  s.license        = 'MIT'
  s.platforms      = { :tvos => '16.4', :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.dependency 'react-native-video'
  s.source_files   = '*.swift'
end
