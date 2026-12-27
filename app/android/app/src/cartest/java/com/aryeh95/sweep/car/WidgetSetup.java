package com.aryeh95.sweep.car;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.*;
import android.content.pm.PackageManager;
import android.location.*;
import android.os.*;
import android.widget.*;
import androidx.core.location.LocationManagerCompat;
import androidx.core.content.ContextCompat;

public class WidgetSetup extends Activity {
    private TextView message;
    private android.os.CancellationSignal cancel;
    private Button action;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        int inset = Math.round(22 * getResources().getDisplayMetrics().density);
        panel.setPadding(inset, inset, inset, inset);
        TextView title = new TextView(this);
        title.setText("Sweep Radar");
        title.setTextSize(24);
        panel.addView(title);
        message = new TextView(this);
        message.setPadding(0, inset, 0, inset);
        panel.addView(message);
        action = new Button(this);
        panel.addView(action);
        setContentView(panel);
        locate();
    }

    @SuppressLint("MissingPermission")
    private void locate() {
        if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            message.setText("Allow location while using Sweep to center the radar.");
            action.setText("Allow location");
            action.setOnClickListener(v -> requestPermissions(new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 1));
            return;
        }
        message.setText("Finding your location…");
        action.setEnabled(false);
        LocationManager manager = getSystemService(LocationManager.class);
        String provider = manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
                ? LocationManager.NETWORK_PROVIDER : LocationManager.GPS_PROVIDER;
        cancel = new CancellationSignal();
        LocationManagerCompat.getCurrentLocation(manager, provider, cancel,
                ContextCompat.getMainExecutor(this), fix -> {
                    if (isFinishing() || isDestroyed()) return;
                    action.setEnabled(true);
                    if (fix == null) {
                        message.setText("No location available. Check location settings and try again.");
                        action.setText("Retry");
                        action.setOnClickListener(v -> locate());
                        return;
                    }
                    RadarWidget.save(this, fix.getLatitude(), fix.getLongitude(), fix.getTime());
                    boolean pinned = RadarWidget.ids(this).length > 0;
                    message.setText("Uses your last location. Tap the scan time to recenter, the arrow to refresh, or the map to open Sweep.");
                    action.setText(pinned ? "Refresh radar" : "Add to home screen");
                    action.setOnClickListener(v -> {
                        if (pinned) RadarWidget.schedule(this);
                        else if (Build.VERSION.SDK_INT < 26 || !getSystemService(AppWidgetManager.class)
                                .requestPinAppWidget(new ComponentName(this, RadarWidget.class), null, null))
                            Toast.makeText(this, "Add Sweep Radar from your launcher’s Widgets menu.", Toast.LENGTH_LONG).show();
                        finish();
                    });
                });
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        locate();
    }

    @Override protected void onDestroy() {
        if (cancel != null) cancel.cancel();
        super.onDestroy();
    }
}
