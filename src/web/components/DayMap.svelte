<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import L from "leaflet";
  import "leaflet/dist/leaflet.css";
  import type { Day, TripDoc } from "../../shared/trip.js";
  import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from "../lib/map-tiles.js";
  import { markerState, routeLatLngs, stopMarkers } from "../lib/format.js";
  import { calmPans, reducedMotion } from "../lib/motion.js";
  import type { MapMode as Mode } from "../lib/day-map.js";
  import MapTools from "./MapTools.svelte";

  // panel:   desktop aside / tablet landscape column; pans and zooms.
  // compact: phone strip above the stops; static so it never captures the page scroll.
  // full:    phone full screen over the top bar and tab bar; pans and zooms.

  let {
    day,
    homeBase,
    checks,
    mode,
    highlight,
    onmarker,
    onexpand,
    oncollapse,
  }: {
    day: Day;
    homeBase: TripDoc["homeBase"];
    checks: { stopId: string }[];
    mode: Mode;
    highlight: string | null;
    onmarker: (stopId: string) => void;
    onexpand?: () => void;
    oncollapse?: () => void;
  } = $props();

  let el: HTMLDivElement | undefined = $state();
  let tileNotice = $state(""); // tiles / map creation problems
  let geoNotice = $state(""); // geolocation problems
  let tileOk = false;
  let map: L.Map | null = null;
  let layer: L.LayerGroup | null = null;
  let zoom: L.Control.Zoom | null = null;
  let here: L.CircleMarker | null = null;
  const markers = new Map<string, L.Marker>();

  const hasPoints = $derived(routeLatLngs(day, homeBase).length > 0);

  function pin(label: string, cls: string): L.DivIcon {
    return L.divIcon({ className: "", html: `<div class="map-pin ${cls}">${label}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] });
  }

  // Room for the overlays of each mode, [x, y] in px, so no pin sits under a button; elsewhere just
  // a small margin, so the route fills narrow maps. Compact: tools row bottom right. Panel: zoom
  // buttons top left, tools top right. Full: close button top left, tools top right.
  const FIT_PADDING: Record<Mode, { paddingTopLeft: L.PointExpression; paddingBottomRight: L.PointExpression }> = {
    compact: { paddingTopLeft: [20, 20], paddingBottomRight: [20, 72] },
    panel: { paddingTopLeft: [24, 64], paddingBottomRight: [24, 32] },
    full: { paddingTopLeft: [24, 72], paddingBottomRight: [24, 40] },
  };

  function fit() {
    if (!map) return;
    const pts = routeLatLngs(day, homeBase);
    if (pts.length === 0) return;
    const animate = reducedMotion() ? false : undefined; // undefined: Leaflet decides by distance
    if (pts.length === 1) map.setView(pts[0]!, 15, { animate });
    else map.fitBounds(L.latLngBounds(pts), { ...FIT_PADDING[mode], maxZoom: 16, animate });
  }

  function draw() {
    if (!map || !layer) return;
    layer.clearLayers();
    markers.clear();
    // Route colour comes from the trip theme; "currentColor" only if the variable is somehow missing.
    const route = getComputedStyle(el!).getPropertyValue("--c-primary").trim() || "currentColor";
    L.polyline(routeLatLngs(day, homeBase), { color: route, weight: 3, opacity: 0.85, dashArray: "6, 6" }).addTo(layer);
    stopMarkers(day, homeBase).forEach((m, i) => {
      if (m.kind === "home") {
        const mk = L.marker([m.lat, m.lng], { icon: pin("H", "hotel"), title: homeBase?.name ?? "Base" }).addTo(layer!);
        const box = document.createElement("div");
        box.textContent = homeBase?.name ?? "Base del viaggio";
        mk.bindPopup(box);
        return;
      }
      const stop = day.stops[i - (homeBase ? 1 : 0)]!;
      const done = markerState(stop, checks) === "done";
      const mk = L.marker([m.lat, m.lng], { icon: pin(done ? "✓" : m.label, done ? "done" : ""), title: `${m.label}. ${stop.title}` })
        .on("click", () => onmarker(stop.id))
        .addTo(layer!);
      markers.set(stop.id, mk);
    });
    // Keep the current highlight without making hover a reason to redraw every marker.
    untrack(() => mark(highlight));
  }

  /** Highlights the marker of one stop (hover or focus on its card). */
  function mark(id: string | null) {
    for (const [stopId, mk] of markers) {
      const on = stopId === id;
      mk.getElement()?.querySelector(".map-pin")?.classList.toggle("hl", on);
      mk.setZIndexOffset(on ? 1000 : 0);
    }
  }

  const HANDLERS = ["dragging", "touchZoom", "doubleClickZoom", "boxZoom", "keyboard", "scrollWheelZoom"] as const;

  /** Turns interactions on or off for a mode; the zoom buttons only on the panel map (mouse users). */
  function applyMode(m: Mode) {
    if (!map || !el) return;
    const interactive = m !== "compact";
    for (const h of HANDLERS) {
      if (interactive) map[h].enable();
      else map[h].disable();
    }
    // Leaflet's keyboard handler makes the container focusable; the static map is not a stop for Tab.
    el.tabIndex = interactive ? 0 : -1;
    if (m === "panel" && !zoom) zoom = L.control.zoom({ position: "topleft", zoomInTitle: "Ingrandisci", zoomOutTitle: "Riduci" }).addTo(map);
    if (m !== "panel" && zoom) {
      zoom.remove();
      zoom = null;
    }
  }

  /** After a size change: let Leaflet re-measure, then fit the day again. */
  function refit() {
    if (!map) return;
    map.invalidateSize();
    fit();
  }

  function create() {
    if (map || !el) return;
    try {
      // Quarter-level zoom steps: whole levels would halve the route on narrow maps.
      map = calmPans(L.map(el, { zoomControl: false, zoomSnap: 0.25, inertia: !reducedMotion() }));
      const tiles = L.tileLayer(TILE_URL, {
        attribution: TILE_ATTRIBUTION,
        maxZoom: TILE_MAX_ZOOM,
      }).addTo(map);
      tiles.on("tileload", () => {
        tileOk = true;
        if (tileNotice === TILES_MSG) tileNotice = "";
      });
      tiles.on("tileerror", () => {
        if (!tileOk) console.error("DayMap: tile load failed");
        if (!tileOk) tileNotice = TILES_MSG;
      });
      layer = L.layerGroup().addTo(map);
      applyMode(mode);
      draw();
      fit();
    } catch (e) {
      console.error("DayMap: map creation failed", e);
      map?.remove();
      map = null;
      layer = null;
      zoom = null;
      tileNotice = "Mappa non disponibile";
    }
  }

  const TILES_MSG = "Mappa non disponibile offline";

  // "You are here" dot: the trip accent from the theme variable (currentColor if it is somehow missing).
  function hereColor(): string {
    return (el && getComputedStyle(el).getPropertyValue("--c-accent").trim()) || "currentColor";
  }

  function locate() {
    if (!navigator.geolocation) {
      geoNotice = "Posizione non disponibile su questo dispositivo";
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!map) return;
        const ll: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        here?.remove();
        here = L.circleMarker(ll, { radius: 8, color: "#fff", weight: 3, fillColor: hereColor(), fillOpacity: 1 }).addTo(map);
        // A day with nothing on the map has no view yet: give it one.
        const z = map.getZoom();
        map.setView(ll, Number.isFinite(z) ? z : 15, { animate: reducedMotion() ? false : undefined });
        geoNotice = "";
      },
      (err) => {
        console.error("DayMap: geolocation failed", err);
        geoNotice = "Posizione non disponibile: controlla i permessi di Safari";
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  onMount(() => {
    const ro = new ResizeObserver(() => {
      if (!el || el.clientWidth === 0 || el.clientHeight === 0) return; // hidden: wait for real size
      if (!map) create();
      else refit();
    });
    ro.observe(el!);
    if (!navigator.onLine) tileNotice = TILES_MSG;
    // Back online: drop the offline notice; a tile error will bring a notice back if tiles still fail.
    const online = () => {
      if (tileNotice === TILES_MSG) tileNotice = "";
      map?.eachLayer((l) => (l instanceof L.TileLayer ? l.redraw() : undefined));
    };
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      ro.disconnect();
      map?.remove();
      map = null;
      layer = null;
      zoom = null;
      markers.clear();
    };
  });

  // Redraw markers when checks or the day change; the view is only re-fitted on size or mode change, or "Centra".
  $effect(() => {
    day;
    homeBase;
    checks;
    draw();
  });

  $effect(() => {
    mark(highlight);
  });

  // Every mode change: switch interactions, then re-measure and refit once the new size is laid out.
  let lastMode: Mode | null = null;
  $effect(() => {
    const m = mode;
    if (lastMode === m) return;
    lastMode = m;
    applyMode(m);
    tick().then(() => requestAnimationFrame(refit));
  });

  // Escape leaves the full-screen map, unless a sheet, the lightbox or a confirmation is on top.
  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || mode !== "full" || !oncollapse) return;
    if (document.body.classList.contains("no-scroll") || document.querySelector(".lightbox, .confirm-backdrop")) return;
    oncollapse();
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="day-map-wrap {mode}" role={mode === "full" ? "dialog" : undefined} aria-modal={mode === "full" ? "true" : undefined} aria-label={mode === "full" ? "Mappa del giorno" : undefined}>
  <div class="day-map" bind:this={el} aria-label="Mappa del giorno"></div>
  <MapTools {mode} canCenter={hasPoints} oncenter={fit} onlocate={locate} {onexpand} {oncollapse} />
  {#if day.stops.length === 0}
    <div class="map-empty" role="status">Nessuna tappa sulla mappa per questo giorno</div>
  {/if}
  {#if tileNotice || geoNotice}
    <div class="map-notices">
      {#if tileNotice}<div class="map-notice" role="status">{tileNotice}</div>{/if}
      {#if geoNotice}
        <div class="map-notice map-notice-geo" role="status">
          <span>{geoNotice}</span>
          <button type="button" class="map-notice-close" aria-label="Chiudi l'avviso" onclick={() => (geoNotice = "")}>×</button>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .day-map-wrap {
    position: relative;
    isolation: isolate;
    background: var(--c-primary-soft);
  }
  .day-map {
    position: absolute;
    inset: 0;
    z-index: var(--z-map);
    background: var(--c-primary-soft);
  }

  /* Phone strip: static, rounded like the cards below it. */
  .day-map-wrap.compact {
    height: 200px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
    margin-bottom: 16px;
  }
  /* Static map: the page keeps scrolling when a finger lands on it. */
  .day-map-wrap.compact .day-map { touch-action: pan-x pan-y; }
  @media (min-width: 768px) {
    .day-map-wrap.compact { height: 280px; }
  }

  /* Full screen above the top bar and tab bar; tools clear the notch. */
  .day-map-wrap.full {
    position: fixed;
    inset: 0;
    z-index: var(--z-mapfull);
    --tools-top: var(--safe-top);
    --tools-left: var(--safe-left);
    --tools-right: var(--safe-right);
  }

  /* Desktop aside / tablet landscape column: fills its container. */
  .day-map-wrap.panel { height: 100%; min-height: 320px; }

  /* Top centre, between the zoom buttons and the tools, so the trip base pin stays visible. */
  .map-empty {
    position: absolute;
    left: 50%;
    top: 12px;
    transform: translateX(-50%);
    width: min(320px, calc(100% - 140px));
    z-index: 4;
    padding: 16px 18px;
    text-align: center;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: var(--shadow-md);
    color: var(--muted);
    font-size: var(--fs-md);
  }

  .map-notices {
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: 28px; /* clear of the tile attribution */
    z-index: 6;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  /* The phone strip has its tools bottom right: notices go on top there. */
  .compact .map-notices { bottom: auto; top: 10px; }
  .full .map-notices { bottom: calc(28px + var(--safe-bottom)); left: max(10px, var(--safe-left)); right: max(10px, var(--safe-right)); }
  .map-notice {
    padding: 8px 12px;
    border-radius: var(--r-sm);
    background: var(--card);
    border: 1px solid var(--border);
    color: var(--muted);
    font-size: 0.82rem;
    text-align: center;
  }
  .map-notice-geo { display: flex; align-items: center; justify-content: center; gap: 8px; }
  .map-notice-close {
    flex: none;
    width: 44px;
    height: 44px;
    margin: -10px -12px -10px 0;
    border: 0;
    background: none;
    color: inherit;
    font-size: 1.4rem;
    line-height: 1;
    cursor: pointer;
  }

  .day-map :global(.leaflet-tile-pane) {
    filter: saturate(0.75) contrast(0.95);
  }
  /* 44 px targets for the zoom buttons. */
  .day-map :global(.leaflet-bar a) {
    width: 44px;
    height: 44px;
    line-height: 44px;
    font-size: 20px;
  }

  /* Pins are Leaflet divIcons (HTML outside this component's markup). */
  .day-map :global(.map-pin) {
    position: relative;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--c-primary);
    color: var(--c-on-primary);
    border: 2px solid #fff;
    font-family: var(--font-mono);
    font-size: 0.74rem;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3);
    transition: transform 0.15s ease, background 0.15s ease;
  }
  /* Larger hit area than the visible pin. */
  .day-map :global(.map-pin::before) { content: ""; position: absolute; inset: -9px; }
  .day-map :global(.map-pin.hotel) { background: var(--c-accent); color: var(--c-on-accent); font-size: 0.78rem; }
  .day-map :global(.map-pin.done) { opacity: 0.55; }
  .day-map :global(.map-pin.hl) {
    opacity: 1;
    background: var(--c-accent);
    color: var(--c-on-accent);
    transform: scale(1.4);
    box-shadow: 0 0 0 5px color-mix(in srgb, var(--c-accent) 30%, transparent), 0 4px 10px rgba(0, 0, 0, 0.35);
  }
</style>
