import { useEffect, useMemo, useRef, useState } from "react";
import { Map, NavigationControl } from "maplibre-gl";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { GeoJsonLayer } from "@deck.gl/layers";
import { circle } from "@turf/turf";
import type { ProvinceProps, Tile } from "../api/types";
import { apiAsset } from "../api/client";
import { DEMO_BUYER_ID, useAppStore } from "../state/store";
import { getThemeColors } from "../theme/theme";
import { addTerrain, styleForBasemap } from "./basemaps";
import { cameraPadding, cameraPresets, flyToPreset, isPilotProvince, playIntro } from "./camera";
import type { CameraPresets } from "./camera";
import { FarmView } from "../farm3d/FarmView";
import { openClicky } from "../assistant/clickyEvents";
import { Legend } from "./Legend";
import { createBuyerLayer } from "./layers/buyers";
import { createGroupLayers } from "./layers/groups";
import { createProvinceLayer } from "./layers/provinces";
import { FLAT_LAYER_PARAMETERS } from "./layers/types";
import type { MapHit } from "./layers/types";
import { createPlotLayers } from "./layers/plots";
import { basemapForView, usesTerrain } from "./views";

function updateSentinelLayer(map: Map, tile: Tile, enabled: boolean) {
  const layerId = "fangfah-sentinel-layer";
  const sourceId = "fangfah-sentinel-source";
  if (!enabled) {
    if (map.getLayer(layerId)) map.removeLayer(layerId);
    if (map.getSource(sourceId)) map.removeSource(sourceId);
    return;
  }
  if (map.getSource(sourceId)) return;

  const [west, south, east, north] = tile.bounds;
  map.addSource(sourceId, {
    type: "image",
    url: apiAsset("/seed/tile_s2.png"),
    coordinates: [[west, north], [east, north], [east, south], [west, south]],
  });
  map.addLayer({
    id: layerId,
    type: "raster",
    source: sourceId,
    minzoom: 10,
    paint: { "raster-opacity": 0.78 },
  });
}

