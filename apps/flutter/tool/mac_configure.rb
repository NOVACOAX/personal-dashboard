# Sets up the macOS Runner for Hearth on the Mac (stage 2 build 4). Run from apps/flutter: ruby tool/mac_configure.rb
# (safe to run again).
# - macOS 14 everywhere (interactive widgets; Xcode 27 refuses anything below 12).
# - Signed by hand with "Apple Development", team TEAMID0000, and NO provisioning profile: a free account's Mac
#   profile lasts 7 days, an app without one never expires (docs/handoff-mac-test.md). So no application-identifier
#   and the team-prefixed App Group TEAMID0000.app.hearth.dashboard.
# - Release builds are arm64 only: Xcode 27's lipo breaks Flutter's universal-binary check, and this Mac is arm64.
require 'xcodeproj'

proj = Xcodeproj::Project.open(File.join(__dir__, '..', 'macos', 'Runner.xcodeproj'))
proj.build_configurations.each { |c| c.build_settings['MACOSX_DEPLOYMENT_TARGET'] = '14.0' }
proj.targets.each do |t|
  t.build_configurations.each do |c|
    s = c.build_settings
    s['MACOSX_DEPLOYMENT_TARGET'] = '14.0'
    next unless t.name == 'Runner'
    s['CODE_SIGN_STYLE'] = 'Manual'
    s['CODE_SIGN_IDENTITY'] = 'Apple Development'
    s['DEVELOPMENT_TEAM'] = 'TEAMID0000'
    s['PROVISIONING_PROFILE_SPECIFIER'] = ''
    s['ENABLE_HARDENED_RUNTIME'] = 'NO'
    s['ARCHS'] = 'arm64' unless c.name == 'Debug'
  end
end
# The app is Hearth.app (PRODUCT_NAME in Configs/AppInfo.xcconfig); keep the project's own references in step.
product = proj.files.find { |f| f.path == 'personal_dashboard.app' }
product.path = 'Hearth.app' if product
proj.targets.find { |t| t.name == 'RunnerTests' }&.build_configurations&.each do |c|
  c.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] = 'app.hearth.dashboard.RunnerTests'
  c.build_settings['TEST_HOST'] = '$(BUILT_PRODUCTS_DIR)/Hearth.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/Hearth'
end
proj.save
scheme_path = File.join(__dir__, '..', 'macos', 'Runner.xcodeproj', 'xcshareddata', 'xcschemes', 'Runner.xcscheme')
File.write(scheme_path, File.read(scheme_path).gsub('personal_dashboard.app', 'Hearth.app'))
puts 'Runner: macOS 14, signed by hand with Apple Development (no profile), Release arm64'
