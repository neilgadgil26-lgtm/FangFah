const numberFormat = new Intl.NumberFormat("en-GB", {
  maximumSignificantDigits: 3,
});
const integerFormat = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtRange(low: number, high: number, unit = ""): string {
  const suffix = unit ? ` ${unit}` : "";
  return `≈${numberFormat.format(low)}–${numberFormat.format(high)}${suffix}`;
}

/** Tonnes as whole numbers below 1,000 (16.8–31.2 → "≈17–31 t"), otherwise 3 significant figures. */
export function fmtTonnes(low: number, high: number): string {
  const part = (value: number) => (value < 1000 ? integerFormat.format(Math.round(value)) : numberFormat.format(value));
  return `≈${part(low)}–${part(high)} t`;
}

/** One rounded figure: 25 → "≈25 MWh". */
export function fmtMwh(value: number): string {
  return `≈${value < 1000 ? integerFormat.format(Math.round(value)) : numberFormat.format(value)} MWh`;
}

export function fmtBaht(low: number, high: number): string {
  return fmtRange(low, high, "฿");
}

export function fmtNumber(value: number, fractionDigits = 0): string {
  return new Intl.NumberFormat("en-GB", { maximumFractionDigits: fractionDigits }).format(value);
}

/** "2027-01-15" → "15 Jan"; adds the year when it differs from `now`. */
export function fmtDate(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const [, year, month, day] = match;
  const label = `${Number(day)} ${MONTHS[Number(month) - 1] ?? month}`;
  return Number(year) === now.getFullYear() ? label : `${label} ${year}`;
}

export function fmtMonth(month: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(month);
  return match ? MONTHS[Number(match[2]) - 1] ?? month : month;
}

export function fmtRelative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return fmtDate(iso);
}

export function fmtTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function fmtPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function fmtKm(value: number | null | undefined): string {
  return value == null ? "—" : `${fmtNumber(value, value < 10 ? 1 : 0)} km`;
}

const CROP_LABELS: Record<string, string> = {
  sugarcane: "Sugarcane",
  rice: "Rice",
  maize: "Maize",
  cassava: "Cassava",
  unknown: "Unknown crop",
};

export function cropLabel(crop: string | null | undefined): string {
  return crop ? CROP_LABELS[crop] ?? crop : "—";
}

export function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
