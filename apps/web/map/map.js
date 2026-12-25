import { AttributionControl, Map, Marker, setWorkerCount, setWorkerUrl } from "maplibre-gl";
import { createMapStyle } from "./style.js";

const DEFAULT_ZOOM = 14;
const LOCAL_IDEOGRAPH_FONT_FAMILY =
  "PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC, sans-serif";

const mapRoot = document.getElementById("map");
let map = null;
let failed = false;

function escapeHtml(value) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ??
      character,
  );
}

function readInput() {
  const query = new URLSearchParams(window.location.search);
  const rawLatitude = query.get("lat");
  const rawLongitude = query.get("lng");
  if (rawLatitude === null || rawLatitude.trim() === "") return null;
  if (rawLongitude === null || rawLongitude.trim() === "") return null;
  const latitude = Number(rawLatitude);
  const longitude = Number(rawLongitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return null;
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
  return {
    latitude,
    longitude,
    name: query.get("name")?.trim() || "地点",
    address: query.get("address")?.trim() || null,
    theme: query.get("theme") === "dark" ? "dark" : "light",
  };
}

function showFallback(input, message) {
  if (failed || mapRoot === null) return;
  failed = true;
  map?.remove();
  map = null;
  document.documentElement.dataset.mapReady = "true";
  const title = input?.name ?? "地点地图";
  const address = input?.address ?? "地图暂时无法加载";
  mapRoot.innerHTML =
    `<section class="map-fallback" role="status">` +
    `<strong>${escapeHtml(title)}</strong>` +
    `<span>${escapeHtml(address)}</span>` +
    `<small>${escapeHtml(message)}</small>` +
    `</section>`;
}

function createPin(input) {
  const wrapper = document.createElement("div");
  wrapper.className = "gomate-pin-wrap";
  const pin = document.createElement("div");
  pin.className = "gomate-pin";
  pin.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = "gomate-pin-label";
  label.textContent = input.name;
  label.title = input.name;
  wrapper.append(label, pin);
  return wrapper;
}

function createControls(input) {
  const controls = document.createElement("div");
  controls.className = "gomate-map-controls";
  const button = (action, className, label, text) => {
    const element = document.createElement("button");
    element.type = "button";
    element.className = `gomate-map-control ${className}`;
    element.dataset.action = action;
    element.setAttribute("aria-label", label);
    element.title = label;
    element.textContent = text;
    controls.append(element);
    return element;
  };
  const zoomIn = button("zoom-in", "gomate-map-zoom-in", "放大地图", "+");
  const zoomOut = button("zoom-out", "gomate-map-zoom-out", "缩小地图", "−");
  const recenter = button("recenter", "gomate-map-recenter", "回到地点位置", "◎");
  const stop = (event) => event.stopPropagation();
  for (const element of [zoomIn, zoomOut, recenter]) {
    element.addEventListener("pointerdown", stop);
    element.addEventListener("dblclick", stop);
    element.addEventListener("wheel", stop, { passive: true });
  }
  zoomIn.addEventListener("click", () => map?.zoomIn({ duration: 180 }));
  zoomOut.addEventListener("click", () => map?.zoomOut({ duration: 180 }));
  recenter.addEventListener("click", () =>
    map?.easeTo({
      center: [input.longitude, input.latitude],
      zoom: DEFAULT_ZOOM,
      duration: 300,
    }),
  );
  return controls;
}

function start(input) {
  if (mapRoot === null) return;
  const canvas = document.createElement("canvas");
  if (canvas.getContext("webgl2") === null) {
    showFallback(input, "当前设备不支持地图渲染");
    return;
  }

  let loaded = false;
  let attributionCollapsed = false;
  try {
    setWorkerUrl(__MAP_WORKER_URL__);
    if (typeof setWorkerCount === "function") setWorkerCount(1);
    map = new Map({
      container: mapRoot,
      style: createMapStyle(input.theme),
      center: [input.longitude, input.latitude],
      zoom: DEFAULT_ZOOM,
      fadeDuration: 0,
      localIdeographFontFamily: LOCAL_IDEOGRAPH_FONT_FAMILY,
      attributionControl: false,
      cooperativeGestures: true,
    });
    map.addControl(new AttributionControl({ compact: true }), "bottom-right");
    // MapLibre renders compact attribution expanded once the style source
    // arrives; start it collapsed as the compact ⓘ button while keeping its
    // toggle state (open attribute) in sync. Collapse once so later clicks work.
    const collapseAttribution = () => {
      if (attributionCollapsed) return;
      const attribution = map
        .getContainer()
        .querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
      if (attribution === null) return;
      attribution.classList.remove("maplibregl-compact-show");
      attribution.setAttribute("open", "");
      attributionCollapsed = true;
    };
    map.on("styledata", collapseAttribution);
    collapseAttribution();
    new Marker({ element: createPin(input), anchor: "bottom" })
      .setLngLat([input.longitude, input.latitude])
      .addTo(map);
    mapRoot.append(createControls(input));
    map.on("load", () => {
      collapseAttribution();
      loaded = true;
      mapRoot.dataset.loaded = "true";
      document.documentElement.dataset.mapReady = "true";
    });
    map.on("error", () => {
      if (!loaded) showFallback(input, "地图服务暂时不可用");
    });
  } catch {
    showFallback(input, "地图服务暂时不可用");
  }
}

const query = new URLSearchParams(window.location.search);
document.documentElement.dataset.theme = query.get("theme") === "dark" ? "dark" : "light";
const input = readInput();
if (input === null) {
  showFallback(null, "缺少有效的地点坐标");
} else {
  start(input);
}
