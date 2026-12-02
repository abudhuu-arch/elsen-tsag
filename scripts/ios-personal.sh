#!/bin/zsh
# Installs the app on a connected iPhone with a free Apple ID (Personal Team), from the terminal.
# A Personal Team cannot sign App Groups, so this copy of the project has no widget (BUD-28 brings it back
# with a paid account). Everything else works: 🎤, Siri/Shortcuts (they run inside the app), Apple Health,
# over-the-air updates. Installing over the app keeps its data.
#   scripts/ios-personal.sh [device-udid]     (Xcode must be signed in: Settings → Accounts)
set -euo pipefail
cd "$(dirname "$0")/.."
TEAM=${TEAM:-AJ3FCGV3BF}
DEV=${1:-$(xcrun devicectl list devices 2>/dev/null | awk '/physical/ && /connected|available \(paired\)/ {for(i=1;i<=NF;i++) if($i ~ /^[0-9A-F]{8}-[0-9A-F]{16}$/) print $i}' | head -1)}
[ -n "$DEV" ] || { echo "No iPhone connected"; exit 1; }
OUT=${OUT:-${TMPDIR:-/tmp}/elsen-personal}

npm run sync >/dev/null

# ios/App/AppPersonal.xcodeproj: the same project, without the widget target and without App Groups.
P=ios/App/AppPersonal.xcodeproj
rm -rf $P && cp -R ios/App/App.xcodeproj $P
node - $P/project.pbxproj <<'EOF'
const fs = require("fs"), f = process.argv[2];
let s = fs.readFileSync(f, "utf8");
const drop = re => { const n = s.replace(re, ""); if (n === s) throw new Error("not found: " + re); s = n; };
drop(/^\s*E15E0000000000000000A013 \/\* PBXTargetDependency \*\/,\n/m);                       // App no longer needs the widget
drop(/^\s*E15E0000000000000000A008 \/\* ElsenWidget\.appex in Embed Foundation Extensions \*\/,\n/m);
drop(/^\s*E15E0000000000000000A00E \/\* ElsenWidget \*\/,\n(?=[\s\S]*\/\* End PBXProject section)/m);   // not a target to build
s = s.split("CODE_SIGN_ENTITLEMENTS = App/App.entitlements;").join("CODE_SIGN_ENTITLEMENTS = App/App.personal.entitlements;");   // Health, no App Group
fs.writeFileSync(f, s);
EOF
sed -i '' 's/container:App\.xcodeproj/container:AppPersonal.xcodeproj/g' $P/xcshareddata/xcschemes/App.xcscheme

xcodebuild -project $P -scheme App -configuration Debug -destination "id=$DEV" -derivedDataPath "$OUT" \
  DEVELOPMENT_TEAM=$TEAM CODE_SIGN_STYLE=Automatic -allowProvisioningUpdates -allowProvisioningDeviceRegistration build \
  > "$OUT.log" 2>&1 || true
# never install a stale App.app left from an earlier build
if ! grep -q "BUILD SUCCEEDED" "$OUT.log"; then
  grep -E "error:|errSec|failed" "$OUT.log" | sort -u | head -10
  grep -q errSecInternalComponent "$OUT.log" && echo "codesign could not use the signing key: on the Mac, answer the keychain dialog with Always Allow"
  echo "build failed, log: $OUT.log"; exit 1
fi
xcrun devicectl device install app --device "$DEV" "$OUT/Build/Products/Debug-iphoneos/App.app"
