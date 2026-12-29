package com.aryeh95.sweep.car;

import static android.Manifest.permission.ACCESS_COARSE_LOCATION;
import static android.Manifest.permission.ACCESS_FINE_LOCATION;

import android.content.pm.PackageManager;

import androidx.annotation.DrawableRes;
import androidx.annotation.NonNull;
import androidx.car.app.AppManager;
import androidx.car.app.CarContext;
import androidx.car.app.Screen;
import androidx.car.app.model.Action;
import androidx.car.app.model.ActionStrip;
import androidx.car.app.model.CarIcon;
import androidx.car.app.model.Pane;
import androidx.car.app.model.PaneTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.Template;
import androidx.car.app.navigation.model.MapController;
import androidx.car.app.navigation.model.MapWithContentTemplate;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.drawable.IconCompat;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;

import com.aryeh95.sweep.R;

import java.util.Arrays;

/** Live radar and host-rendered controls. */
final class RadarScreen extends Screen implements DefaultLifecycleObserver {
    private final CarStatus status = new CarStatus();
    private final RadarSurface surface;
    private String shown = "";
    private final int[] compass;

    RadarScreen(@NonNull CarContext context) {
        super(context);
        android.content.res.TypedArray icons = context.getResources().obtainTypedArray(R.array.car_compass);
        try {
            compass = new int[icons.length()];
            for (int i = 0; i < compass.length; i++) {
                compass[i] = icons.getResourceId(i, R.drawable.ic_car_north);
            }
        } finally {
            icons.recycle();
        }
        status.locationGranted = hasLocation();
        surface = new RadarSurface(context, status, this::refresh);
        getLifecycle().addObserver(this);
    }

    @Override
    public void onCreate(@NonNull LifecycleOwner owner) {
        getCarContext().getCarService(AppManager.class).setSurfaceCallback(surface);
        if (!status.locationGranted) {
            getCarContext().requestPermissions(
                    Arrays.asList(ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION),
                    ContextCompat.getMainExecutor(getCarContext()),
                    (granted, rejected) -> {
                        status.locationGranted = hasLocation();
                        if (status.locationGranted) surface.recenter();
                        refresh();
                    });
        }
    }

    @Override
    public void onDestroy(@NonNull LifecycleOwner owner) {
        surface.release();
    }

    private String templateKey() {
        return status.radarLine() + "\n" + status.detailLine() + status.regional + status.compact
                + ":" + status.northStep;
    }

    private void refresh() {
        if (!templateKey().equals(shown)) invalidate();
    }

    private boolean hasLocation() {
        return ContextCompat.checkSelfPermission(getCarContext(), ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED
                || ContextCompat.checkSelfPermission(getCarContext(), ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
    }

    @NonNull
    @Override
    public Template onGetTemplate() {
        String radar = status.radarLine();
        String detail = status.detailLine();
        shown = templateKey();
        Row.Builder row = new Row.Builder().setTitle(radar);
        if (!detail.isEmpty()) row.addText(detail);
        Pane pane = new Pane.Builder().addRow(row.build()).build();
        PaneTemplate content = new PaneTemplate.Builder(pane).build();
        // Names the view on screen, not the one a tap leads to: read as a
        // status, "Regional" over a close-up looked like the wrong view.
        Action scale = new Action.Builder()
                .setTitle(status.regional ? "Regional" : "Local")
                .setFlags(Action.FLAG_IS_PERSISTENT)
                .setOnClickListener(surface::switchScale)
                .build();
        ActionStrip mapActions = new ActionStrip.Builder()
                .addAction(Action.PAN)
                .addAction(button(R.drawable.ic_car_recenter, surface::recenter))
                .addAction(button(R.drawable.ic_car_plus, surface::zoomIn))
                .addAction(button(R.drawable.ic_car_minus, surface::zoomOut))
                .build();
        Action layers = new Action.Builder()
                .setIcon(new CarIcon.Builder(IconCompat.createWithResource(
                        getCarContext(), R.drawable.ic_car_layers)).build())
                .setFlags(Action.FLAG_IS_PERSISTENT)
                .setOnClickListener(() -> getScreenManager().push(
                        new LayerScreen(getCarContext(), surface::sendLayers)))
                .build();
        boolean headingUp = LayerScreen.prefs(getCarContext()).getBoolean("headingUp", false);
        Action orientation = button(headingUp ? compass[status.northStep] : R.drawable.ic_car_north,
                this::toggleOrientation);
        ActionStrip.Builder tools = new ActionStrip.Builder().addAction(layers).addAction(orientation);
        // Narrow panes keep layers and the host's zoom buttons.
        if (!status.compact) tools.addAction(scale);
        return new MapWithContentTemplate.Builder()
                .setContentTemplate(content)
                .setActionStrip(tools.build())
                .setMapController(new MapController.Builder()
                        .setMapActionStrip(mapActions)
                        .build())
                .build();
    }

    void toggleOrientation() {
        android.content.SharedPreferences prefs = LayerScreen.prefs(getCarContext());
        boolean headingUp = !prefs.getBoolean("headingUp", false);
        prefs.edit().putBoolean("headingUp", headingUp).apply();
        status.northStep = 0;
        surface.sendOrientation();
        androidx.car.app.CarToast.makeText(getCarContext(), headingUp ? "Heading up" : "North up",
                androidx.car.app.CarToast.LENGTH_SHORT).show();
        invalidate();
    }

    void onThemeChanged() {
        surface.sendTheme();
    }

    /** Persistent: the car otherwise hides map buttons after a few seconds. */
    private Action button(@DrawableRes int icon, Runnable onClick) {
        return new Action.Builder()
                .setFlags(Action.FLAG_IS_PERSISTENT)
                .setIcon(new CarIcon.Builder(
                        IconCompat.createWithResource(getCarContext(), icon)).build())
                .setOnClickListener(onClick::run)
                .build();
    }
}
