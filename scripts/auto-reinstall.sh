#!/bin/zsh
# Keeps the app on Budhuu's iPhone until the $99 account (BUD-28): a free Personal Team profile lasts 7 days,
# so every 5 days this pulls, tests and reinstalls with scripts/ios-personal.sh, without anyone at the Mac (BUD-153).
#   scripts/auto-reinstall.sh            one run (launchd calls this daily at 10:17; it does nothing before 5 days)
#   scripts/auto-reinstall.sh install    writes ~/Library/LaunchAgents/mn.elsentsag.auto-reinstall.plist and loads it
#   scripts/auto-reinstall.sh stop       unloads it (the plist stays; `install` loads it again). Do this after TestFlight.
#   scripts/auto-reinstall.sh status     loaded?, last install, last log lines
# On a failure Claude Code (`claude -p`) reads the log once: a code error it fixes, tests and commits, then this retries
# once; an Apple ID / signing / no-iPhone problem it leaves alone, and Budhuu gets a Mac notification and a ❓ on BUD-153.
# Passwords and 2FA are never automated. The OTA key is never read here (the build signs with it, as always).
set -u
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8   # launchd gives no locale; cutting Mongolian text by letters needs one
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
CLAUDE=$HOME/.local/bin/claude NODE=/opt/homebrew/bin/node NPM=/opt/homebrew/bin/npm GIT=/usr/bin/git
DIR=${0:A:h:h}
LABEL=mn.elsentsag.auto-reinstall
PLIST=$HOME/Library/LaunchAgents/$LABEL.plist
LOG=$HOME/Library/Logs/elsen-auto-reinstall.log
CFG=$HOME/.config/elsen-tsag
STAMP=$CFG/last-install            # ISO date of the last successful install
LOCK=$CFG/auto-reinstall.lock
ISSUE=a1167fce-985e-4814-a54e-bc8442d11b1e   # BUD-153
DUE_DAYS=${DUE_DAYS:-5}
DOMAIN=gui/$(id -u)

case "${1:-run}" in
  install)
    mkdir -p "${PLIST:h}" "${LOG:h}"
    cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/bin/zsh</string><string>$DIR/scripts/auto-reinstall.sh</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$PATH</string></dict>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>10</integer><key>Minute</key><integer>17</integer></dict>
  <key>RunAtLoad</key><false/>
  <!-- without this launchd throttles the job: headless Chromium draws 55–65 ms frames and the timing tests fail -->
  <key>ProcessType</key><string>Interactive</string>
  <key>LowPriorityIO</key><false/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF
    plutil -lint "$PLIST" >/dev/null || exit 1
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null
    launchctl bootstrap "$DOMAIN" "$PLIST" && echo "✓ $LABEL ачааллаа (өдөр бүр 10:17)"
    exit ;;
  stop)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null && echo "■ $LABEL зогслоо (plist хэвээр)"; exit 0 ;;
  status)
    launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -E "state =|last exit code|runs =" || echo "ачаалагдаагүй"
    echo "сүүлийн суулгалт: $(cat "$STAMP" 2>/dev/null || echo алга)"
    tail -15 "$LOG" 2>/dev/null; exit 0 ;;
  run) ;;
  *) echo "usage: $0 [run|install|stop|status]"; exit 2 ;;
esac

mkdir -p "$CFG" "${LOG:h}"
# a long-lived Claude sign-in for unattended runs (`claude setup-token`), kept only in this 0600 file, never printed
[ -r "$CFG/claude-token" ] && export CLAUDE_CODE_OAUTH_TOKEN="$(tr -d ' \n\r' < "$CFG/claude-token")"
say() { print -r -- "[$(date '+%F %T')] $*" >> "$LOG"; }
notify() { /usr/bin/osascript -e "display notification \"$2\" with title \"$1\"" >/dev/null 2>&1; say "мэдэгдэл: $1 — $2"; }
# A 1–2 line comment on BUD-153. Claude gets only the Linear comment tool and the exact text.
comment() {
  local text=$1
  "$CLAUDE" -p "Linear-ийн issue $ISSUE (BUD-153) дээр mcp__linear__PostComment-оор яг доорх текстийг comment болгон нэг удаа нийтэл. Текстийг өөрчлөхгүй, өөр юу ч хийхгүй, эцэст нь зөвхөн OK гэж бич.

$text" --permission-mode dontAsk --allowedTools mcp__linear__PostComment >> "$LOG" 2>&1 \
    || say "Linear comment бичиж чадсангүй"
}
# drop e-mail addresses and the user's home path from anything that goes to Linear
clean() { local s; s=$(sed -E 's/[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}/<Apple ID>/g; s#/Users/[^/ ]+#~#g' | tr '\n' ' '); print -r -- "${s[1,400]}"; }   # 400 letters, not bytes

