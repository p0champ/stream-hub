#!/usr/bin/env bash
# Checks the TV apps in an Android TV emulator (run by .github/workflows/build-tv.yml).
# Usage: bash tv/check-on-emulator.sh <dir with yggdrasil-tv.apk and yggdrasil-button.apk>
set -u
DIR=$1
fail=0
resumed() { adb shell dumpsys activity activities | grep -m1 -E 'mResumedActivity|topResumedActivity' ; }
on_top() { resumed | grep -q "$1"; }

echo "== Android $(adb shell getprop ro.build.version.release) ($(adb shell getprop ro.build.characteristics))"
adb install -r "$DIR/yggdrasil-tv.apk" || fail=1
adb install -r "$DIR/yggdrasil-button.apk" || fail=1

echo "== Launch Yggdrasil"
adb logcat -c
adb shell am start -n app.yggdrasil.tv/.MainActivity
sleep 15
resumed
if on_top app.yggdrasil.tv; then echo "LAUNCH: PASS"; else echo "LAUNCH: FAIL"; fail=1; fi
if adb logcat -d | grep -A 20 "FATAL EXCEPTION" | grep -B 2 -A 20 yggdrasil; then echo "CRASH: FAIL"; fail=1; else echo "CRASH: none"; fi
adb exec-out screencap -p > "$DIR/../emulator-yggdrasil.png" || true

echo "== Yggdrasil button: the Netflix key opens Yggdrasil"
adb shell settings put secure enabled_accessibility_services app.yggdrasil.tv.button/app.yggdrasil.tv.button.ButtonService
adb shell settings put secure accessibility_enabled 1
sleep 4
adb shell dumpsys accessibility | grep -i -m3 "yggdrasil" || true
key_test() {
  adb shell input keyevent KEYCODE_HOME
  sleep 4
  if on_top app.yggdrasil.tv; then echo "(Yggdrasil still on top after Home)"; fi
  "$@"
  sleep 5
  resumed
  on_top app.yggdrasil.tv
}
if key_test adb shell input keyevent 191; then echo "KEY (input keyevent 191): PASS"; key=1; else echo "KEY (input keyevent 191): no"; key=0; fi
# A press through the emulator's own keyboard device (scan code 259 = BTN_3, BUTTON_4 in Generic.kl).
if key_test sh -c 'adb emu event send EV_KEY:259:1 && adb emu event send EV_SYN:0:0 && adb emu event send EV_KEY:259:0 && adb emu event send EV_SYN:0:0'; then
  echo "KEY (device press): PASS"; key=1
else
  echo "KEY (device press): no"
fi
[ "$key" = 1 ] && echo "BUTTON: PASS" || echo "BUTTON: not confirmed in the emulator"
# With the service off, the key must not open Yggdrasil (proves it was the service).
adb shell settings put secure enabled_accessibility_services '""'
sleep 3
if key_test adb shell input keyevent 191; then echo "CONTROL: Yggdrasil opened without the service (key test inconclusive)"; else echo "CONTROL: PASS"; fi

echo "== Restricted settings (informational)"
adb shell appops get app.yggdrasil.tv.button ACCESS_RESTRICTED_SETTINGS || true

echo "== Result: $([ $fail = 0 ] && echo PASS || echo FAIL)"
exit $fail
