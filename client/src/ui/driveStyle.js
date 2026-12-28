// Both renderers share the OpenMapTiles source and camera. Keeping water
// and local streets below the radar preserves the precipitation colours.
const day = {
  land: "#f3f1e9", water: "#add5e7", park: "#dce8d6", border: "#87949c",
  minor: "#bfbdb7", local: "#aba9a3", primary: "#6a7686", motorway: "#bb6227",
  ink: "#1c3249", halo: "#ffffff",
};
const night = {
  land: "#17202c", water: "#0b344d", park: "#193134", border: "#718096",
  minor: "#414d5f", local: "#5d6b7f", primary: "#a7b8cb", motorway: "#f2ba72",
  ink: "#f4f7ff", halo: "#111b2a",
};

const width = (start, end) => ["interpolate", ["exponential", 1.3], ["zoom"], 6, start, 14, end];
const road = (id, classes, minzoom, color, size, opacity) => ({
  id, type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom,
  filter: ["all", ["==", ["geometry-type"], "LineString"], ["in", ["get", "class"], ["literal", classes]]],
  layout: { "line-cap": "round", "line-join": "round" },
  paint: { "line-color": color, "line-width": size, "line-opacity": opacity },
});

/**
 * Split the car style at the radar plane. MapLibre zoom is one below Leaflet.
 * Reuse the provider's route filters, language rules and road name placement.
 * @param {object} style OpenFreeMap Bright style.
 * @param {boolean} dark Night palette.
 * @param {boolean} foreground Draw above precipitation.
 * @returns {object} MapLibre style.
 */
export function driveStyle(style, dark, foreground = true) {
  const c = dark ? night : day;
  const common = { version: 8, sources: { openmaptiles: style.sources.openmaptiles } };
  if (!foreground) {
    return { ...common, layers: [
      { id: "ground", type: "background", paint: { "background-color": c.land } },
      { id: "park", type: "fill", source: "openmaptiles", "source-layer": "park",
        paint: { "fill-color": c.park } },
      { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water",
        paint: { "fill-color": c.water } },
      { id: "states", type: "line", source: "openmaptiles", "source-layer": "boundary",
        filter: ["<=", ["get", "admin_level"], 4],
        paint: { "line-color": c.border, "line-width": 1.2, "line-dasharray": [4, 3] } },
      road("streets", ["minor", "service", "residential", "unclassified"], 11, c.minor, width(0.3, 1.6), 0.9),
      road("tertiary", ["tertiary"], 10, c.local, width(0.5, 2), 0.95),
      road("secondary", ["secondary"], 8, c.local, width(0.7, 2.5), 0.95),
    ] };
  }

  const major = ["trunk", "primary"];
  const layers = [
    road("primary-outline", major, 7, c.halo, width(1.8, 5.5), 0.48),
    road("primary", major, 7, c.primary, width(0.85, 4), 0.84),
    road("interstate-outline", ["motorway"], 5, c.halo, width(2.5, 7), 0.74),
    road("interstate", ["motorway"], 5, c.motorway, width(1.35, 5), 0.97),
  ];
  for (const layer of style.layers) {
    const { id, type, layout } = layer;
    if (type !== "symbol" || !layout?.["text-field"]) continue;
    if (id.includes("shield") && layer["source-layer"] === "transportation_name") {
      const interstate = id === "highway-shield-us-interstate";
      layers.push({
        ...layer,
        layout: {
          ...layout, "icon-size": 1.35, "text-size": 13, "symbol-spacing": 255,
          "icon-rotation-alignment": "viewport", "text-rotation-alignment": "viewport",
          ...(interstate ? {
            "icon-image": ["concat", "sweep-interstate-", ["get", "ref_length"]],
            "icon-size": 1, "text-offset": [0, 0.1],
          } : {}),
        },
        paint: { "text-color": interstate ? "#fff" : "#18222f" },
      });
      continue;
    }
    const place = layer["source-layer"] === "place";
    if (!place && !["highway-name-major", "highway-name-minor"].includes(id)) continue;
    const large = /city|country|state/.test(id);
    const small = /other|village/.test(id);
    layers.push({
      ...layer, minzoom: Math.max(layer.minzoom || 0, small ? 10 : 0),
      layout: {
        ...layout, ...(place ? { "text-rotation-alignment": "viewport" } : {}),
        "text-size": large ? 18 : small || !place ? 13 : 15,
        "text-padding": 4,
      },
      paint: {
        "text-color": c.ink, "text-halo-color": c.halo, "text-halo-width": large ? 2 : 1.6,
      },
    });
  }
  return { ...common, sprite: style.sprite, glyphs: style.glyphs, layers };
}
