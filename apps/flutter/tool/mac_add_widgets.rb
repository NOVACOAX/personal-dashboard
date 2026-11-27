# Points both widget extensions at the shared Swift code in widgets_shared/ and adds the Mac's (stage 2 build 4).
# Run from apps/flutter: ruby tool/mac_add_widgets.rb (each part is skipped when it's already done).
# - iOS: HearthWidgets compiles widgets_shared/{Shared,HomeWidgets,Intents}.swift (LockWidgets.swift and the bundle
#   stay in ios/HearthWidgets/).
# - macOS: a HearthWidgets extension, bundle id app.hearth.dashboard.widgets (the iPhone's id: no new App ID),
#   sandboxed, App Group <team>.app.hearth.dashboard, signed by hand with Apple Development and no profile, like
#   the app. It compiles all of widgets_shared/ plus macos/HearthWidgets/MacWidgetsBundle.swift, and is embedded in
#   Hearth.app/Contents/PlugIns.
require 'xcodeproj'
# The Apple team, from the gitignored Signing.xcconfig (copy Signing.example.xcconfig).
TEAM = File.read(File.join(__dir__, '..', 'Signing.xcconfig'))[/^DEVELOPMENT_TEAM\s*=\s*(\w+)/, 1] rescue nil
abort 'Set DEVELOPMENT_TEAM in apps/flutter/Signing.xcconfig first' unless TEAM

SHARED = %w[Shared.swift HomeWidgets.swift Intents.swift].freeze

# iOS
ios = Xcodeproj::Project.open(File.join(__dir__, '..', 'ios', 'Runner.xcodeproj'))
ios_ext = ios.targets.find { |t| t.name == 'HearthWidgets' }
shared_ios = ios.main_group.groups.find { |g| g.name == 'widgets_shared' } || ios.main_group.new_group('widgets_shared', '../widgets_shared')
SHARED.each do |f|
  old = ios_ext.source_build_phase.files.find { |bf| bf.file_ref&.path == f && bf.file_ref.parent != shared_ios }
  next unless old
  ref = old.file_ref
  ios_ext.source_build_phase.remove_build_file(old)
  ref.remove_from_project
  ios_ext.add_file_references([shared_ios.new_file(f)])
  puts "iOS HearthWidgets: #{f} now from widgets_shared/"
end
ios.save

# macOS
mac = Xcodeproj::Project.open(File.join(__dir__, '..', 'macos', 'Runner.xcodeproj'))
runner = mac.targets.find { |t| t.name == 'Runner' }
if mac.targets.any? { |t| t.name == 'HearthWidgets' }
  puts 'macOS HearthWidgets is already in the project'
  exit 0
end
ext = mac.new_target(:app_extension, 'HearthWidgets', :osx, '14.0')
group = mac.main_group.new_group('HearthWidgets', 'HearthWidgets')
bundle = group.new_file('MacWidgetsBundle.swift')
%w[Info.plist HearthWidgets.entitlements HearthWidgets.xcconfig].each { |f| group.new_file(f) }
xcconfig = group.files.find { |f| f.path == 'HearthWidgets.xcconfig' }
shared = mac.main_group.new_group('widgets_shared', '../widgets_shared')
sources = (SHARED + %w[MacWidgets.swift]).map { |f| shared.new_file(f) }
ext.add_file_references(sources + [bundle])
ext.add_system_framework(%w[WidgetKit SwiftUI AppIntents])

ext.build_configurations.each do |c|
  c.base_configuration_reference = xcconfig
  s = c.build_settings
  s['PRODUCT_BUNDLE_IDENTIFIER'] = 'app.hearth.dashboard.widgets'
  s['PRODUCT_NAME'] = '$(TARGET_NAME)'
  s['INFOPLIST_FILE'] = 'HearthWidgets/Info.plist'
  s['GENERATE_INFOPLIST_FILE'] = 'NO'
  s['CODE_SIGN_ENTITLEMENTS'] = 'HearthWidgets/HearthWidgets.entitlements'
  s['CODE_SIGN_STYLE'] = 'Manual'
  s['CODE_SIGN_IDENTITY'] = 'Apple Development'
  s['DEVELOPMENT_TEAM'] = TEAM
  s['PROVISIONING_PROFILE_SPECIFIER'] = ''
  s['MACOSX_DEPLOYMENT_TARGET'] = '14.0'
  s['SWIFT_VERSION'] = '5.0'
  s['SKIP_INSTALL'] = 'YES'
  s['ENABLE_HARDENED_RUNTIME'] = 'NO'
  s['ARCHS'] = 'arm64' unless c.name == 'Debug'
  s['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/../Frameworks', '@executable_path/../../../../Frameworks']
end

attrs = mac.root_object.attributes['TargetAttributes'] ||= {}
attrs[ext.uuid] = { 'CreatedOnToolsVersion' => '27.2', 'DevelopmentTeam' => TEAM, 'ProvisioningStyle' => 'Manual' }

runner.add_dependency(ext)
embed = runner.new_copy_files_build_phase('Embed Foundation Extensions')
embed.dst_subfolder_spec = '13'
embed.add_file_reference(ext.product_reference).settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
mac.save
puts 'Added the macOS HearthWidgets extension'
