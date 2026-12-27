# Android Auto (test build)

Status 2026-12-27: builds and passes its tests; **not yet tried in a car or
on a head-unit emulator**. The question it exists to answer is whether
Android Auto will show a sideloaded Sweep, and whether the web map runs
smoothly there.

## Build and install

```
npm --prefix client run app:build
cd app && npx cap sync android && cd android
./gradlew assembleCartest testCartestUnitTest lintCartest
```

Output: `app/build/outputs/apk/cartest/app-cartest.apk`, application id
`com.aryeh95.sweep.cartest`, so it installs beside the real app. It is signed
with the building machine's debug key: a build from another machine needs the
previous test app uninstalled first.

Google's docs say Android Auto's "Unknown sources" switch does not cover apps
built on the Car App Library, only apps installed from Google Play. If the app
does not appear, record Play as the installer (unofficial, unconfirmed):

```
adb uninstall com.aryeh95.sweep.cartest
adb install -i com.android.vending app-cartest.apk
```

## How it works

- Everything native is in `app/android/app/src/cartest`. The release build
  type has no car code, manifest entry or dependency.
- `SweepCarService` declares the WEATHER category. `RadarScreen` is a
  `MapWithContentTemplate` (Car API 7): our map, plus a status panel.
- `RadarSurface`: car surface -> VirtualDisplay -> Presentation -> WebView,
  loading `https://localhost/index.html?embed=1&car=1` from the APK's assets.
- The WebView gets no touches. Gestures and buttons call `window.sweepCar`
  (`WeatherMap/CarBridge.js`), which reports back through `SweepCarHost`.
- The car's panel covers part of the map. The STABLE area sets the insets
  (the visible area changes whenever the buttons hide), and they feed the
  same offset the desktop rail uses, so the pin sits in the clear part.
- When the car shows another app the WebView goes INVISIBLE, which makes
  `document.hidden` true and stops the pollers and the GPS watch.

## Diagnosing

The panel's Radar line shows a map failure by name; the Location line says
whether permission or GPS is missing. Log: `adb logcat -s SweepCar`. The build
is debuggable, so the page also appears in `chrome://inspect`.
