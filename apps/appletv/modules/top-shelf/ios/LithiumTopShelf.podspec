Pod::Spec.new do |s|
  s.name           = 'LithiumTopShelf'
  s.version        = '1.0.0'
  s.summary        = "Saves the newest titles for Lithium's Top Shelf extension (targets/top-shelf)"
  s.author         = 'Lithium'
  s.homepage       = 'https://lithium.computer'
  s.license        = 'MIT'
  s.platforms      = { :tvos => '16.4', :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '*.swift'
end
