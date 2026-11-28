import { GeoJsonLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { PickingInfo } from "@deck.gl/core";
import type { PlotFeature, PlotProps } from "../../api/types";
import type { ThemeColors } from "../../theme/theme";
import { fmtRange } from "../../lib/format";
import { FLAT_LAYER_PARAMETERS } from "./types";
import type { HoverHandler, SelectHandler } from "./types";

function fillColor(feature: PlotFeature, view: "satellite" | "map" | "3d_energy", colors: ThemeColors) {
  if (view === "map") {
    if (feature.properties.crop === "unknown") return colors["plot-estimated-fill"];
    return colors[`crop-${feature.properties.crop}`];
  }
  switch (feature.properties.status) {
    case "listed":
    case "grouped":
    case "requested": return colors["plot-listed-fill"];
    case "accepted":
    case "collected": return colors["plot-accepted-fill"];
    default: return colors["plot-estimated-fill"];
  }
}

function lineColor(feature: PlotFeature, view: "satellite" | "map" | "3d_energy", colors: ThemeColors) {
  if (view === "map") {
    if (feature.properties.status === "accepted" || feature.properties.status === "collected") {
      return colors["plot-accepted-fill"];
    }
    if (feature.properties.status === "listed" || feature.properties.status === "grouped" || feature.properties.status === "requested") {
      return colors["plot-listed-outline"];
    }
    return colors["plot-estimated-outline"];
  }
  switch (feature.properties.status) {
    case "listed":
    case "grouped":
    case "requested": return colors["plot-listed-outline"];
    case "accepted":
    case "collected": return colors["plot-accepted-fill"];
    default: return colors["plot-estimated-outline"];
  }
}

function onFeatureHover(info: PickingInfo<PlotFeature>, onHover: HoverHandler) {
  const feature = info.object;
  if (!feature) {
    onHover(null);
    return;
  }
  const properties = feature.properties as PlotProps;
  onHover({
    kind: "plot",
    id: properties.id,
    x: info.x,
    y: info.y,
    label: properties.est
      ? `Plot ${properties.id} · ${properties.crop} · ${properties.status} · ${fmtRange(properties.est.tonnes.low, properties.est.tonnes.high, "t")}`
      : `Plot ${properties.id} · ${properties.crop} · ${properties.status} · no estimate available`,
  });
}

export function createPlotLayers(
  data: PlotFeature[],
  view: "satellite" | "map" | "3d_energy",
  colors: ThemeColors,
  pulsePlotId: string | null,
  onHover: HoverHandler,
  onSelect: SelectHandler,
  onOpenFarm: SelectHandler,
) {
  const maxEnergy = Math.max(
    0,
    ...data.map(({ properties }) => properties.est?.mwh_electric ?? 0),
  );
  let lastClick: { id: string; at: number } | null = null;
  const plots = new GeoJsonLayer<PlotFeature>({
    id: "plots",
    data,
    pickable: true,
    autoHighlight: true,
    highlightColor: colors.gold,
    filled: true,
    stroked: true,
    extruded: view === "3d_energy",
    ...(view === "3d_energy" ? {} : { parameters: FLAT_LAYER_PARAMETERS }),
    wireframe: false,
    getFillColor: (feature) => fillColor(feature as unknown as PlotFeature, view, colors),
    getLineColor: (feature) => lineColor(feature as unknown as PlotFeature, view, colors),
    getLineWidth: 1.5,
    lineWidthUnits: "pixels",
    lineWidthMinPixels: 1,
    getElevation: (feature) => {
      if (maxEnergy <= 0) return 0;
      const energy = (feature as unknown as PlotFeature).properties.est?.mwh_electric ?? 0;
      return (energy / maxEnergy) * 600;
    },
    elevationScale: 1,
    updateTriggers: {
      getFillColor: [view, colors, pulsePlotId],
      getLineColor: [view, colors, pulsePlotId],
      getElevation: [maxEnergy],
    },
    onHover: (info) => onFeatureHover(info as PickingInfo<PlotFeature>, onHover),
    onClick: (info) => {
      const feature = info.object as PlotFeature | undefined;
      if (!feature) return;
      const id = feature.properties.id;
      const now = performance.now();
      if (lastClick?.id === id && now - lastClick.at < 400) {
        onOpenFarm(id);
        lastClick = null;
        return;
      }
      lastClick = { id, at: now };
      onSelect(id);
    },
  });

  const pulsingFeature = data.find(({ properties }) => properties.id === pulsePlotId);
  const pulse = pulsingFeature
    ? new ScatterplotLayer<PlotFeature>({
        id: "plot-listing-pulse",
        data: [pulsingFeature],
        pickable: false,
        stroked: true,
        filled: false,
        radiusUnits: "meters",
        getPosition: (feature) => {
          const ring = feature.geometry.coordinates[0] ?? [];
          const lng = ring.reduce((sum, point) => sum + point[0], 0) / Math.max(1, ring.length);
          const lat = ring.reduce((sum, point) => sum + point[1], 0) / Math.max(1, ring.length);
          return [lng, lat];
        },
        getRadius: 220,
        radiusMinPixels: 16,
        radiusMaxPixels: 120,
        getLineColor: colors.gold,
        getLineWidth: 4,
        lineWidthUnits: "pixels",
        transitions: { getRadius: 600 },
        parameters: FLAT_LAYER_PARAMETERS,
      })
    : null;

  return pulse ? [plots, pulse] : [plots];
}
