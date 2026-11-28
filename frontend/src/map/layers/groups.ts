import { PathStyleExtension } from "@deck.gl/extensions";
import { PolygonLayer, TextLayer } from "@deck.gl/layers";
import type { PathStyleExtensionProps } from "@deck.gl/extensions";
import type { PolygonLayerProps } from "@deck.gl/layers";
import type { Group } from "../../api/types";
import type { ThemeColors } from "../../theme/theme";
import { fmtRange, fmtTonnes } from "../../lib/format";
import { FLAT_LAYER_PARAMETERS } from "./types";
import type { HoverHandler, SelectHandler } from "./types";

export function createGroupLayers(
  groups: Group[],
  colors: ThemeColors,
  onHover: HoverHandler,
  onSelect: SelectHandler,
) {
  if (groups.length === 0) return [];

  const hullProps: PolygonLayerProps<Group> & PathStyleExtensionProps<Group> = {
    id: "groups",
    data: groups,
    pickable: true,
    stroked: true,
    filled: true,
    extruded: false,
    wireframe: false,
    getPolygon: (group) => group.hull.coordinates,
    getFillColor: (group) => group.status === "accepted" || group.status === "collected"
      ? [colors.leaf[0], colors.leaf[1], colors.leaf[2], 36]
      : [colors.gold[0], colors.gold[1], colors.gold[2], 18],
    getLineColor: (group) => group.status === "accepted" || group.status === "collected"
      ? colors.leaf
      : group.status === "requested" ? colors["plot-requested-pulse"] : colors["plot-group-hull"],
    getLineWidth: 2,
    lineWidthUnits: "pixels",
    lineWidthMinPixels: 2,
    getDashArray: (group) => group.status === "accepted" || group.status === "collected" ? [0, 0] : [4, 3],
    extensions: [new PathStyleExtension({ dash: true })],
    parameters: FLAT_LAYER_PARAMETERS,
    updateTriggers: { getFillColor: [colors], getLineColor: [colors], getDashArray: [colors] },
    onHover: (info) => {
      const group = info.object as Group | undefined;
      onHover(group ? {
        kind: "group",
        id: group.id,
        x: info.x,
        y: info.y,
        label: `${group.name} · ${fmtRange(group.total_tonnes.low, group.total_tonnes.high, "t")}`,
      } : null);
    },
    onClick: (info) => {
      const group = info.object as Group | undefined;
      if (group) onSelect(group.id);
    },
  };
  const hulls = new PolygonLayer<Group>(hullProps);

  const labels = new TextLayer<Group>({
    id: "group-labels",
    data: groups,
    pickable: false,
    getPosition: (group) => group.centroid,
    getText: (group) => `${group.name} · ${fmtTonnes(group.total_tonnes.low, group.total_tonnes.high)}`,
    // "auto" builds the glyph atlas from the label text, so ·, ≈ and – render.
    characterSet: "auto",
    parameters: FLAT_LAYER_PARAMETERS,
    fontFamily: "IBM Plex Sans, sans-serif",
    getSize: 14,
    sizeUnits: "pixels",
    getColor: colors.cream,
    background: true,
    getBackgroundColor: colors.forest,
    backgroundPadding: [7, 4],
    getTextAnchor: "middle",
    getAlignmentBaseline: "center",
    updateTriggers: { getText: [groups] },
  });
  return [hulls, labels];
}