# one run at a time; a lock older than 3 h is from a run that died
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +180 2>/dev/null)" ]; then rm -rf "$LOCK"; mkdir "$LOCK" || exit 0
  else say "өөр ажил явж байна (lock), алгаслаа"; exit 0; fi
fi
trap 'rm -rf "$LOCK"' EXIT

today=$(date +%F)
if [ -f "$STAMP" ]; then
  last=$(cat "$STAMP")
  age=$(( ( $(date -j -f %F "$today" +%s) - $(date -j -f %F "$last" +%s) ) / 86400 ))
  if [ "$age" -lt "$DUE_DAYS" ]; then say "сүүлийн суулгалт $last ($age хоног), $DUE_DAYS хүрээгүй — юу ч хийсэнгүй"; exit 0; fi
fi
say "=== эхэллээ (сүүлийн суулгалт: ${last:-алга}) ==="
cd "$DIR" || exit 1
RUN=$(mktemp -d "${TMPDIR:-/tmp}/elsen-reinstall.XXXX")
notes=()

if "$GIT" pull --ff-only >> "$LOG" 2>&1; then say "git pull: $($GIT log -1 --format=%h)"
else notes+=("git pull --ff-only болсонгүй, одоогийн кодоор ($($GIT log -1 --format=%h))"); say "${notes[-1]}"; fi

# tests, perf, build+install; the first failing step's output is in $RUN/fail.log
attempt() {
  "$NPM" --prefix tests install --no-audit --no-fund --silent > /dev/null 2>&1
  "$NPM" test > "$RUN/test.log" 2>&1 || { cp "$RUN/test.log" "$RUN/fail.log"; echo test; return 1; }
  "$NODE" tests/perf.mjs > "$RUN/perf.log" 2>&1 || { cp "$RUN/perf.log" "$RUN/fail.log"; echo perf; return 1; }
  /bin/zsh scripts/ios-personal.sh > "$RUN/install.log" 2>&1 || {
    { cat "$RUN/install.log"; L=${TMPDIR:-/tmp}/elsen-personal.log; [ -f "$L" ] && { echo "--- $L (сүүлийн 60 мөр)"; tail -60 "$L"; }; } > "$RUN/fail.log"
    echo install; return 1; }
  return 0
}

success() {
  echo "$today" > "$STAMP"
  local next=$(date -v+${DUE_DAYS}d +%F) head=$($GIT log -1 --format=%h)
  say "✅ суулаа ($head). Дараагийнх: $next"
  notify "✅ Элсэн цаг утсанд дахин суулаа" "Дараагийнх: $next"
  comment "✅ $today: утсанд дахин суулаа (\`$head\`, тест ба хурдны тест давсан${1:+, $1}). Дараагийнх: $next.${notes:+ ${notes[*]}.}"
  rm -rf "$RUN"; exit 0
}

step=$(attempt) && success
say "алдаа: $step шат. Claude Code-д логийг уншуулж байна"

