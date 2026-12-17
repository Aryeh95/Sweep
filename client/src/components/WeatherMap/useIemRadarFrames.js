// Frame-list poller for the single-site super-res radar layer.
//
// Volume-scan timestamps can't be computed client-side (see iemRadar.js),
// so this hook keeps a live list from `/api/radar/frames`, which resolves
// the covering NEXRAD site and returns the actual scan times.
//
// Poll cadence is tied to the radar's own: a new volume scan appears every
// 3-6 min, and the server caches frame lists for 45 s, so polling every
// 60 s costs at most one upstream call per minute while keeping the
// displayed frame age honest to within a minute.

import { useState, useEffect, useRef, useCallback } from "react";
import axios from "axios";

const POLL_INTERVAL_MS = 60 * 1000;

// Coordinate movement below this doesn't change the covering radar, so
// it shouldn't restart the poller. A NEXRAD's useful range is 230 km;
// 0.05° (~5 km) is far below the scale at which the assigned site
// changes, and it stops map-pan jitter from re-triggering the effect.
const COORD_EPSILON = 0.05;

/**
 * Poll the server for the current single-site radar frame list.
 *
 * @param {object} params
 * @param {Number|null} params.latitude
 * @param {Number|null} params.longitude
 * @param {String} [params.siteOverride] settings.json `radarSite`; the server applies it, this
 *   hook only refetches immediately when it changes
 * @param {Boolean} params.enabled false pauses polling entirely (layer hidden / other source selected)
 * @param {Boolean} [params.paused] true suspends polling but KEEPS the last list (screensaver up / tab hidden)
 * @returns {{site: String|null, fallbackFrom: String|null, frames: Array, mosaic: {epoch: Number, valid: String}|null, satellite: {ir: Object|null, vis: Object|null}|null, stale: Boolean, loading: Boolean, available: Boolean}} the resolved site, optional offline primary site failed over from, its recent frames, the composite mosaic's current time, and the GOES-East valid times per channel
 */
export default function useIemRadarFrames({ latitude, longitude, enabled, paused = false, siteOverride }) {
  const [state, setState] = useState({
    site: null,
    fallbackFrom: null,
    frames: [],
    mosaic: null,
    satellite: null,
    stale: false,
    loading: false,
    available: true,
  });

  // Quantise the coordinates so sub-epsilon panning doesn't restart the
  // effect. Rounding to a grid (rather than comparing to a previous
  // value) keeps this a pure function of the inputs, so the dep array
  // stays honest.
  const latKey = latitude != null ? Math.round(latitude / COORD_EPSILON) : null;
  const lonKey = longitude != null ? Math.round(longitude / COORD_EPSILON) : null;

  // Generation of the effect run a response belongs to: bumped by every
  // run and cleanup, and captured when a request starts, so a slow answer
  // for a previous point or override is dropped (a shared `cancelled`
  // boolean is reset by the next run and let it in).
  const genRef = useRef(0);

  // The override rides along as the `site` query too, not only via the
  // server's settings.json read: the Android app runs this controller
  // in-process with no settings file to read, so the query is the only
  // way the pin reaches it there. On the kiosk both agree.
  const siteOverrideRef = useRef(siteOverride);
  siteOverrideRef.current = siteOverride;

  const fetchFrames = useCallback(async (lat, lon) => {
    const gen = genRef.current;
    const params = { lat, lon };
    if (siteOverrideRef.current) params.site = siteOverrideRef.current;
    const query = JSON.stringify(params);
    try {
      const res = await axios.get("/api/radar/frames", { params });
      if (genRef.current !== gen) return;
      const { available, site, fallbackFrom, frames, mosaic, satellite } = res.data || {};
      const satelliteMeta = satellite && typeof satellite === "object" ? satellite : null;
      // The composite's current time rides along on every answer — even
      // a no-coverage one, since the mosaic is exactly what shows then.
      const mosaicMeta = mosaic && Number.isFinite(mosaic.epoch) ? mosaic : null;
      if (available === false) {
        // No NEXRAD coverage here (outside the US). Not an error — the
        // map simply stays on the mosaic layer.
        setState({ site: null, fallbackFrom: null, frames: [], mosaic: mosaicMeta, satellite: satelliteMeta, stale: false, loading: false, available: false });
        return;
      }
      // Keep a newer scan when the backup disappears and the primary
      // has only older scans. Never carry scans into a new query.
      const nextFrames = Array.isArray(frames) ? frames : [];
      setState((prev) => {
        if (prev.query === query && prev.frames.length &&
          (!nextFrames.length || prev.frames.at(-1).epoch > nextFrames.at(-1).epoch)) {
          return { ...prev, stale: true, loading: false, mosaic: mosaicMeta, satellite: satelliteMeta };
        }
        return {
          query, site: site || null, fallbackFrom: fallbackFrom || null, frames: nextFrames,
          mosaic: mosaicMeta, satellite: satelliteMeta, stale: false, loading: false, available: true,
        };
      });
    } catch {
      if (genRef.current !== gen) return;
      // Keep the last good frame list on screen but mark it stale, so a
      // failed refresh surfaces as visibly-aging radar rather than as a
      // frozen picture the user has no reason to distrust. The age
      // display does the rest on its own as the timestamps get older.
      setState((prev) => prev.query === query ? { ...prev, stale: true, loading: false } : {
        query, site: null, fallbackFrom: null, frames: [], mosaic: null, satellite: null,
        stale: true, loading: false, available: false,
      });
    }
  }, []);

  useEffect(() => {
    genRef.current += 1;
    if (!enabled || latKey == null || lonKey == null) {
      return () => { genRef.current += 1; };
    }
    // Paused (screensaver / hidden tab): no interval, but the last list
    // stays so the layers don't blank. The effect re-runs on resume and
    // fetches immediately, so the age chip catches up within a second.
    if (paused) return undefined;

    const lat = latKey * COORD_EPSILON;
    const lon = lonKey * COORD_EPSILON;

    setState((prev) => ({ ...prev, loading: true }));
    fetchFrames(lat, lon);
    const id = setInterval(() => fetchFrames(lat, lon), POLL_INTERVAL_MS);

    return () => {
      genRef.current += 1;
      clearInterval(id);
    };
  }, [enabled, paused, latKey, lonKey, fetchFrames, siteOverride]);  // eslint-disable-line react-hooks/exhaustive-deps -- siteOverride is a refetch trigger, not an input

  return state;
}
