# Sets up the macOS Runner for Hearth on the Mac (stage 2 build 4). Run from apps/flutter: ruby tool/mac_configure.rb
# (safe to run again).
# - macOS 14 everywhere (interactive widgets; Xcode 27 refuses anything below 12).
# - Signed by hand with "Apple Development", your team (Signing.xcconfig), and NO provisioning profile: a free account's Mac
#   profile lasts 7 days, an app without one never expires (docs/handoff-mac-test.md). So no application-identifier
#   and the team-prefixed App Group <team>.app.hearth.dashboard.
# - Release builds are arm64 only: Xcode 27's lipo breaks Flutter's universal-binary check, and this Mac is arm64.
require 'xcodeproj'

proj = Xcodeproj::Project.open(File.join(__dir__, '..', 'macos', 'Runner.xcodeproj'))
proj.build_configurations.each do |c|
  c.build_settings['MACOSX_DEPLOYMENT_TARGET'] = '14.0'
  # Project-wide, so Flutter's own assemble target (which checks the engine's architectures) builds arm64 only too.
  c.build_settings['ARCHS'] = 'arm64' unless c.name == 'Debug'
end
proj.targets.each do |t|
  t.build_configurations.each do |c|
    s = c.build_settings
    s['MACOSX_DEPLOYMENT_TARGET'] = '14.0'
    next unless t.name == 'Runner'
    s['CODE_SIGN_STYLE'] = 'Manual'
    s['CODE_SIGN_IDENTITY'] = 'Apple Development'
    s.delete('DEVELOPMENT_TEAM') # from Signing.xcconfig, through Configs/AppInfo.xcconfig
    s['PROVISIONING_PROFILE_SPECIFIER'] = ''
    s['ENABLE_HARDENED_RUNTIME'] = 'NO'
    s['ARCHS'] = 'arm64' unless c.name == 'Debug'
  end
end
# Hearth's own Swift files in the Runner (the pd/mac channel).
runner = proj.targets.find { |t| t.name == 'Runner' }
runner_group = proj.main_group.groups.find { |g| g.path == 'Runner' || g.name == 'Runner' }
%w[MacChannel.swift].each do |f|
  next if runner.source_build_phase.files_references.any? { |r| r.path == f }
  runner.add_file_references([runner_group.new_file(f)])
  puts "Added #{f} to Runner"
end
%w[ServiceManagement WidgetKit].each do |fw|
  runner.add_system_framework(fw) unless runner.frameworks_build_phase.files_references.any? { |r| r.path&.end_with?("#{fw}.framework") }
end

# The Screen Time helper (mac-helper/) inside the app: built in release, signed with the app's certificate under
# its own identifier (Full Disk Access follows the certificate), and its launch agent plist for SMAppService.
phase = runner.shell_script_build_phases.find { |p| p.name == 'Screen Time helper' }
unless phase
  phase = runner.new_shell_script_build_phase('Screen Time helper')
  puts 'Added the Screen Time helper build phase'
end
phase.shell_script = <<~'SH'
    set -e
    HELPER="$SRCROOT/../../../mac-helper"
    # A clean environment: Xcode's build settings confuse SwiftPM.
    SWIFT='/usr/bin/env -i HOME="$HOME" PATH="/usr/bin:/bin:/usr/sbin:/sbin" /usr/bin/xcrun swift build -c release --arch arm64 --package-path "$HELPER"'
    eval "$SWIFT"
    BIN=$(eval "$SWIFT --show-bin-path")
    APP="$TARGET_BUILD_DIR/$CONTENTS_FOLDER_PATH"
    mkdir -p "$APP/MacOS" "$APP/Library/LaunchAgents"
    cp "$BIN/screentime-helper" "$APP/MacOS/screentime-helper"
    codesign --force --sign "$EXPANDED_CODE_SIGN_IDENTITY" --identifier app.hearth.dashboard.screentime --timestamp=none "$APP/MacOS/screentime-helper"
    cp "$SRCROOT/Runner/LaunchAgents/app.hearth.dashboard.screentime.plist" "$APP/Library/LaunchAgents/"
    # Xcode may have sealed the app before this phase ran: seal it again with the helper inside, same entitlements.
    if codesign --display "$TARGET_BUILD_DIR/$WRAPPER_NAME" >/dev/null 2>&1; then
      codesign --force --sign "$EXPANDED_CODE_SIGN_IDENTITY" --preserve-metadata=identifier,entitlements,flags --timestamp=none "$TARGET_BUILD_DIR/$WRAPPER_NAME"
    fi
  SH
phase.always_out_of_date = '1'
runner.build_configurations.each { |c| c.build_settings['ENABLE_USER_SCRIPT_SANDBOXING'] = 'NO' }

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
