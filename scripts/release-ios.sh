#!/usr/bin/env bash
# Build the iPhone app for the App Store and upload it to App Store Connect,
# from where it goes to TestFlight. Run through `npm run app:release:ios`, which
# builds the web bundle first. Needs Xcode signed in to the Apple Developer
# account, and the app listed once in App Store Connect (docs/ios-release.md).
set -euo pipefail

cd "$(dirname "$0")/../ios/App"
archive="build/App.xcarchive"

# Xcode's export calls rsync with options only Apple's understands; Homebrew's
# fails it with "Copy failed".
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

# Archived unsigned: automatic signing wants a development profile here, which
# Apple refuses to a team with no registered iPhone. The export below signs for
# the App Store instead.
xcodebuild archive \
  -project App.xcodeproj \
  -scheme App \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -archivePath "$archive" \
  CODE_SIGNING_ALLOWED=NO

xcodebuild -exportArchive \
  -archivePath "$archive" \
  -exportOptionsPlist ExportOptions.plist \
  -exportPath build/export \
  -allowProvisioningUpdates
