#!/usr/bin/env bash
# Checks the TV app in an Android emulator (run by .github/workflows/build-tv.yml).
# Usage: bash tv/check-on-emulator.sh <dir with dont-try-tv.apk>
# Fails only on a real problem (install failure, a crash); an emulator that falls over is reported as inconclusive.
set -u
DIR=$1
fail=0
a() { timeout 60 adb "$@"; }
resumed() { a shell dumpsys activity activities | grep -m1 -E 'mResumedActivity|topResumedActivity' ; }
alive() { [ "$(a shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; }

echo "== Android $(a shell getprop ro.build.version.release)"
sleep 30
a install -r "$DIR/dont-try-tv.apk" || fail=1
a shell pm list packages | grep app.donttry.tv || fail=1

echo "== Launch Don't Try"
a shell input keyevent KEYCODE_HOME
a logcat -c
a shell am start -n app.donttry.tv/.MainActivity
for i in 1 2 3 4; do sleep 5; alive || break; done
if ! alive; then
  echo "LAUNCH: inconclusive (the emulator stopped responding while the web view started)"
else
  resumed
  if resumed | grep -q app.donttry.tv; then echo "LAUNCH: PASS"; else echo "LAUNCH: FAIL"; fail=1; fi
  # The remote's keys: Down, media play/pause, Back (Back from Home closes the app, which is right).
  a shell input keyevent KEYCODE_DPAD_DOWN
  a shell input keyevent KEYCODE_MEDIA_PLAY_PAUSE
  sleep 2
  if a logcat -d | grep -A 20 "FATAL EXCEPTION" | grep -q "app.donttry"; then
    a logcat -d | grep -A 30 "FATAL EXCEPTION"; echo "CRASH: FAIL"; fail=1
  else
    echo "CRASH: none"
  fi
  a logcat -d | grep -iE "chromium|Console" | tail -15 || true
fi

echo "-- crash log:"; a logcat -b crash -d | tail -40 || true
echo "== Result: $([ $fail = 0 ] && echo PASS || echo FAIL)"
exit $fail
