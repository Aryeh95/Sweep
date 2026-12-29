package com.aryeh95.sweep.car;

import static org.junit.Assert.assertEquals;

import android.graphics.Rect;
import android.graphics.SurfaceTexture;
import android.view.Surface;

import androidx.car.app.SurfaceContainer;
import androidx.car.app.model.Pane;
import androidx.car.app.model.PaneTemplate;
import androidx.car.app.navigation.model.MapWithContentTemplate;
import androidx.car.app.testing.ScreenController;
import androidx.car.app.testing.TestCarContext;
import androidx.lifecycle.Lifecycle;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class CarScreenTest {
    @Test
    public void statusLines() {
        CarStatus s = new CarStatus();
        assertEquals("Waiting for the car screen", s.radarLine());
        s.page = CarStatus.Page.READY;
        assertEquals("Waiting for radar data", s.radarLine());
        s.locationGranted = true;
        s.update("{\"following\":true,\"hasFix\":false,\"source\":\"LWX\",\"ageMin\":0}");
        assertEquals("LWX · now", s.radarLine());
        assertEquals("Waiting for GPS", s.locationLine());
        s.update("{\"following\":true,\"hasFix\":true,\"source\":\"LWX\",\"ageMin\":4}");
        assertEquals("LWX · 4m", s.radarLine());
        assertEquals("Following you", s.locationLine());
        s.update("not json");
        assertEquals("LWX · 4m", s.radarLine());
    }

    @Test
    public void compactCardShowsOnlyUsefulDetails() {
        CarStatus s = new CarStatus();
        s.page = CarStatus.Page.READY;
        s.locationGranted = s.hasFix = s.following = true;
        s.ageMin = 2;
        assertEquals("", s.detailLine());
        s.source = "LWX";
        s.secondary = "Mosaic 1m";
        assertEquals("LWX 2m · Mosaic 1m", s.radarLine());
        assertEquals("", s.detailLine());
        s.ageMin = 12;
        assertEquals("Radar delayed", s.detailLine());
        s.following = false;
        assertEquals("Recenter to follow", s.detailLine());
    }

    @Test
    public void screenBuildsATemplateTheLibraryAccepts() {
        TestCarContext car = TestCarContext.createCarContext(
                RuntimeEnvironment.getApplication());
        RadarScreen screen = new RadarScreen(car);
        ScreenController controller = new ScreenController(screen);
        controller.moveToState(Lifecycle.State.RESUMED);
        MapWithContentTemplate t = (MapWithContentTemplate) screen.onGetTemplate();
        assertEquals(4, t.getMapController().getMapActionStrip().getActions().size());
        Pane pane = ((PaneTemplate) t.getContentTemplate()).getPane();
        assertEquals(1, pane.getRows().size());
        assertEquals(3, t.getActionStrip().getActions().size());
        // Pan is a standard action and cannot carry flags; everything else stays.
        for (androidx.car.app.model.Action a : t.getMapController().getMapActionStrip().getActions()) {
            if (a.getType() == androidx.car.app.model.Action.TYPE_CUSTOM) {
                assertEquals(androidx.car.app.model.Action.FLAG_IS_PERSISTENT, a.getFlags());
            }
        }
        for (androidx.car.app.model.Action a : t.getActionStrip().getActions()) {
            assertEquals(androidx.car.app.model.Action.FLAG_IS_PERSISTENT, a.getFlags());
        }
        assertEquals("Local", t.getActionStrip().getActions().get(2).getTitle().toString());
        controller.moveToState(Lifecycle.State.DESTROYED);
    }

    @Test
    public void orientationPersistsAndCanBeReset() {
        TestCarContext car = TestCarContext.createCarContext(RuntimeEnvironment.getApplication());
        RadarScreen screen = new RadarScreen(car);
        ScreenController controller = new ScreenController(screen);
        controller.moveToState(Lifecycle.State.RESUMED);
        assertEquals(false, LayerScreen.prefs(car).getBoolean("headingUp", false));
        screen.toggleOrientation();
        assertEquals(true, LayerScreen.prefs(car).getBoolean("headingUp", false));
        screen.toggleOrientation();
        assertEquals(false, LayerScreen.prefs(car).getBoolean("headingUp", true));
        controller.moveToState(Lifecycle.State.DESTROYED);
    }

    @Test
    public void restoreZoomAcrossCarSessions() {
        TestCarContext car = TestCarContext.createCarContext(RuntimeEnvironment.getApplication());
        RadarSurface first = new RadarSurface(car, new CarStatus(), () -> { });
        assertEquals("8.0", android.net.Uri.parse(first.startUrl()).getQueryParameter("zoom"));
        first.saveZoom(11.25);
        first.saveZoom(6.75);
        first.saveZoom(Double.NaN);
        first.saveZoom(20);
        first.release();
        CarStatus status = new CarStatus();
        RadarSurface reopened = new RadarSurface(car, status, () -> { });
        android.net.Uri uri = android.net.Uri.parse(reopened.startUrl());
        assertEquals("6.75", uri.getQueryParameter("zoom"));
        assertEquals("11.25", uri.getQueryParameter("localZoom"));
        assertEquals("6.75", uri.getQueryParameter("regionalZoom"));
        assertEquals(true, status.regional);
        reopened.release();
    }

    @Test
    public void compassPointsToNorthAndWrapsWithoutJitter() {
        CarStatus s = new CarStatus();
        assertEquals(true, s.setBearing(90));
        assertEquals(270, s.northStep * 5);
        assertEquals(false, s.setBearing(92));
        assertEquals(true, s.setBearing(180));
        assertEquals(180, s.northStep * 5);
        assertEquals(true, s.setBearing(-90));
        assertEquals(90, s.northStep * 5);
        assertEquals(true, s.setBearing(719));
        assertEquals(0, s.northStep);
        assertEquals(false, s.setBearing(361));
        assertEquals(false, s.setBearing(Double.NaN));
        TestCarContext car = TestCarContext.createCarContext(RuntimeEnvironment.getApplication());
        android.content.res.TypedArray icons = car.getResources().obtainTypedArray(com.aryeh95.sweep.R.array.car_compass);
        java.util.Set<Integer> seen = new java.util.HashSet<>();
        for (int i = 0; i < icons.length(); i++) seen.add(icons.getResourceId(i, 0));
        icons.recycle();
        assertEquals(false, seen.contains(0));
        assertEquals(72, seen.size());
    }

    @Test
    public void layerMenuUsesNativeToggles() {
        TestCarContext car = TestCarContext.createCarContext(RuntimeEnvironment.getApplication());
        LayerScreen layers = new LayerScreen(car, () -> { });
        androidx.car.app.model.ListTemplate template =
                (androidx.car.app.model.ListTemplate) layers.onGetTemplate();
        assertEquals(6, template.getSingleList().getItems().size());
        androidx.car.app.model.Row warnings = (androidx.car.app.model.Row) template.getSingleList().getItems().get(0);
        androidx.car.app.model.Row watches = (androidx.car.app.model.Row) template.getSingleList().getItems().get(1);
        assertEquals("Warnings", warnings.getTitle().toString());
        assertEquals("Watches", watches.getTitle().toString());
        assertEquals(true, warnings.getToggle().isChecked());
        assertEquals(false, watches.getToggle().isChecked());
        LayerScreen.prefs(car).edit().putBoolean("warnings", false).putBoolean("watches", true).apply();
        androidx.car.app.model.ListTemplate restored = (androidx.car.app.model.ListTemplate)
                new LayerScreen(car, () -> { }).onGetTemplate();
        assertEquals(false, ((androidx.car.app.model.Row) restored.getSingleList().getItems().get(0)).getToggle().isChecked());
        assertEquals(true, ((androidx.car.app.model.Row) restored.getSingleList().getItems().get(1)).getToggle().isChecked());
        assertEquals(1, LayerScreen.strength(car));
        for (androidx.car.app.model.Item item : template.getSingleList().getItems().subList(0, 5)) {
            org.junit.Assert.assertNotNull(((androidx.car.app.model.Row) item).getToggle());
        }
    }

    @Test
    public void surfaceComesUpHidesReturnsAndReleases() {
        TestCarContext car = TestCarContext.createCarContext(RuntimeEnvironment.getApplication());
        CarStatus status = new CarStatus();
        RadarSurface radar = new RadarSurface(car, status, () -> { });
        SurfaceContainer container = new SurfaceContainer(
                new Surface(new SurfaceTexture(1)), 1280, 720, 160);
        radar.onStableAreaChanged(new Rect(400, 0, 1200, 720));
        radar.onSurfaceAvailable(container);
        assertEquals(status.error, CarStatus.Page.LOADING, status.page);
        radar.onScroll(10, 5);
        radar.onScale(-1, -1, 1.5f);
        radar.onSurfaceDestroyed(container);
        radar.onSurfaceAvailable(container);
        assertEquals(CarStatus.Page.LOADING, status.page);
        status.page = CarStatus.Page.READY;
        status.following = status.hasFix = status.locationGranted = true;
        status.source = "LWX";
        status.ageMin = 4;
        status.secondary = "Mosaic";
        for (int width : new int[]{770, 410, 1200}) {
            radar.onSurfaceAvailable(new SurfaceContainer(
                    new Surface(new SurfaceTexture(width)), width, 720, 160));
            radar.onStableAreaChanged(new Rect(20, 120, width - 80, 720));
            assertEquals(status.error, CarStatus.Page.READY, status.page);
            assertEquals("", status.detailLine());
            assertEquals(width == 410 ? "LWX · 4m" : "LWX 4m · Mosaic", status.radarLine());
            status.stale = true;
            assertEquals("Radar delayed", status.detailLine());
            status.stale = false;
        }
        radar.release();
        radar.recenter(); // A late button press must not crash.
    }
}
