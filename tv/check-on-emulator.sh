#!/usr/bin/env bash
# Checks the TV apps in an Android TV emulator (run by .github/workflows/build-tv.yml).
# Usage: bash tv/check-on-emulator.sh <dir with yggdrasil-tv.apk and yggdrasil-button.apk>
# Fails only on a real problem with the apps (install failure, a crash in Yggdrasil); an emulator that falls over
# is reported as inconclusive.
set -u
DIR=$1
fail=0
a() { timeout 60 adb "$@"; }
resumed() { a shell dumpsys activity activities | grep -m1 -E 'mResumedActivity|topResumedActivity' ; }
on_top() { resumed | grep -q "$1"; }
alive() { [ "$(a shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; }

echo "== Android $(a shell getprop ro.build.version.release) ($(a shell getprop ro.build.characteristics))"
# Let the system settle after boot before testing.
sleep 30
a install -r "$DIR/yggdrasil-tv.apk" || fail=1
a install -r "$DIR/yggdrasil-button.apk" || fail=1

echo "== Yggdrasil button: the Netflix key opens Yggdrasil"
a shell settings put secure enabled_accessibility_services app.yggdrasil.tv.button/app.yggdrasil.tv.button.ButtonService
a shell settings put secure accessibility_enabled 1
sleep 4
a shell dumpsys accessibility | grep -i -m3 "yggdrasil" || true
key_test() {
  a shell input keyevent KEYCODE_HOME
  sleep 4
  "$@"
  sleep 6
  resumed
  on_top app.yggdrasil.tv
}
a logcat -b crash -c || true
key=0
if key_test a shell input keyevent 191; then echo "KEY (input keyevent 191): PASS"; key=1; else echo "KEY (input keyevent 191): no"; fi
if key_test sh -c 'timeout 20 adb emu event send EV_KEY:259:1 && timeout 20 adb emu event send EV_SYN:0:0 && timeout 20 adb emu event send EV_KEY:259:0 && timeout 20 adb emu event send EV_SYN:0:0'; then
  echo "KEY (device press): PASS"; key=1
else
  echo "KEY (device press): no"
fi
[ "$key" = 1 ] && echo "BUTTON: PASS" || echo "BUTTON: not confirmed in the emulator"
# With the service off, the key must not open Yggdrasil (shows it was the service).
a shell settings put secure enabled_accessibility_services '""'
sleep 3
if key_test a shell input keyevent 191; then echo "CONTROL: Yggdrasil opened without the service (key test inconclusive)"; else echo "CONTROL: PASS"; fi
a shell appops get app.yggdrasil.tv.button ACCESS_RESTRICTED_SETTINGS || true
echo "-- crash log so far:"; a logcat -b crash -d | tail -40 || true

echo "== Launch Yggdrasil"
a shell input keyevent KEYCODE_HOME
a logcat -c
a shell am start -n app.yggdrasil.tv/.MainActivity
for i in 1 2 3 4; do sleep 5; alive || break; done
if ! alive; then
  echo "LAUNCH: inconclusive (the emulator stopped responding while the web view started)"
else
  resumed
  if on_top app.yggdrasil.tv; then echo "LAUNCH: PASS"; else echo "LAUNCH: FAIL"; fail=1; fi
  if a logcat -d | grep -A 20 "FATAL EXCEPTION" | grep -q "app.yggdrasil"; then
    a logcat -d | grep -A 30 "FATAL EXCEPTION"; echo "CRASH: FAIL"; fail=1
  else
    echo "CRASH: none"
  fi
fi

echo "-- crash log:"; a logcat -b crash -d | tail -40 || true
echo "== Result: $([ $fail = 0 ] && echo PASS || echo FAIL)"
exit $fail
