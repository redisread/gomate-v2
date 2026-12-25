// GoMate warm vector map style: a compact OpenMapTiles style (30 layers) with
// Chinese-first labels, no sprite dependency and same-origin tile/glyph URLs
// so the map needs no remote style, planet or sprite requests.

const LABEL_NAME = ["coalesce", ["get", "name:zh"], ["get", "name:zh-Hans"], ["get", "name"]];

export const MAP_PALETTES = {
  light: {
    background: "#F5EFE4",
    residential: "#EFE7D9",
    urban: "#ECE4D6",
    wood: "#CFE1C1",
    grass: "#D8E7CB",
    park: "#D8E7CB",
    parkOutline: "#BED6AC",
    water: "#C8E0EC",
    waterway: "#B5D4E4",
    waterLabel: "#4F7A93",
    waterHalo: "#F5EFE4",
    path: "#B87A4B",
    roadMinor: "#FFFDF8",
    roadMinorCasing: "#E2D6C4",
    roadSecondary: "#FBE7BE",
    roadSecondaryCasing: "#DDBB88",
    roadPrimary: "#F4CE8A",
    roadPrimaryCasing: "#D4A35C",
    roadMotorway: "#F2BE78",
    roadMotorwayCasing: "#C78D4A",
    rail: "#C4B5A2",
    building: "#ECE2D2",
    buildingOutline: "#D9CBB6",
    boundary: "#B9A78F",
    placeLabel: "#3F3228",
    placeHalo: "#FBF4E5",
    roadLabel: "#6B5844",
    roadHalo: "#FBF4E5",
    poiLabel: "#5B4A3A",
    poiHalo: "#FBF4E5",
  },
  dark: {
    background: "#1A1714",
    residential: "#211E1A",
    urban: "#24201C",
    wood: "#202B20",
    grass: "#232E22",
    park: "#232E22",
    parkOutline: "#34452F",
    water: "#1E2C35",
    waterway: "#2B3F4C",
    waterLabel: "#9CC2D6",
    waterHalo: "#1A1714",
    path: "#B47B4E",
    roadMinor: "#3B342D",
    roadMinorCasing: "#2E2924",
    roadSecondary: "#4F4336",
    roadSecondaryCasing: "#332C25",
    roadPrimary: "#6E5536",
    roadPrimaryCasing: "#3D3226",
    roadMotorway: "#6E5536",
    roadMotorwayCasing: "#453729",
    rail: "#4A4138",
    building: "#2A2520",
    buildingOutline: "#3A332C",
    boundary: "#4A4138",
    placeLabel: "#EAE0D0",
    placeHalo: "#1A1714",
    roadLabel: "#D9CBB6",
    roadHalo: "#1A1714",
    poiLabel: "#D3C4AE",
    poiHalo: "#1A1714",
  },
};

function sameOriginUrl(path) {
  if (typeof location === "undefined") return path;
  // Keep `{z}`/`{range}` template tokens literal: `new URL()` percent-encodes braces.
  return `${location.protocol}//${location.host}${path}`;
}

function labelLayout(size, font = ["Noto Sans Regular"], extra = {}) {
  return {
    "text-field": LABEL_NAME,
    "text-font": font,
    "text-size": size,
    "text-max-width": 9,
    ...extra,
  };
}

