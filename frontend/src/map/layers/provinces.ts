import { isPilotProvince } from "../camera";
import { bbox } from "@turf/turf";
import { GeoJsonLayer, TextLayer } from "@deck.gl/layers";
import type { PickingInfo } from "@deck.gl/core";
import type { NationalResponse, ProvinceProps } from "../../api/types";
import type { ThemeColors } from "../../theme/theme";
import type { HoverHandler } from "./types";

type ProvinceFeature = GeoJSON.Feature<GeoJSON.Geometry, ProvinceProps>;
type ProvinceSelectHandler = (province: ProvinceProps) => void;

function energyColor(feature: ProvinceFeature, colors: ThemeColors, maximum: number) {
  const intensity = maximum > 0 ? Math.min(1, feature.properties.est_mwh.mid / maximum) : 0;
  const [red, green, blue] = [0, 1, 2].map((channel) =>
    Math.round(colors.leaf[channel]! + (colors.gold[channel]! - colors.leaf[channel]!) * intensity),
  ) as [number, number, number];
  // Translucent so the basemap stays readable under the choropleth.
  return [red, green, blue, 150] as [number, number, number, number];
}

export function createProvinceLayer(
  data: NationalResponse,
  view: "satellite" | "map" | "3d_energy",
  isNationalView: boolean,
  colors: ThemeColors,
  onHover: HoverHandler,
  onSelect: ProvinceSelectHandler,
  /** Number of live listings in the pilot province; > 0 lights it up gold. */
  pilotListings = 0,
) {
  const lit = pilotListings > 0;
  const maximum = Math.max(0, ...data.features.map(({ properties }) => properties.est_mwh.mid));
  const provinces = new GeoJsonLayer<ProvinceProps>({
    id: "provinces",
    data,
    visible: isNationalView,
    pickable: true,
    autoHighlight: true,
    highlightColor: colors.gold,
    filled: true,
    stroked: true,
    extruded: view === "3d_energy",
    wireframe: false,
    getFillColor: (feature) => {
      const province = (feature as unknown as ProvinceFeature);
      if (lit && isPilotProvince(province.properties)) return [colors.gold[0], colors.gold[1], colors.gold[2], 225];
      return energyColor(province, colors, maximum);
    },
    getLineColor: (feature) => {
      const province = (feature as unknown as ProvinceFeature).properties;
      return isPilotProvince(province) ? colors.gold : colors.cream;
    },
    getLineWidth: (feature) => isPilotProvince((feature as unknown as ProvinceFeature).properties) ? (lit ? 5 : 3) : 1,
    lineWidthUnits: "pixels",
    lineWidthMinPixels: 1,
    getElevation: (feature) => {
      const province = (feature as unknown as ProvinceFeature).properties;
      return view === "3d_energy" && maximum > 0 ? (province.est_mwh.mid / maximum) * 600 : 0;
    },
    elevationScale: 1,
    updateTriggers: {
      getFillColor: [view, maximum, lit],
      getLineColor: [view],
      getLineWidth: [view, lit],
      getElevation: [view, maximum],
    },
    onHover: (info) => {
      const feature = info.object as ProvinceFeature | undefined;
      onHover(feature ? {
        kind: "province",
        id: feature.properties.code,
        x: info.x,
        y: info.y,
        label: `${feature.properties.name_en} · ${feature.properties.est_mwh.mid.toLocaleString()} MWh${feature.properties.detailed ? " · Detailed mapping (pilot)" : ""}`,
      } : null);
    },
    onClick: (info: PickingInfo<ProvinceFeature>) => {
      const feature = info.object;
      if (feature) onSelect(feature.properties);
    },
  });
  const pilotProvince = data.features.find(({ properties }) => properties.detailed);
  const pilotLabel = pilotProvince
    ? new TextLayer<ProvinceFeature>({
        id: "province-pilot-label",
        data: [pilotProvince as ProvinceFeature],
        visible: isNationalView,
        pickable: false,
        getPosition: (feature) => {
          const [west, south, east, north] = bbox(feature);
          return [(west + east) / 2, (south + north) / 2];
        },
        getText: (feature) => !feature.properties.detailed ? ""
          : lit ? `${feature.properties.name_en} · ${pilotListings} listing${pilotListings === 1 ? "" : "s"} live` : "Detailed mapping (pilot)",
        characterSet: "auto",
        updateTriggers: { getText: [lit, pilotListings] },
        getSize: 11,
        sizeUnits: "pixels",
        getColor: colors.cream,
        background: true,
        getBackgroundColor: colors.forest,
        backgroundPadding: [8, 5],
        getTextAnchor: "middle",
        getAlignmentBaseline: "center",
      })
    : null;
  return pilotLabel ? [provinces, pilotLabel] : [provinces];
}
