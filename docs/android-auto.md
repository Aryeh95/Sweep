# Android Auto (test build)

Tested on a Pixel with the Android Auto Desktop Head Unit. The app rendered
full-screen at 800×480 and alongside Maps at 1280×720. A 420 px wide test
display exercises the compact layout. Android Auto assigns the pane. This
doesn't establish that a vehicle will offer Sweep in its small dashboard slot.

## Driving controls

- Layers, zoom and recenter are marked persistent, so the car should keep
  them on screen. If it hides them anyway, tap the map. Larger panes also
  offer a Local/Regional button: it names the current view, and each side
  returns to the zoom last used there. The car remembers the last zoom,
  including fractional pinch levels, across sessions independently of the
  phone. The normal status card combines both scan ages on one line, for
  example `LWX 5m · Mosaic 1m`. The host may collapse the card on narrow
  screens, where a small label keeps the primary scan age visible.
- Tap the circled N next to Layers to switch from north up to heading up.
  In heading-up mode the filled compass tip points north, updating in
  five-degree steps. Tap it to lock north up again. The car remembers the selection.
  Heading comes from GPS course while moving. At a stop the last heading
  holds. Pan freezes rotation until recenter.
- Both orientations use MapLibre and OpenFreeMap vector tiles. Major roads,
  shields and place names sit above radar and below warning outlines.
  Smaller roads appear beneath radar as you zoom in. Town names stay
  upright and street names follow the road. Business labels are hidden.
  OpenFreeMap receives tile requests for the area on screen. No Mapbox key
  is sent to OpenFreeMap. The phone's selected raster map appears during
  startup and if WebGL or vector tiles are unavailable. Labels embedded in
  those fallback images rotate with the map.
- Rain, snow & ice uses the regional MRMS surface classification below
  zoom 8 and the local radar classification from zoom 8 once available.
  These products can differ. Only one paints at a time.
- The car surveys about 100 km around the last settled location, even
  while panning. Watches are dashed, flood warnings solid and
  heavier, wind and marine warnings quieter. Only mapped polygons from
  available feeds can appear.
- Warnings (default on) and Watches (default off) are independent Layers
  switches across hazard types. Both off stops the nearby survey.
  NWS polygons appear as their boundaries load. Incomplete surveys retry
  after 15 seconds with backoff up to the regular five-minute interval.
- The Layers menu saves those switches, storm tracks, lightning and
  precipitation type separately from phone preferences. Radar opacity
  steps through Light, Medium (default) and Strong.
- The arrow turns blue with a usable GPS course. Gray means course unknown.
  After 45 seconds without a good position the arrow disappears. It keeps
  updating after a pan, when the map no longer follows it.
- While following, the nearest WSR-88D takes over once it is more than
  3 km closer than the current station. Outside 250 km, selection falls
  back to the normal radar service. Recenter resumes following after a pan.

## Build and install

```
npm --prefix client run app:build
cd app && npx cap sync android && cd android
./gradlew assembleCartest testCartestUnitTest lintCartest
```

Output: `app/build/outputs/apk/cartest/app-cartest.apk`, application id
`com.aryeh95.sweep.cartest`, so it installs beside the real app. It is signed
with the building machine's debug key. To keep an existing build signed with
a different key, use `./gradlew -PdrivePreview assembleCartest` for a separate
Sweep Drive install (`com.aryeh95.sweep.drivepreview`). Both tasks write the
same APK path. Check the package before installing.

Open Sweep Drive on the phone and enable location. For a sideloaded build,
use Google's [Desktop Head Unit](https://developer.android.com/training/cars/testing/dhu)
with the head unit server and `adb forward tcp:5277 tcp:5277`. Reconnect
if the launcher hasn't refreshed. Successful projection in the emulator
doesn't establish eligibility on a vehicle head unit.

## Signed in-place test

Dispatch Build on `android-auto-test` to build a non-debuggable
`com.aryeh95.sweep` APK with `-PcarRelease` and the repository signing key.
The branch run skips kiosk and release publishing. Verify the APK signing
certificate against the installed app before using `adb install -r`.
A normal release build still excludes the car sources.

## Google Play bundle

The same branch run uploads `Sweep-<version>-play-bundle`, the signed `.aab`
Play needs. Raise `versionCode` in `app/android/app/build.gradle` before each
upload after the first: Play refuses a code it has already seen.

## Sweep Radar widget

Add Sweep Radar from the launcher's Widgets menu. Tap the initial location
prompt or the timestamp to center it on a foreground fix. The map opens
Sweep Drive, and the circular arrow requests a new snapshot. The widget
uses the last setup or car location without background location permission.

The widget shows the IEM US composite, with the nearest station as a
geographic reference. The time is the composite's valid time. The widget
requests updates every 30 minutes and on fresh car fixes at most once per
five minutes. Android can delay jobs. Tracks and lightning follow car
preferences when saved and otherwise default on. Limited layers means an
optional feed was unavailable or outside its freshness window.

A launcher widget and a dashboard card are separate integrations. This
build does not request a navigation or media role.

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

The status card shows a map failure by name. Its detail line says
whether permission or GPS is missing. Log: `adb logcat -s SweepCar`. The build
is debuggable, so the page also appears in `chrome://inspect`.
