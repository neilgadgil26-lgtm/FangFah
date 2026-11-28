export interface MapHit {
  kind: "plot" | "group" | "buyer" | "province";
  id: string;
  label: string;
  x: number;
  y: number;
}

/**
 * Flat overlays are drawn without depth testing so MapLibre's 3D terrain (or
 * coplanar polygons) cannot hide them. Extruded layers keep normal depth.
 */
export const FLAT_LAYER_PARAMETERS = { depthCompare: "always", depthWriteEnabled: false } as const;

export type HoverHandler = (hit: MapHit | null) => void;
export type SelectHandler = (id: string) => void;
