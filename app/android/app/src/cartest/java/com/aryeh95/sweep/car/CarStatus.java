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
    int ageMin = -1;

    /** Apply a status report from CarBridge.js. */
    void update(String json) {
        try {
            JSONObject o = new JSONObject(json);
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
                if (source == null || ageMin < 0) return "Waiting for radar data";
                return source + " · " + (ageMin < 1 ? "now" : ageMin + " min ago");
        }
    }

    String locationLine() {
        if (!locationGranted) return "Not allowed. Check your phone when parked.";
        if (!following) return hasFix ? "Map moved. Tap recenter to follow." : "Not following";
        return hasFix ? "Following you" : "Waiting for GPS";
    }
}
