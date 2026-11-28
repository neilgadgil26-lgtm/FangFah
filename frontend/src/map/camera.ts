import { bbox } from "@turf/turf";
import type { Map, PaddingOptions } from "maplibre-gl";
import type { NationalResponse, ProvinceProps, Tile } from "../api/types";

export type CameraBounds = [[number, number], [number, number]];
export interface CameraPresets {
  thailand: CameraBounds;
  province: CameraBounds;
  tile: CameraBounds;
}

export function cameraPadding(leftCollapsed: boolean, rightCollapsed: boolean): PaddingOptions {
  const tokens = getComputedStyle(document.documentElement);
  const pixels = (name: string) => Number.parseFloat(tokens.getPropertyValue(name)) || 0;
  const inset = pixels("--map-inset");
  const leftWidth = leftCollapsed ? 0 : pixels("--left-panel-width");
  const rightWidth = rightCollapsed ? 0 : pixels("--right-panel-width");
  return {
    top: pixels("--header-height") + inset,
    bottom: inset,
    left: leftWidth + inset,
    right: rightWidth + inset,
  };
}

/** The pilot province: flagged `detailed` by the API; name match tolerates a " Province" suffix. */
export function isPilotProvince(province: Pick<ProvinceProps, "detailed" | "name_en">): boolean {
  return province.detailed || province.name_en.replace(/\s+province$/i, "").trim().toLowerCase() === "nakhon sawan";
}

export function cameraPresets(national: NationalResponse, tile: Tile): CameraPresets {
  const province = national.features.find(({ properties }) => properties.detailed)
    ?? national.features.find(({ properties }) => isPilotProvince(properties));
  const [tileWest, tileSouth, tileEast, tileNorth] = tile.bounds;
  // Without the province polygon, fall back to a frame around the tile rather than failing the map.
  const [west, south, east, north] = province
    ? bbox(province)
    : [tileWest - 0.6, tileSouth - 0.5, tileEast + 0.6, tileNorth + 0.5];
  return {
    thailand: [[97.3, 5.6], [105.7, 20.5]],
    province: [[west, south], [east, north]],
    tile: [[tile.bounds[0], tile.bounds[1]], [tile.bounds[2], tile.bounds[3]]],
  };
}

export function flyToPreset(
  map: Map,
  preset: keyof CameraPresets,
  presets: CameraPresets,
  padding: PaddingOptions,
) {
  if (preset === "thailand") {
    map.fitBounds(presets.thailand, { duration: 1500, padding, maxZoom: 7.4, pitch: 0, bearing: 0 });
  } else if (preset === "province") {
    map.fitBounds(presets.province, { duration: 1500, padding, maxZoom: 10.5, pitch: 0, bearing: 0 });
  } else {
    map.fitBounds(presets.tile, {
      duration: 2000,
      padding,
      maxZoom: 12,
      pitch: 55,
      bearing: -15,
    });
  }
}

export function playIntro(map: Map, presets: CameraPresets, padding: PaddingOptions): () => void {
  map.fitBounds(presets.thailand, { duration: 0, padding, maxZoom: 7.4, pitch: 0, bearing: 0 });
  const timeout = window.setTimeout(() => {
    map.fitBounds(presets.tile, {
      duration: 3000,
      padding,
      maxZoom: 12,
      pitch: 55,
      bearing: -15,
    });
  }, 1500);
  return () => window.clearTimeout(timeout);
}
