Pod::Spec.new do |s|
  s.name           = 'FocusSound'
  s.version        = '1.0.0'
  s.summary        = "Lithium's navigation tick, played by tvOS on each focus move"
  s.author         = 'Lithium'
  s.homepage       = 'https://lithium.computer'
  s.license        = 'MIT'
  s.platforms      = { :tvos => '16.4', :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '*.swift'
  # Written by scripts/assets.mjs, with assets/sounds/tick.wav.
  s.resources      = ['tick.wav']
end
