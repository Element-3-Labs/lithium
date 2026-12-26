Pod::Spec.new do |s|
  s.name           = 'ReadAhead'
  s.version        = '1.0.0'
  s.summary        = "A converted stream's next 10 minutes, kept on the device while it plays"
  s.author         = 'Lithium'
  s.homepage       = 'https://lithium.computer'
  s.license        = 'MIT'
  s.platforms      = { :tvos => '16.4', :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '*.swift'
end