export function MapView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const cancelIntroRef = useRef<(() => void) | null>(null);
  const paddingRef = useRef(cameraPadding(false, false));
  const hoveredRef = useRef<MapHit | null>(null);
  const currentBasemapRef = useRef(basemapForView(useAppStore.getState().view));
  const [isLoaded, setIsLoaded] = useState(false);
  const [isTileZoom, setIsTileZoom] = useState(false);
  const [isNationalView, setIsNationalView] = useState(true);
  const [hovered, setHovered] = useState<MapHit | null>(null);
  const view = useAppStore((state) => state.view);
  const leftCollapsed = useAppStore((state) => state.leftCollapsed);
  const rightCollapsed = useAppStore((state) => state.rightCollapsed);
  const select = useAppStore((state) => state.select);
  const setSelectedProvince = useAppStore((state) => state.setSelectedProvince);
  const farmPlotId = useAppStore((state) => state.farmPlotId);
  const openFarmView = useAppStore((state) => state.openFarmView);
  const closeFarmView = useAppStore((state) => state.closeFarmView);
  const national = useAppStore((state) => state.national);
  const tile = useAppStore((state) => state.tile);
  const plots = useAppStore((state) => state.plots);
  const groups = useAppStore((state) => state.groups);
  const buyers = useAppStore((state) => state.buyers);
  const pulsePlotId = useAppStore((state) => state.pulsePlotId);
  const search = useAppStore((state) => state.search);
  const loadError = useAppStore((state) => state.loadError);
  const basemap = basemapForView(view);
  const padding = useMemo(
    () => cameraPadding(leftCollapsed, rightCollapsed),
    [leftCollapsed, rightCollapsed],
  );
  const presets = useMemo<CameraPresets | null>(
    () => (national && tile ? cameraPresets(national, tile) : null),
    [national, tile],
  );
  const searchBuyer = buyers.find(({ id }) => id === DEMO_BUYER_ID) ?? null;
  // All mapped plots sit in the Nakhon Sawan pilot tile; any live listing lights the province.
  const pilotListings = plots.filter(({ properties }) => properties.status !== "estimated").length;

  useEffect(() => {
    paddingRef.current = padding;
  }, [padding]);

  useEffect(() => {
    hoveredRef.current = hovered;
  }, [hovered]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initialView = useAppStore.getState().view;
    const initialBasemap = basemapForView(initialView);
    const map = new Map({
      container,
      style: styleForBasemap(initialBasemap),
      center: [101.5, 13.5],
      zoom: 4.5,
      maxPitch: 60,
      cooperativeGestures: true,
      preserveDrawingBuffer: false,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    const deckOverlay = new MapboxOverlay({ interleaved: true, layers: [] });
    overlayRef.current = deckOverlay;
    map.addControl(deckOverlay);
    map.addControl(new NavigationControl({ visualizePitch: true }), "bottom-right");

    const handleLoad = () => {
      addTerrain(map, usesTerrain(initialView));
      setIsNationalView(map.getZoom() < 7.5);
      setIsLoaded(true);
    };
    map.once("load", handleLoad);

    return () => {
      cancelIntroRef.current?.();
      map.off("load", handleLoad);
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
  }, []);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay || !isLoaded) return;
    const colors = getThemeColors();
    const onSelect = (id: string) => {
      select(id);
      setSelectedProvince(null);
    };
    const onSelectProvince = (province: ProvinceProps) => {
      select(province.code);
      setSelectedProvince(province);
      if (isPilotProvince(province) && presets && mapRef.current) {
        cancelIntroRef.current?.();
        flyToPreset(mapRef.current, "tile", presets, paddingRef.current);
      }
    };
    const ring = search.open && searchBuyer
      ? [new GeoJsonLayer({
        id: "buyer-ring",
        data: circle(searchBuyer.lnglat, search.radiusKm, { units: "kilometers", steps: 96 }),
        stroked: true,
        filled: true,
        getFillColor: [colors.gold[0], colors.gold[1], colors.gold[2], 14],
        getLineColor: colors.gold,
        getLineWidth: 2,
        lineWidthUnits: "pixels",
        pickable: false,
        parameters: FLAT_LAYER_PARAMETERS,
      })]
      : [];
    const mode = view === "3d_energy" ? "3d_energy" : view === "map" ? "map" : "satellite";
    overlay.setProps({
      layers: [
        ...(national ? createProvinceLayer(national, mode, isNationalView, colors, setHovered, onSelectProvince, pilotListings) : []),
        ...ring,
        ...createPlotLayers(plots, mode, colors, pulsePlotId, setHovered, onSelect, openFarmView),
        ...createGroupLayers(groups, colors, setHovered, onSelect),
        createBuyerLayer(buyers, colors, setHovered, onSelect),
      ],
    });
  }, [buyers, groups, isLoaded, isNationalView, national, openFarmView, pilotListings, plots, presets, pulsePlotId, search.open, search.radiusKm, searchBuyer, select, setSelectedProvince, view]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !presets || !isLoaded) return;
    cancelIntroRef.current?.();
    cancelIntroRef.current = playIntro(map, presets, paddingRef.current);
    return () => cancelIntroRef.current?.();
  }, [isLoaded, presets]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isLoaded) return;
    const updateTileZoom = () => {
      setIsNationalView(map.getZoom() < 7.5);
      setIsTileZoom(map.getZoom() >= 10 && view !== "map");
    };
    map.on("zoom", updateTileZoom);
    updateTileZoom();
    return () => {
      map.off("zoom", updateTileZoom);
    };
  }, [isLoaded, view]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (currentBasemapRef.current === basemap) {
      if (isLoaded) {
        addTerrain(map, usesTerrain(view));
        if (tile) updateSentinelLayer(map, tile, view !== "map");
      }
      return;
    }

    currentBasemapRef.current = basemap;
    const handleStyleLoad = () => {
      addTerrain(map, usesTerrain(view));
      if (tile) updateSentinelLayer(map, tile, view !== "map");
    };
    map.once("style.load", handleStyleLoad);
    map.setStyle(styleForBasemap(basemap));
    return () => {
      map.off("style.load", handleStyleLoad);
    };
  }, [basemap, isLoaded, tile, view]);

  // A new listing (e.g. Ake tapping "List it" in LINE) flies the camera to that plot.
  useEffect(() => {
    if (pulsePlotId) window.dispatchEvent(new CustomEvent("fangfah:fly-to", { detail: pulsePlotId }));
  }, [pulsePlotId]);

  // Fly to a group/plot when another panel asks (e.g. clicking an activity line).
  useEffect(() => {
    const handleFlyTo = (event: Event) => {
      const map = mapRef.current;
      const id = (event as CustomEvent<string>).detail;
      if (!map || !id) return;
      const state = useAppStore.getState();
      const group = state.groups.find((item) => item.id === id);
      const plot = state.plots.find(({ properties }) => properties.id === id);
      const coordinates = group?.hull.coordinates[0] ?? plot?.geometry.coordinates[0];
      if (!coordinates?.length) return;
      const lngs = coordinates.map(([lng]) => lng);
      const lats = coordinates.map(([, lat]) => lat);
      cancelIntroRef.current?.();
      map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], {
        padding: paddingRef.current, maxZoom: 14.5, duration: 1500, pitch: 45,
      });
    };
    window.addEventListener("fangfah:fly-to", handleFlyTo);
    return () => window.removeEventListener("fangfah:fly-to", handleFlyTo);
  }, []);

  useEffect(() => {
    if (!isLoaded || !presets) return;
    const handleCamera = (event: Event) => {
      const preset = (event as CustomEvent<keyof CameraPresets>).detail;
      if (!mapRef.current || !(preset in presets)) return;
      cancelIntroRef.current?.();
      flyToPreset(mapRef.current, preset, presets, paddingRef.current);
    };
    window.addEventListener("fangfah:camera", handleCamera);
    return () => window.removeEventListener("fangfah:camera", handleCamera);
  }, [isLoaded, presets]);

  useEffect(() => {
    if (!isLoaded || !presets) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditing =
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if (isEditing || event.altKey || event.ctrlKey || event.metaKey) return;
      const map = mapRef.current;
      if (!map) return;

      if (["1", "2", "3"].includes(event.key)) {
        const preset = event.key === "1" ? "thailand" : event.key === "2" ? "province" : "tile";
        cancelIntroRef.current?.();
        flyToPreset(map, preset, presets, paddingRef.current);
      } else if (event.key.toLowerCase() === "i") {
        cancelIntroRef.current?.();
        cancelIntroRef.current = playIntro(map, presets, paddingRef.current);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isLoaded, presets]);

  const handleContextMenu = (event: React.MouseEvent) => {
    const hit = hoveredRef.current;
    if (!hit) return;
    event.preventDefault();
    const kindLabel = hit.kind === "plot" ? "Plot" : hit.kind === "group" ? "Pickup group" : hit.kind === "buyer" ? "Buyer" : "Province";
    openClicky({ kind: hit.kind, id: hit.id, label: `${kindLabel} · ${hit.label}` }, { x: event.clientX, y: event.clientY });
  };

  return (
    <section className="map-view" aria-label="Map workspace" onContextMenu={handleContextMenu}>
      <div className="map-label">
        Thailand <span>›</span> Nakhon Sawan <span>›</span> Takhli tile
      </div>
      <Legend view={view} national={isNationalView} />
      <div className="map-canvas" ref={containerRef} aria-label="Interactive FangFah map" />
      {tile && isTileZoom && (
        <div className="imagery-badge">Sentinel-2 · {tile.imagery_date ?? "SAMPLE"}</div>
      )}
      {hovered && (
        <div className="map-tooltip" style={{ left: hovered.x + 12, top: hovered.y + 12 }} role="status">
          {hovered.label}
        </div>
      )}
      {loadError && <div className="map-error card" role="status">Map data unavailable: {loadError}</div>}
      {farmPlotId && <FarmView plotId={farmPlotId} onClose={closeFarmView} />}
    </section>
  );
}