function buildLayers(colors) {
  const roadFilter = (classes) => [
    "all",
    ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false],
    ["match", ["get", "brunnel"], ["bridge", "tunnel"], false, true],
    ["match", ["get", "class"], classes, true, false],
  ];
  const casing = (classes, color, widths) => ({
    id: `road_${classes.join("_")}_casing`,
    type: "line",
    source: "openmaptiles",
    "source-layer": "transportation",
    filter: ["all", roadFilter(classes), ["!=", ["get", "ramp"], 1]],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": color,
      "line-width": ["interpolate", ["exponential", 1.2], ["zoom"], ...widths],
    },
  });
  const road = (classes, color, widths) => ({
    id: `road_${classes.join("_")}`,
    type: "line",
    source: "openmaptiles",
    "source-layer": "transportation",
    filter: roadFilter(classes),
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": color,
      "line-width": ["interpolate", ["exponential", 1.2], ["zoom"], ...widths],
    },
  });
  return [
    { id: "background", type: "background", paint: { "background-color": colors.background } },
    {
      id: "landuse_residential",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      filter: ["==", ["get", "class"], "residential"],
      paint: { "fill-color": colors.residential },
    },
    {
      id: "landuse_urban",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      filter: [
        "match",
        ["get", "class"],
        ["industrial", "commercial", "retail", "school", "hospital", "cemetery"],
        true,
        false,
      ],
      paint: { "fill-color": colors.urban },
    },
    {
      id: "landcover_wood",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      filter: ["==", ["get", "class"], "wood"],
      paint: { "fill-color": colors.wood, "fill-opacity": 0.8, "fill-antialias": false },
    },
    {
      id: "landcover_grass",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      filter: ["==", ["get", "class"], "grass"],
      paint: { "fill-color": colors.grass, "fill-opacity": 0.65, "fill-antialias": false },
    },
    {
      id: "park",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "park",
      filter: ["match", ["geometry-type"], ["MultiPolygon", "Polygon"], true, false],
      paint: { "fill-color": colors.park, "fill-opacity": 0.9 },
    },
    {
      id: "park_outline",
      type: "line",
      source: "openmaptiles",
      "source-layer": "park",
      filter: ["match", ["geometry-type"], ["MultiPolygon", "Polygon"], true, false],
      paint: { "line-color": colors.parkOutline, "line-dasharray": [1, 1.5], "line-width": 1 },
    },
    {
      id: "water",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "water",
      filter: ["!=", ["get", "brunnel"], "tunnel"],
      paint: { "fill-color": colors.water },
    },
    {
      id: "waterway_river",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      filter: ["all", ["==", ["get", "class"], "river"]],
      layout: { "line-cap": "round" },
      paint: {
        "line-color": colors.waterway,
        "line-width": ["interpolate", ["exponential", 1.2], ["zoom"], 10, 0.5, 20, 5],
      },
    },
    {
      id: "waterway_other",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      filter: ["all", ["!=", ["get", "class"], "river"]],
      layout: { "line-cap": "round" },
      paint: {
        "line-color": colors.waterway,
        "line-width": ["interpolate", ["exponential", 1.3], ["zoom"], 12, 0.5, 20, 4],
      },
    },
    {
      id: "road_path_pedestrian",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 13,
      filter: roadFilter(["path", "pedestrian"]),
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": colors.path,
        "line-dasharray": [1.5, 1.2],
        "line-width": ["interpolate", ["exponential", 1.2], ["zoom"], 13, 0.8, 20, 6],
      },
    },
    casing(["minor"], colors.roadMinorCasing, [12, 0.5, 13, 1, 14, 4, 20, 20]),
    road(["minor"], colors.roadMinor, [13.5, 0, 14, 2.5, 20, 18]),
    casing(["secondary", "tertiary"], colors.roadSecondaryCasing, [8, 1.5, 20, 17]),
    road(["secondary", "tertiary"], colors.roadSecondary, [6.5, 0, 8, 0.5, 20, 13]),
    casing(["primary", "trunk"], colors.roadPrimaryCasing, [5, 0.4, 6, 0.7, 7, 1.75, 20, 22]),
    road(["primary", "trunk"], colors.roadPrimary, [5, 0, 7, 1, 20, 18]),
    {
      ...casing(["motorway"], colors.roadMotorwayCasing, [5, 0.4, 6, 0.7, 7, 1.75, 20, 22]),
      minzoom: 5,
    },
    { ...road(["motorway"], colors.roadMotorway, [5, 0, 7, 1, 20, 18]), minzoom: 5 },
    {
      id: "road_rail",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      filter: roadFilter(["rail"]),
      paint: {
        "line-color": colors.rail,
        "line-dasharray": [3, 2],
        "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 13, 0.6, 20, 2],
      },
    },
    {
      id: "building",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 13,
      paint: {
        "fill-color": colors.building,
        "fill-outline-color": colors.buildingOutline,
      },
    },
    {
      id: "boundary_admin",
      type: "line",
      source: "openmaptiles",
      "source-layer": "boundary",
      minzoom: 5,
      filter: [
        "all",
        ["==", ["typeof", ["get", "admin_level"]], "number"],
        [">=", ["get", "admin_level"], 2],
        ["<=", ["get", "admin_level"], 6],
        ["!=", ["get", "maritime"], 1],
        ["!=", ["get", "disputed"], 1],
        ["!", ["has", "claimed_by"]],
      ],
      paint: {
        "line-color": colors.boundary,
        "line-dasharray": [2, 2],
        "line-opacity": 0.65,
        "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.8, 14, 1.6],
      },
    },
    {
      id: "water_name_point",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "water_name",
      minzoom: 10,
      filter: ["match", ["geometry-type"], ["MultiPoint", "Point"], true, false],
      layout: labelLayout(["interpolate", ["linear"], ["zoom"], 10, 10, 14, 12], undefined, {
        "text-letter-spacing": 0.12,
        "text-max-width": 6,
        "text-anchor": "center",
      }),
      paint: {
        "text-color": colors.waterLabel,
        "text-halo-color": colors.waterHalo,
        "text-halo-width": 1.2,
      },
    },
    {
      id: "water_name_line",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "water_name",
      minzoom: 10,
      filter: ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false],
      layout: labelLayout(12, undefined, {
        "symbol-placement": "line",
        "symbol-spacing": 350,
        "text-letter-spacing": 0.12,
        "text-max-width": 6,
      }),
      paint: {
        "text-color": colors.waterLabel,
        "text-halo-color": colors.waterHalo,
        "text-halo-width": 1.2,
      },
    },
    {
      id: "road_label_major",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "transportation_name",
      minzoom: 12,
      filter: [
        "match",
        ["get", "class"],
        ["primary", "secondary", "tertiary", "trunk"],
        true,
        false,
      ],
      layout: labelLayout(["interpolate", ["linear"], ["zoom"], 12, 11, 15, 13], undefined, {
        "symbol-placement": "line",
        "text-rotation-alignment": "map",
      }),
      paint: {
        "text-color": colors.roadLabel,
        "text-halo-color": colors.roadHalo,
        "text-halo-width": 1.2,
      },
    },
    {
      id: "road_label_minor",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "transportation_name",
      minzoom: 14,
      filter: ["match", ["get", "class"], ["minor", "service", "track"], true, false],
      layout: labelLayout(["interpolate", ["linear"], ["zoom"], 14, 11, 16, 12], undefined, {
        "symbol-placement": "line",
        "text-rotation-alignment": "map",
      }),
      paint: {
        "text-color": colors.roadLabel,
        "text-halo-color": colors.roadHalo,
        "text-halo-width": 1,
      },
    },
    {
      id: "place_city_town",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "place",
      minzoom: 4,
      filter: ["match", ["get", "class"], ["city", "town"], true, false],
      layout: labelLayout(
        ["interpolate", ["exponential", 1.2], ["zoom"], 4, 11, 7, 13, 14, 17],
        ["Noto Sans Bold"],
        { "text-anchor": "bottom", "text-max-width": 8 },
      ),
      paint: {
        "text-color": colors.placeLabel,
        "text-halo-color": colors.placeHalo,
        "text-halo-width": 1.4,
      },
    },
    {
      id: "place_locality",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "place",
      minzoom: 10,
      filter: [
        "match",
        ["get", "class"],
        ["village", "hamlet", "suburb", "quarter", "neighbourhood", "isolated_dwelling"],
        true,
        false,
      ],
      layout: labelLayout(["interpolate", ["linear"], ["zoom"], 10, 11, 15, 13], undefined, {
        "text-anchor": "center",
        "text-letter-spacing": 0.04,
      }),
      paint: {
        "text-color": colors.placeLabel,
        "text-halo-color": colors.placeHalo,
        "text-halo-width": 1.2,
      },
    },
    {
      id: "poi_major",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "poi",
      minzoom: 14,
      filter: [
        "all",
        ["match", ["geometry-type"], ["MultiPoint", "Point"], true, false],
        ["!=", ["get", "class"], "parking"],
        [">=", ["get", "rank"], 1],
        ["<", ["get", "rank"], 7],
      ],
      layout: labelLayout(11, undefined, {
        "text-anchor": "top",
        "text-offset": [0, 0.4],
        "text-max-width": 8,
        "text-padding": 2,
      }),
      paint: {
        "text-color": colors.poiLabel,
        "text-halo-color": colors.poiHalo,
        "text-halo-width": 1,
      },
    },
    {
      id: "poi_minor",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "poi",
      minzoom: 15,
      filter: [
        "all",
        ["match", ["geometry-type"], ["MultiPoint", "Point"], true, false],
        ["!=", ["get", "class"], "parking"],
        [">=", ["get", "rank"], 7],
        ["<", ["get", "rank"], 20],
      ],
      layout: labelLayout(10.5, undefined, {
        "text-anchor": "top",
        "text-offset": [0, 0.4],
        "text-max-width": 8,
        "text-padding": 2,
      }),
      paint: {
        "text-color": colors.poiLabel,
        "text-halo-color": colors.poiHalo,
        "text-halo-width": 1,
      },
    },
  ];
}

export function createMapStyle(theme) {
  const mode = theme === "dark" ? "dark" : "light";
  const colors = MAP_PALETTES[mode];
  return {
    version: 8,
    name: mode === "dark" ? "GoMate Warm Dark" : "GoMate Warm Light",
    glyphs: sameOriginUrl("/map/fonts/{fontstack}/{range}.pbf"),
    sources: {
      openmaptiles: {
        type: "vector",
        tiles: [sameOriginUrl("/map/tiles/{z}/{x}/{y}.pbf")],
        maxzoom: 14,
        attribution: "© OpenFreeMap © OpenStreetMap contributors",
      },
    },
    layers: buildLayers(colors),
  };
}