PROMPT="Чи ~/elsen-tsag (Элсэн цаг апп) дээр ажиллаж байна. Апп-ыг Budhuu-гийн iPhone-д автоматаар дахин суулгах ажил (BUD-153) '$step' шатанд унасан.
Лог: $RUN/fail.log. Үүнийг уншаад шалтгааныг тодорхойл.
- Apple ID-ийн нэвтрэлт, signing, provisioning profile, keychain, Personal Team-ийн хязгаар бол ЮУ Ч БҮҮ ЗАС. RESULT: SIGNING
- iPhone олдоогүй, холбогдоогүй, түгжээтэй бол ЮУ Ч БҮҮ ЗАС. RESULT: DEVICE
- Кодын алдаа (тест, хурдны тест, compile) бол ~/elsen-tsag дотор л засвар хий, нэг л оролдлого. \`npm test\` ба \`node tests/perf.mjs\` ажиллуул.
  Хоёул давбал зөвхөн өөрийн өөрчилсөн файлуудаа commit хийж push хий; давахгүй бол өөрчлөлтөө буцааж RESULT: OTHER. Давсан бол RESULT: FIXED
- Бусад бүх тохиолдолд RESULT: OTHER
Дүрэм (BUD-136): ios/App/App.xcodeproj/project.pbxproj-ийг commit хийхгүй; файл, өгөгдөл устгахгүй; localStorage-ийн түлхүүр өөрчлөхгүй;
~/.config/elsen-tsag/ota-ed25519.pem-ийг уншихгүй, хэвлэхгүй (npm run build түүгээр гарын үсэг зурдаг нь зөв); нууц үг, түлхүүр, имэйл хаана ч бичихгүй;
~/elsen-tsag-аас гадна юу ч өөрчлөхгүй; Xcode-ийн бүртгэл, keychain-д хүрэхгүй; Linear-д юу ч бүү бич (скрипт өөрөө бичнэ).
Хариултын хамгийн сүүлийн хоёр мөр яг ийм байна:
NOTE: <шалтгаан ба хийсэн зүйл, монголоор нэг өгүүлбэр, имэйл ба нэргүй>
RESULT: <FIXED|SIGNING|DEVICE|OTHER>"

"$CLAUDE" -p "$PROMPT" --permission-mode auto > "$RUN/claude.md" 2>> "$LOG" &
pid=$!; ( sleep 3600; kill $pid 2>/dev/null ) & dog=$!
wait $pid; kill $dog 2>/dev/null
cat "$RUN/claude.md" >> "$LOG"
result=$(sed -n 's/^RESULT: *\([A-Z]*\).*/\1/p' "$RUN/claude.md" | tail -1)
note=$(sed -n 's/^NOTE: *//p' "$RUN/claude.md" | tail -1 | clean)
# no answer from Claude: decide from the log itself
if [ -z "$result" ]; then
  if grep -qE "Unable to log in|No profiles for|No Account|errSec|provisioning|Signing for" "$RUN/fail.log"; then result=SIGNING
  elif grep -q "No iPhone connected" "$RUN/fail.log"; then result=DEVICE; else result=OTHER; fi
  note="Claude хариу өгсөнгүй; логоос: $(grep -m1 -E 'error:|No iPhone|failed' "$RUN/fail.log" | clean)"
fi
say "Claude: $result — $note"

case $result in
  FIXED)
    step=$(attempt) && success "Claude зассан: $note"
    notify "⚠️ Элсэн цаг суусангүй" "Засварын дараа ч $step шатанд унасан. Маргааш дахин оролдоно."
    comment "⚠️ $today: Claude засвар хийсэн ч ($note) дахин оролдлого $step шатанд унасан. Маргааш дахин оролдоно." ;;
  SIGNING)
    notify "❓ Xcode-д дахин нэвтэр" "Xcode → Settings → Accounts → Apple ID. Маргааш 10:17-д дахин оролдоно."
    comment "❓ Budhuu: Xcode-д дахин нэвтэр (Settings → Accounts). $today: $note Маргааш дахин оролдоно." ;;
  DEVICE)
    notify "❓ iPhone олдсонгүй" "Утсаа Mac-тай ижил Wi-Fi-д холбо эсвэл кабелиар залга, түгжээг нь тайл."
    comment "❓ Budhuu: утсаа Wi-Fi-д холбо (эсвэл кабелиар), түгжээг нь тайл. $today: $note Маргааш дахин оролдоно." ;;
  *)
    notify "⚠️ Элсэн цаг суусангүй" "$step шатанд унасан. Лог: ~/Library/Logs/elsen-auto-reinstall.log"
    comment "⚠️ $today: $step шатанд унасан, автоматаар засагдсангүй. $note Маргааш дахин оролдоно." ;;
esac
say "=== дууслаа: $result ==="
exit 1
