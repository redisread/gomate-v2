import { Map, Marker, setWorkerUrl } from "maplibre-gl";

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
  const title = input?.name ?? "地点地图";
  const address = input?.address ?? "地图暂时无法加载";
  mapRoot.innerHTML =
    `<section class="map-fallback" role="status">` +
    `<strong>${escapeHtml(title)}</strong>` +
    `<span>${escapeHtml(address)}</span>` +
    `<small>${escapeHtml(message)}</small>` +
    `</section>`;
}

function start(input) {
  if (mapRoot === null) return;
  const canvas = document.createElement("canvas");
  if (canvas.getContext("webgl2") === null) {
    showFallback(input, "当前设备不支持地图渲染");
    return;
  }

  document.documentElement.dataset.theme = input.theme;
  const style =
    input.theme === "dark"
      ? "https://tiles.openfreemap.org/styles/dark"
      : "https://tiles.openfreemap.org/styles/liberty";
  let loaded = false;
  try {
    setWorkerUrl("/map/map-worker.cjs");
    map = new Map({
      container: mapRoot,
      style,
      center: [input.longitude, input.latitude],
      zoom: 15,
      attributionControl: true,
      cooperativeGestures: true,
    });
    const pin = document.createElement("div");
    pin.className = "gomate-pin";
    pin.setAttribute("aria-label", input.name);
    new Marker({ element: pin, anchor: "bottom" })
      .setLngLat([input.longitude, input.latitude])
      .addTo(map);
    map.on("load", () => {
      loaded = true;
      mapRoot.dataset.loaded = "true";
    });
    map.on("error", () => {
      if (!loaded) showFallback(input, "地图服务暂时不可用");
    });
  } catch {
    showFallback(input, "地图服务暂时不可用");
  }
}

const input = readInput();
if (input === null) {
  showFallback(null, "缺少有效的地点坐标");
} else {
  start(input);
}
