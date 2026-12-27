package com.aryeh95.sweep.car;

import static org.junit.Assert.*;

import android.content.Context;
import android.graphics.Bitmap;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

import com.aryeh95.sweep.R;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class RadarWidgetTest {
    private final Context context = RuntimeEnvironment.getApplication();

    @Test public void ignoresOldOrInvalidFixes() {
        RadarWidget.save(context, 38, -77, 1000);
        RadarWidget.save(context, 42, -71, 500);
        RadarWidget.save(context, Double.NaN, -100, 1200);
        assertEquals(38f, RadarWidget.prefs(context).getFloat("lat", 0), 0f);
        new RadarWidget().onDisabled(context);
        assertFalse(RadarWidget.prefs(context).contains("time"));
    }

    @Test public void portraitAndLandscapeRespectMemoryBudget() {
        assertArrayEquals(new int[]{384, 768}, RadarWidget.dimensions(150, 300));
        assertArrayEquals(new int[]{768, 512}, RadarWidget.dimensions(450, 300));
        assertArrayEquals(new int[]{640, 640}, RadarWidget.dimensions(0, 0));
    }

    @Test public void delayedDataHasAnExplicitLabel() {
        long now = System.currentTimeMillis();
        assertTrue(RadarWidget.label(context, "LWX", now).contains("LWX"));
        assertTrue(RadarWidget.label(context, "LWX", now - 800000).contains("Delayed"));
    }

    @Test public void remoteViewsInflateWithMapAndRefresh() {
        Bitmap map = Bitmap.createBitmap(640, 480, Bitmap.Config.ARGB_8888);
        View v = RadarWidget.views(context, map, "Radar", false).apply(context, new FrameLayout(context));
        assertNotNull(((ImageView)v.findViewById(R.id.widget_map)).getDrawable());
        assertEquals("Radar", ((TextView)v.findViewById(R.id.widget_status)).getText());
        assertTrue(v.findViewById(R.id.widget_refresh).hasOnClickListeners());
    }
}
