Pod::Spec.new do |s|
  s.name             = 'pd_native'
  s.version          = '0.1.0'
  s.summary          = "Hearth's own iOS channels (pd/health: Apple Health)."
  s.description      = "Hearth's own iOS channels, as a plugin so every Flutter engine (the app's, the background sync's and the widgets') registers them."
  s.homepage         = 'https://example.invalid/pd_native'
  s.license          = { :type => 'Private' }
  s.author           = { 'Hearth' => 'hearth@example.invalid' }
  s.source           = { :path => '.' }
  s.source_files     = 'Classes/**/*'
  s.dependency 'Flutter'
  s.platform         = :ios, '17.0'
  s.frameworks       = 'HealthKit'
  s.swift_version    = '5.0'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
