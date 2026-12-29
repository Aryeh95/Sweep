package com.aryeh95.sweep.car;

import org.json.JSONException;
import org.json.JSONObject;

/** Side-panel wording, from what the page and the native side know. */
final class CarStatus {
    enum Page { STARTING, LOADING, READY, FAILED }

    Page page = Page.STARTING;
    String error = "";
    boolean locationGranted;
    boolean following;
    boolean hasFix;
    String source;
    boolean stale;
    boolean regional;
    boolean compact;
    int northStep;

    // Invert the displayed course. A small dead band prevents jitter
    // between adjacent five-degree icons, including at true north.
    boolean setBearing(double bearing) {
        if (!Double.isFinite(bearing)) return false;
        double north = (-bearing % 360 + 360) % 360;
        double delta = (north - northStep * 5 + 540) % 360 - 180;
        if (Math.abs(delta) < 3) return false;
        northStep = (int) Math.round(north / 5) % 72;
        return true;
    }
    String secondary = "";
    String overlayDelay = "";
    int ageMin = -1;

    /** Apply a status report from CarBridge.js. */
    void update(String json) {
        try {
            JSONObject o = new JSONObject(json);
            stale = o.optBoolean("stale");
            regional = o.optBoolean("regional");
            overlayDelay = o.optString("overlayDelay", "");
            secondary = o.optString("secondary", "");
            following = o.optBoolean("following");
            hasFix = o.optBoolean("hasFix");
            source = o.isNull("source") ? null : o.optString("source");
            ageMin = o.isNull("ageMin") ? -1 : o.optInt("ageMin", -1);
        } catch (JSONException ignored) {
            // Keep the last good report.
        }
    }

    String radarLine() {
        switch (page) {
            case FAILED:
                return "Map failed: " + error;
            case STARTING:
                return "Waiting for the car screen";
            case LOADING:
                return "Loading map";
            default:
                if (source == null || ageMin < 0) return compact ? "Loading radar" : "Waiting for radar data";
                String age = ageMin < 1 ? "now" : ageMin + "m";
                if (!compact && !secondary.isEmpty()) return source + " " + age + " · " + secondary;
                return source + " · " + age;
        }
    }

    String detailLine() {
        if (page != Page.READY) return "";
        if (!locationGranted || !following || !hasFix) return locationLine();
        if (stale || ageMin >= 12) return "Radar delayed";
        if (!overlayDelay.isEmpty()) return overlayDelay + " delayed";
        return "";
    }

    String locationLine() {
        if (!locationGranted) return compact ? "Location off" : "Enable location when parked.";
        if (!following) return hasFix ? "Recenter to follow" : "Not following";
        return hasFix ? "Following you" : "Waiting for GPS";
    }
}
