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
        assertEquals("LWX · 4 min ago", s.radarLine());
        assertEquals("Following you", s.locationLine());
        s.update("not json");
        assertEquals("LWX · 4 min ago", s.radarLine());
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
        assertEquals(2, pane.getRows().size());
        controller.moveToState(Lifecycle.State.DESTROYED);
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
        // The car can resize the map (split screen).
        radar.onSurfaceAvailable(new SurfaceContainer(
                new Surface(new SurfaceTexture(2)), 800, 480, 160));
        assertEquals(status.error, CarStatus.Page.LOADING, status.page);
        radar.release();
        radar.recenter(); // A late button press must not crash.
    }
}
