"""Download Thailand province boundaries and attach deterministic SAMPLE values."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import Request, urlopen

from shapely.geometry import shape, mapping

METADATA_URL = "https://www.geoboundaries.org/api/current/gbOpen/THA/ADM1/"
KNOWN_PRODUCTION_PROVINCES = {
    "nakhon sawan", "kamphaeng phet", "suphan buri", "kanchanaburi",
    "udon thani", "khon kaen",
}


def get_json(url: str):
    request = Request(url, headers={"User-Agent": "FangFah-demo-seed/0.1"})
    with urlopen(request, timeout=30) as response:
        return json.load(response)


def clean_province_name(name: str) -> str:
    """geoBoundaries names provinces "Nakhon Sawan Province"; the app uses "Nakhon Sawan"."""
    name = name.strip()
    suffix = " province"
    return name[: -len(suffix)].strip() if name.casefold().endswith(suffix) else name


def stable_sample(name: str) -> dict:
    # Seed each province independently so the same boundary file always yields
    # the same clearly labelled illustrative metrics.
    seed = int.from_bytes(hashlib.sha256(name.casefold().encode("utf-8")).digest()[:8], "big")
    import random
    rng = random.Random(seed)
    scale = 1.8 if name.casefold() in KNOWN_PRODUCTION_PROVINCES else 1.0
    sugar = rng.uniform(9000, 52000) * scale
    rice = rng.uniform(7000, 48000) * scale
    maize = rng.uniform(1000, 14000) * scale
    cassava = rng.uniform(1000, 16000) * scale
    tonnes = sugar + rice + maize + cassava
    # Illustrative electric generation, using a stable SAMPLE multiplier.
    mwh = tonnes * rng.uniform(0.8, 1.4)
    return {
        "est_tonnes": {"low": round(tonnes * 0.7), "mid": round(tonnes), "high": round(tonnes * 1.3)},
        "est_mwh": {"low": round(mwh * 0.7), "mid": round(mwh), "high": round(mwh * 1.3)},
        "by_crop": {"sugarcane": round(sugar), "rice": round(rice),
                    "maize": round(maize), "cassava": round(cassava)},
        "hotspots_last_season": rng.randint(0, 180),
        "source": "SAMPLE",
    }


def simplify_geometry(geometry: dict, tolerance: float) -> dict:
    return mapping(shape(geometry).simplify(tolerance, preserve_topology=True))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("seed/national.geojson"))
    parser.add_argument("--simplify", type=float, default=0.005)
    args = parser.parse_args()
    try:
        metadata = get_json(METADATA_URL)
        download_url = metadata.get("gjDownloadURL") or metadata.get("simplifiedGeometryGeoJSON")
        if not download_url:
            raise ValueError("geoBoundaries metadata did not provide a GeoJSON URL")
        source = get_json(download_url)
    except Exception as exc:
        raise SystemExit(f"Could not download geoBoundaries ADM1; supply the source file and retry: {exc}")

    features = []
    for feature in source.get("features", []):
        props = feature.get("properties", {})
        name = clean_province_name(str(props.get("shapeName") or props.get("shapeName_en") or props.get("shapeNameEng") or "Unknown"))
        code = props.get("shapeISO") or props.get("shapeID") or name
        values = stable_sample(str(name))
        features.append({
            "type": "Feature",
            "geometry": simplify_geometry(feature["geometry"], args.simplify),
            "properties": {
                "code": str(code), "name_th": clean_province_name(str(props.get("shapeName_th") or name)),
                "name_en": str(name), **values,
                "detailed": str(name).casefold() == "nakhon sawan",
            },
        })
    if not features:
        raise SystemExit("geoBoundaries GeoJSON contained no province features")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    payload = {"type": "FeatureCollection", "features": features}
    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    # Increase simplification tolerance if required to keep the province layer
    # comfortably below the API's 2 MB response target.
    tolerance = args.simplify
    while len(encoded.encode("utf-8")) > 1_800_000:
        tolerance *= 1.5
        for feature in features:
            feature["geometry"] = simplify_geometry(feature["geometry"], tolerance)
        payload["features"] = features
        encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    args.out.write_text(encoded, encoding="utf-8")
    print(f"Wrote {len(features)} province features to {args.out} ({args.out.stat().st_size:,} bytes); "
          "all metrics are SAMPLE")


if __name__ == "__main__":
    main()
