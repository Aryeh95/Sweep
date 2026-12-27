package com.aryeh95.sweep.car;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.*;
import android.graphics.Bitmap;
import android.text.format.DateFormat;
import android.widget.RemoteViews;

import com.aryeh95.sweep.MainActivity;
import com.aryeh95.sweep.R;
import org.json.*;
import java.util.Date;

public class RadarWidget extends AppWidgetProvider {
    static final int JOB = 431;
    private static final String REFRESH = "sweep.widget.REFRESH";

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("radar_widget", 0);
    }

    static int[] ids(Context c) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, RadarWidget.class));
    }

    static void carFix(Context c, String json) {
        if (ids(c).length == 0) return;
        try {
            JSONArray a = new JSONObject(json).optJSONArray("widgetFix");
            if (a != null) save(c, a.getDouble(0), a.getDouble(1), a.getLong(2));
        } catch (JSONException ignored) { }
    }

    static void save(Context c, double lat, double lon, long time) {
        SharedPreferences p = prefs(c);
        if (time <= p.getLong("time", 0) || !(Math.abs(lat) <= 85 && Math.abs(lon) <= 180)) return;
        p.edit().putFloat("lat", (float)lat).putFloat("lon", (float)lon).putLong("time", time).apply();
        if (time - p.getLong("requested", 0) >= 300000 && ids(c).length > 0) schedule(c);
    }

    // Render once for all hosts. A second widget may need the other axis.
    static int[] dimensions(int width, int height) {
        if (width <= 0 || height <= 0) return new int[]{640, 640};
        float scale = 768f / Math.max(width, height);
        return new int[]{Math.max(384, Math.round(width * scale)),
                Math.max(384, Math.round(height * scale))};
    }

    static int[] canvasSize(Context c) {
        int w = 0, h = 0;
        for (int id : ids(c)) {
            android.os.Bundle options = AppWidgetManager.getInstance(c).getAppWidgetOptions(id);
            int[] size = dimensions(options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH),
                    options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT));
            w = Math.max(w, size[0]);
            h = Math.max(h, size[1]);
        }
        return new int[]{w, h};
    }

    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id,
                                                    android.os.Bundle options) {
        schedule(c);
    }

    static void schedule(Context c) {
        if (!prefs(c).contains("time")) {
            display(c, null, "Tap to locate", true);
            return;
        }
        JobScheduler jobs = c.getSystemService(JobScheduler.class);
        if (jobs.getPendingJob(JOB) != null) return;
        prefs(c).edit().putLong("requested", System.currentTimeMillis()).apply();
        if (jobs.schedule(new JobInfo.Builder(JOB, new ComponentName(c, WidgetJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setOverrideDeadline(5000).build()) != JobScheduler.RESULT_SUCCESS)
            display(c, null, "Refresh failed", false);
    }

    @Override public void onUpdate(Context c, AppWidgetManager manager, int[] ids) {
        display(c, null, "Loading radar", false);
        schedule(c);
    }

    @Override public void onDisabled(Context c) {
        c.getSystemService(JobScheduler.class).cancel(JOB);
        prefs(c).edit().clear().apply();
    }

    @Override public void onReceive(Context c, Intent intent) {
        if (REFRESH.equals(intent.getAction())) {
            RemoteViews pending = new RemoteViews(c.getPackageName(), R.layout.radar_widget);
            pending.setTextViewText(R.id.widget_status, "Refreshing…");
            AppWidgetManager.getInstance(c).partiallyUpdateAppWidget(ids(c), pending);
            schedule(c);
        } else super.onReceive(c, intent);
    }

    static String label(Context c, String site, long time) {
        Date date = new Date(time);
        String stamp = DateFormat.getTimeFormat(c).format(date);
        if (Math.abs(System.currentTimeMillis() - time) >= 12 * 60000L)
            return "Delayed · " + DateFormat.format("MMM d", date) + " " + stamp;
        return (site.isEmpty() ? "Radar" : "Near " + site) + "\n" + DateFormat.format("MMM d", date) + " · " + stamp;
    }

    static RemoteViews views(Context c, Bitmap map, String title, boolean locate) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.radar_widget);
        v.setTextViewText(R.id.widget_status, title);
        v.setTextViewText(R.id.widget_credit, map == null ? "Sweep Radar" : c.getString(R.string.widget_credit));
        v.setImageViewBitmap(R.id.widget_map, map);
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        Intent open = new Intent(c, locate ? WidgetSetup.class : MainActivity.class);
        v.setOnClickPendingIntent(R.id.widget_map, PendingIntent.getActivity(c, 0, open, flags));
        v.setOnClickPendingIntent(R.id.widget_status, PendingIntent.getActivity(c, 1,
                new Intent(c, WidgetSetup.class), flags));
        v.setOnClickPendingIntent(R.id.widget_refresh, PendingIntent.getBroadcast(c, 2,
                new Intent(c, RadarWidget.class).setAction(REFRESH), flags));
        return v;
    }

    static void display(Context c, Bitmap map, String title, boolean locate) {
        AppWidgetManager.getInstance(c).updateAppWidget(ids(c), views(c, map, title, locate));
    }
}
