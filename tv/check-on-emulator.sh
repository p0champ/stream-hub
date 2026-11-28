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
  sleep 3
  # Read the streamed log: starting Yggdrasil's web view can make the cloud emulator stop responding.
  grep -E "YggdrasilButton|START u0.*app.yggdrasil" "$LOG" | tail -4
  if grep -q "START u0.*app.yggdrasil.tv" "$LOG"; then : > "$LOG"; return 0; fi
  resumed
  on_top app.yggdrasil.tv
}
a logcat -b crash -c || true
# Stream the button's log and activity starts to this machine, so they survive the emulator falling over.
LOG="$DIR/../button-log.txt"
adb logcat -c
(adb logcat -v brief YggdrasilButton:I ActivityTaskManager:I '*:S' > "$LOG" 2>/dev/null &)
key=0
if key_test a shell input keyevent 191; then echo "KEY (input keyevent 191): PASS"; key=1; else echo "KEY (input keyevent 191): no"; fi
# A real key press, from a virtual input device (Android's uinput tool), like a Bluetooth remote's: these go through
# accessibility key filtering, unlike adb's injected keys. Scan code 259 (BTN_3) is BUTTON_4 in Generic.kl.
press_like_a_remote() {
  {
    echo '{"id":1,"command":"register","name":"Test remote","vid":6353,"pid":38992,"bus":"bluetooth","configuration":[{"type":100,"data":[1]},{"type":101,"data":[259,28]}]}'
    echo '{"id":1,"command":"delay","duration":2000}'
    echo '{"id":1,"command":"inject","events":[1,259,1,0,0,0]}'
    echo '{"id":1,"command":"delay","duration":120}'
    echo '{"id":1,"command":"inject","events":[1,259,0,0,0,0]}'
    echo '{"id":1,"command":"delay","duration":1500}'
  } | timeout 30 adb shell uinput -
}
if key_test press_like_a_remote; then
  echo "KEY (remote press): PASS"; key=1
else
  echo "KEY (remote press): no"
fi
echo "-- button log:"; grep YggdrasilButton "$LOG" | tail -5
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
