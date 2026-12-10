#!/usr/bin/env bash
# Installs and opens the app on the CI emulator the way a person would (launcher icon), then
# fails if the app crashed. Usage: launch-test.sh <new.apk> [old.apk]
#  - old.apk (optional): installed and opened first, to show whether the previous release crashed.
#    Its result is reported but never fails the job. The new APK is then installed *over* it, which
#    also checks that it installs as an update (same signing key).
set -u
PKG=io.github.mvanhalteren23.memento
NEW=$1
OLD=${2:-}
OUT=${OUT_DIR:-launch-test}
mkdir -p "$OUT"
WAIT=${WAIT_SECONDS:-45}

# The home-screen icon's activity. (Not "monkey -c LAUNCHER": that may pick the
# "Memento Capture" icon instead, which never opens the web app.)
NEW_MAIN=$PKG/.StartActivity
OLD_MAIN=$PKG/com.google.androidbrowserhelper.trusted.LauncherActivity

open_app() { # label component
  adb logcat -c
  adb shell am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$2" > "$OUT/start-$1.txt" 2>&1
  sleep "$WAIT"
  adb shell screencap -p "/sdcard/$1.png" && adb pull "/sdcard/$1.png" "$OUT/$1.png" > /dev/null 2>&1
  adb logcat -d -v threadtime > "$OUT/logcat-$1.txt"
  # A crash of *our* process: "FATAL EXCEPTION" followed by "Process: <pkg>".
  if grep -A2 "FATAL EXCEPTION" "$OUT/logcat-$1.txt" | grep -q "Process: $PKG"; then
    grep -A40 "FATAL EXCEPTION" "$OUT/logcat-$1.txt" | head -60 > "$OUT/crash-$1.txt"
    return 1
  fi
  return 0
}

adb wait-for-device
adb shell settings put global package_verifier_user_consent -1 > /dev/null 2>&1 || true
{
  echo "### Emulator launch test"
  echo ""
  adb shell getprop ro.build.version.release | sed 's/^/Android /'
  echo ""
} > "$OUT/summary.md"

if [ -n "$OLD" ] && [ -f "$OLD" ]; then
  adb install "$OLD" > "$OUT/install-old.txt" 2>&1
  if open_app old "$OLD_MAIN"; then
    echo "- Previous release ($(basename "$OLD")): opened without crashing" >> "$OUT/summary.md"
  else
    echo "- Previous release ($(basename "$OLD")): **crashed on launch**:" >> "$OUT/summary.md"
    echo '```' >> "$OUT/summary.md"; head -25 "$OUT/crash-old.txt" >> "$OUT/summary.md"; echo '```' >> "$OUT/summary.md"
  fi
  adb shell am force-stop "$PKG"
fi

if adb install -r "$NEW" > "$OUT/install-new.txt" 2>&1; then
  echo "- New APK installed over the previous one: OK (same signing key)" >> "$OUT/summary.md"
else
  echo "- New APK did **not** install as an update: $(tail -1 "$OUT/install-new.txt"). Installing fresh." >> "$OUT/summary.md"
  adb uninstall "$PKG" > /dev/null 2>&1
  adb install "$NEW" >> "$OUT/install-new.txt" 2>&1 || { cat "$OUT/install-new.txt"; exit 1; }
fi

STATUS=0
if open_app new "$NEW_MAIN"; then
  echo "- New APK ($(basename "$NEW")): opened without crashing (waited ${WAIT}s)" >> "$OUT/summary.md"
else
  echo "- New APK ($(basename "$NEW")): **crashed on launch**:" >> "$OUT/summary.md"
  echo '```' >> "$OUT/summary.md"; head -25 "$OUT/crash-new.txt" >> "$OUT/summary.md"; echo '```' >> "$OUT/summary.md"
  STATUS=1
fi
# Second launch: the process is warm and Chrome is already set up.
adb shell am force-stop "$PKG"
if open_app new-again "$NEW_MAIN"; then
  echo "- New APK, second launch: OK" >> "$OUT/summary.md"
else
  echo "- New APK, second launch: **crashed**" >> "$OUT/summary.md"
  STATUS=1
fi
# For comparison: open the TWA activity directly (bypassing StartActivity).
adb shell am force-stop "$PKG"
open_app direct "$OLD_MAIN" || STATUS=1
adb shell dumpsys activity activities | grep -m1 -E "topResumedActivity" > "$OUT/top-direct.txt" || true
echo "- Direct TWA launch, top activity: $(sed 's/^ *//' "$OUT/top-direct.txt")" >> "$OUT/summary.md"
# Did the web app actually come up? (Chrome's custom tab on top, not our activity.)
adb shell dumpsys activity activities | grep -m3 -E "topResumedActivity|ResumedActivity" > "$OUT/top-activity.txt" || true
echo "- Top activity after launch: $(head -1 "$OUT/top-activity.txt" | sed 's/^ *//')" >> "$OUT/summary.md"
# What started, in order (our activities, Chrome, the launcher), for the first new launch.
for l in new direct; do
  echo "== $l"
  grep -E "ActivityTaskManager: (START|Displayed)|Force finishing|TWALauncherActivity|TwaLauncher|TrustedWebActivity|CustomTabs|SplashScreen|cr_FirstRun|cr_CustomTab|cr_Twa|ActivityManager: (Start proc|Killing)" "$OUT/logcat-$l.txt" | head -40
done > "$OUT/activity-starts.txt" || true
grep -h "SplashImageTransferTask\|SplashScreenStrategy\|TwaLauncher" "$OUT"/logcat-*.txt | head -20 > "$OUT/twa-lines.txt" || true
cat "$OUT/summary.md"
exit $STATUS
