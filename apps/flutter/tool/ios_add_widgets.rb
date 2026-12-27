# Adds the HearthWidgets WidgetKit extension (ios/HearthWidgets/) to ios/Runner.xcodeproj and embeds it in the app,
# and the Shortcuts action (ios/Runner/LogAppEventIntent.swift) to the app. Run from apps/flutter:
# ruby tool/ios_add_widgets.rb (each part is skipped when it's already there).
# Bundle id $(IOS_BUNDLE_ID).widgets (Signing.xcconfig), App Group group.app.hearth.dashboard, your team (free account: keep
# the ids; it allows 10 new App IDs a week).
require 'xcodeproj'
# The Apple team, from the gitignored Signing.xcconfig (copy Signing.example.xcconfig).
TEAM = File.read(File.join(__dir__, '..', 'Signing.xcconfig'))[/^DEVELOPMENT_TEAM\s*=\s*(\w+)/, 1] rescue nil
abort 'Set DEVELOPMENT_TEAM in apps/flutter/Signing.xcconfig first' unless TEAM

proj = Xcodeproj::Project.open(File.join(__dir__, '..', 'ios', 'Runner.xcodeproj'))
runner = proj.targets.find { |t| t.name == 'Runner' }

# The Shortcuts action runs in the app's process (it reads the token from the app's Keychain).
unless runner.source_build_phase.files_references.any? { |f| f.path == 'LogAppEventIntent.swift' }
  runner_group = proj.main_group.groups.find { |g| g.path == 'Runner' || g.name == 'Runner' }
  runner.add_file_references([runner_group.new_file('LogAppEventIntent.swift')])
  proj.save
  puts 'Added LogAppEventIntent.swift to Runner'
end

if proj.targets.any? { |t| t.name == 'HearthWidgets' }
  puts 'HearthWidgets is already in the project'
  exit 0
end
ext = proj.new_target(:app_extension, 'HearthWidgets', :ios, '17.0')

group = proj.main_group.new_group('HearthWidgets', 'HearthWidgets')
# Shared with the Mac's widgets (stage 2 build 4): widgets_shared/.
shared = proj.main_group.new_group('widgets_shared', '../widgets_shared')
sources = [group.new_file('LockWidgets.swift')] + %w[Shared.swift Intents.swift HomeWidgets.swift].map { |f| shared.new_file(f) }
%w[Info.plist HearthWidgets.entitlements HearthWidgets.xcconfig].each { |f| group.new_file(f) }
xcconfig = group.files.find { |f| f.path == 'HearthWidgets.xcconfig' }
ext.add_file_references(sources)
ext.add_system_framework(%w[WidgetKit SwiftUI AppIntents])

ext.build_configurations.each do |c|
  c.base_configuration_reference = xcconfig
  s = c.build_settings
  s['PRODUCT_BUNDLE_IDENTIFIER'] = '$(IOS_BUNDLE_ID).widgets'
  s['PRODUCT_NAME'] = '$(TARGET_NAME)'
  s['INFOPLIST_FILE'] = 'HearthWidgets/Info.plist'
  s['GENERATE_INFOPLIST_FILE'] = 'NO'
  s['CODE_SIGN_ENTITLEMENTS'] = 'HearthWidgets/HearthWidgets.entitlements'
  s['CODE_SIGN_STYLE'] = 'Automatic'
  s['DEVELOPMENT_TEAM'] = TEAM
  s['IPHONEOS_DEPLOYMENT_TARGET'] = '17.0'
  s['SWIFT_VERSION'] = '5.0'
  s['TARGETED_DEVICE_FAMILY'] = '1'
  s['SKIP_INSTALL'] = 'YES'
  s['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
end

attrs = proj.root_object.attributes['TargetAttributes'] ||= {}
attrs[ext.uuid] = { 'CreatedOnToolsVersion' => '27.2', 'DevelopmentTeam' => TEAM, 'ProvisioningStyle' => 'Automatic' }

# Embed the extension, before Flutter's "Thin Binary" script (after it, Xcode reports a dependency cycle).
runner.add_dependency(ext)
embed = runner.new_copy_files_build_phase('Embed Foundation Extensions')
embed.dst_subfolder_spec = '13'
embed.add_file_reference(ext.product_reference).settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
thin = runner.build_phases.find { |p| p.respond_to?(:name) && p.name == 'Thin Binary' }
if thin
  runner.build_phases.delete(embed)
  runner.build_phases.insert(runner.build_phases.index(thin), embed)
end

proj.save
puts 'Added HearthWidgets'
