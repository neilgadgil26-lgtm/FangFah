import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../api/client";
import type { Buyer, BuyerRequest, Crop, Group, PlotProps, ProvinceProps, SearchResults } from "../../api/types";
import { openClicky } from "../../assistant/clickyEvents";
import {
  cropLabel, fmtBaht, fmtDate, fmtKm, fmtMonth, fmtMwh, fmtNumber, fmtPercent, fmtRange, fmtRelative, fmtTonnes, titleCase,
} from "../../lib/format";
import { isPilotProvince } from "../../map/camera";
import { DEMO_BUYER_ID, isFarmerPersona, useAppStore } from "../../state/store";

const ESTIMATE_FOOTER = "Estimate from plot area × Thai residue factors · ±30%";
const GROUP_STEPS: Group["status"][] = ["forming", "requested", "accepted", "collected"];
const CROPS: Crop[] = ["sugarcane", "rice", "maize", "cassava"];

function flyTo(id: string) {
  window.dispatchEvent(new CustomEvent("fangfah:fly-to", { detail: id }));
}
function cameraTo(preset: "thailand" | "province" | "tile") {
  window.dispatchEvent(new CustomEvent("fangfah:camera", { detail: preset }));
}

function SourceBadge({ source }: { source: string | null | undefined }) {
  if (!source) return null;
  return <span className={`source-badge${source === "SAMPLE" ? " is-sample" : ""}`}>{source === "SAMPLE" ? "SAMPLE" : source}</span>;
}

function Sparkline({ series, highlight }: { series: PlotProps["ndvi_series"]; highlight?: string | null }) {
  if (series.length < 2) return <p className="muted-line">No NDVI series.</p>;
  const width = 300;
  const height = 54;
  const x = (index: number) => 4 + (index * (width - 8)) / (series.length - 1);
  const y = (ndvi: number) => height - 6 - Math.max(0, Math.min(1, ndvi)) * (height - 14);
  const points = series.map((point, index) => `${x(index)},${y(point.ndvi)}`).join(" ");
  const highlightIndex = highlight ? series.findIndex(({ month }) => month === highlight.slice(0, 7)) : -1;
  return (
    <figure className="sparkline">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Monthly NDVI over the last 12 months">
        <polyline points={points} fill="none" />
        {series.map((point, index) => <circle key={point.month} cx={x(index)} cy={y(point.ndvi)} r={index === highlightIndex ? 3.5 : 1.6} className={index === highlightIndex ? "is-harvest" : undefined} />)}
      </svg>
      <figcaption>
        <span>{fmtMonth(series[0]!.month)}</span>
        <span>NDVI (satellite greenness)</span>
        <span>{fmtMonth(series[series.length - 1]!.month)}</span>
      </figcaption>
    </figure>
  );
}

function EstimateBlock({ plot }: { plot: PlotProps }) {
  const est = plot.est;
  if (!est) {
    return (
      <div className="estimate-block is-empty">
        <span className="eyebrow">Estimate</span>
        <p>No estimate: the crop could not be identified from satellite data, so no residue factor applies.</p>
      </div>
    );
  }
  return (
    <div className="estimate-block">
      <span className="eyebrow">Residue estimate <SourceBadge source={est.source} /></span>
      <strong className="estimate-tonnes">{fmtTonnes(est.tonnes.low, est.tonnes.high)}</strong>
      <dl className="estimate-grid">
        <div><dt>Electricity</dt><dd>{fmtMwh(est.mwh_electric)}</dd></div>
        <div><dt>Value</dt><dd>{fmtBaht(est.baht.low, est.baht.high)}</dd></div>
      </dl>
      <p className="estimate-formula">{est.formula}</p>
      <p className="estimate-price">
        {est.price_baht_per_t != null ? `${fmtNumber(est.price_baht_per_t)} ฿/t · ` : ""}{est.price_source}
      </p>
    </div>
  );
}

function PlotCard({ plot }: { plot: PlotProps }) {
  const openFarmView = useAppStore((state) => state.openFarmView);
  const select = useAppStore((state) => state.select);
  const fire = plot.fire_check;
  return (
    <article className="detail-card card">
      <span className="eyebrow">Plot · {titleCase(plot.status)}</span>
      <h2>{plot.id}</h2>
      <p className="detail-sub">
        {cropLabel(plot.crop)} · {fmtPercent(plot.crop_confidence)} confidence · {fmtNumber(plot.area_rai, 1)} rai
        <span className="detail-sub-muted"> ({fmtNumber(plot.area_rai * 0.16, 1)} ha)</span>
      </p>
      {plot.owner_alias && <p className="owner-line">Listed by <strong>{plot.owner_alias}</strong>{plot.listed_at ? ` · ${fmtRelative(plot.listed_at)}` : ""}</p>}
      <EstimateBlock plot={plot} />
      <dl className="detail-list">
        <div><dt>Harvest · declared</dt><dd>{fmtDate(plot.harvest.declared)}</dd></div>
        <div><dt>Harvest · satellite (last season)</dt><dd>{fmtDate(plot.harvest.satellite)}</dd></div>
        <div>
          <dt>Fire check</dt>
          <dd className={fire && fire.hotspots_500m > 0 ? "is-fire" : undefined}>
            {fire ? (fire.hotspots_500m > 0 ? `${fire.hotspots_500m} hotspot(s) within 500 m` : "No hotspots within 500 m") : "Not checked"}
          </dd>
        </div>
        {plot.photo_check && (
          <div><dt>Photo check</dt><dd>{plot.photo_check.residue_present ? "Residue visible" : "No residue seen"}{plot.photo_check.looks_burned ? " · looks burned" : ""}</dd></div>
        )}
      </dl>
      <Sparkline series={plot.ndvi_series} highlight={plot.harvest.satellite} />
      <div className="card-actions">
        <button type="button" className="button-primary" onClick={() => openFarmView(plot.id)}>Open farm view</button>
        {plot.group_id && <button type="button" onClick={() => { select(plot.group_id); flyTo(plot.group_id!); }}>Show pickup group</button>}
        <button type="button" onClick={(event) => openClicky({ kind: "plot", id: plot.id, label: `Plot ${plot.id} · ${plot.crop} · ${plot.status}` }, { x: event.clientX - 360, y: event.clientY - 200 })}>Ask Clicky</button>
      </div>
      <p className="card-footer">{ESTIMATE_FOOTER} <SourceBadge source={plot.source} /></p>
    </article>
  );
}

function latestRequest(group: Group): BuyerRequest | null {
  return group.requests.length ? group.requests[group.requests.length - 1]! : null;
}

function groupCrop(group: Group, plots: PlotProps[]): Crop | null {
  return plots.find(({ id }) => group.plot_ids.includes(id))?.crop ?? null;
}

function useRequestToBuy(group: Group) {
  const plots = useAppStore((state) => state.plots);
  const buyers = useAppStore((state) => state.buyers);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const buyer = buyers.find(({ id }) => id === DEMO_BUYER_ID);
  const crop = groupCrop(group, plots.map(({ properties }) => properties));
  const price = crop ? buyer?.price_baht_per_t[crop] ?? null : null;
  const request = latestRequest(group);
  const send = async () => {
    if (!buyer || price == null) return;
    setSending(true);
    setError(null);
    try {
      const created = await apiPost<BuyerRequest>("/api/requests", { buyer_id: buyer.id, group_id: group.id, price_baht_per_t: price });
      // Reflect the request immediately; the SSE echo is merged by request id.
      useAppStore.getState().applyEvent({ type: "request.created", request: created, group_id: group.id });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed.");
    } finally {
      setSending(false);
    }
  };
  return { send, sending, error, request, price, buyer };
}

function RequestButton({ group }: { group: Group }) {
  const { send, sending, error, request, price, buyer } = useRequestToBuy(group);
  let label = price != null ? `Request to buy · ${fmtNumber(price)} ฿/t` : "Request to buy";
  if (request?.status === "accepted" || group.status === "accepted") label = "Accepted · pickup confirmed by farmers";
  else if (request?.status === "declined") label = "Declined by a farmer";
  else if (request || sending) label = "Requested · waiting for farmers";
  return (
    <>
      <button
        type="button"
        className={`button-primary${request || group.status === "accepted" ? " is-done" : ""}`}
        disabled={Boolean(request) || sending || !buyer || price == null || group.status === "accepted"}
        onClick={() => void send()}
      >
        {label}
      </button>
      {error && <p className="inline-error" role="alert">{error}</p>}
    </>
  );
}

function GroupCard({ group }: { group: Group }) {
  const plots = useAppStore((state) => state.plots);
  const persona = useAppStore((state) => state.persona);
  const threads = useAppStore((state) => state.threads);
  const openThread = useAppStore((state) => state.openThread);
  const setLeftCollapsed = useAppStore((state) => state.setLeftCollapsed);
  const select = useAppStore((state) => state.select);
  const members = plots.map(({ properties }) => properties).filter(({ id }) => group.plot_ids.includes(id));
  const request = latestRequest(group);
  const stepIndex = GROUP_STEPS.indexOf(group.status);
  const thread = threads.find(({ kind, ref_id }) => kind === "group" && ref_id === group.id);
  return (
    <article className="detail-card card">
      <span className="eyebrow">Pickup group · {titleCase(group.status)}</span>
      <h2>{group.name}</h2>
      <div className="estimate-block">
        <span className="eyebrow">Pooled residue</span>
        <strong className="estimate-tonnes">{fmtTonnes(group.total_tonnes.low, group.total_tonnes.high)}</strong>
        <dl className="estimate-grid">
          <div><dt>Harvest window</dt><dd>{fmtDate(group.harvest_window[0])} – {fmtDate(group.harvest_window[1])}</dd></div>
          <div><dt>Nearest buyer</dt><dd>{fmtKm(group.nearest_buyer_km)}</dd></div>
        </dl>
      </div>
      <ol className="status-steps" aria-label="Group status">
        {GROUP_STEPS.map((step, index) => (
          <li key={step} className={index <= stepIndex ? "is-done" : undefined} aria-current={index === stepIndex ? "step" : undefined}>{titleCase(step)}</li>
        ))}
      </ol>
      <h3 className="card-subhead">Members</h3>
      <ul className="member-list">
        {members.map((plot) => {
          const answer = request?.answers[plot.id];
          return (
            <li key={plot.id}>
              <button type="button" onClick={() => select(plot.id)}>
                <strong>{plot.owner_alias ?? "Unlisted"}</strong>
                <span>{plot.id} · {cropLabel(plot.crop)}</span>
                <span>{plot.est ? fmtTonnes(plot.est.tonnes.low, plot.est.tonnes.high) : "No estimate"}</span>
                {answer && <i className={`answer is-${answer}`}>{answer === "yes" ? "Accepted" : answer === "no" ? "Declined" : "Waiting"}</i>}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="card-actions">
        {isFarmerPersona(persona) ? (
          thread && <button type="button" className="button-primary" onClick={() => { openThread(thread.id); setLeftCollapsed(false); }}>Open group thread</button>
        ) : persona === "buyer" ? (
          <RequestButton group={group} />
        ) : null}
        <button type="button" onClick={() => flyTo(group.id)}>Zoom to group</button>
      </div>
      <p className="card-footer">Neighbouring listings within 5 km, harvesting within 7 days · {ESTIMATE_FOOTER}</p>
    </article>
  );
}

function BuyerCard({ buyer }: { buyer: Buyer }) {
  const setSearch = useAppStore((state) => state.setSearch);
  const persona = useAppStore((state) => state.persona);
  return (
    <article className="detail-card card">
      <span className="eyebrow">Buyer · {buyer.kind.replace("_", " ")}</span>
      <h2>{buyer.name}</h2>
      <dl className="detail-list">
        {buyer.crops.map((crop) => (
          <div key={crop}><dt>{cropLabel(crop)}</dt><dd>{buyer.price_baht_per_t[crop] != null ? `${fmtNumber(buyer.price_baht_per_t[crop]!)} ฿/t` : "—"}</dd></div>
        ))}
        <div><dt>Location</dt><dd>{buyer.location_source === "approx" ? "Approximate" : "Geocoded"}</dd></div>
      </dl>
      {persona === "buyer" && buyer.id === DEMO_BUYER_ID && (
        <div className="card-actions"><button type="button" className="button-primary" onClick={() => setSearch({ open: true })}>Find supply nearby</button></div>
      )}
      <p className="card-footer">{buyer.source}</p>
    </article>
  );
}

function ProvinceCard({ province }: { province: ProvinceProps }) {
  const tile = useAppStore((state) => state.tile);
  const plots = useAppStore((state) => state.plots);
  const pilot = isPilotProvince(province);
  const crops = Object.entries(province.by_crop) as [Crop, number][];
  const max = Math.max(1, ...crops.map(([, value]) => value));
  return (
    <article className="province-detail card">
      <span className="eyebrow">Province estimate · {province.code} <SourceBadge source={province.source} /></span>
      <h2>{province.name_en}</h2>
      {province.name_th !== province.name_en && <p lang="th">{province.name_th}</p>}
      {pilot && <span className="pilot-pill">Detailed mapping (pilot)</span>}
      <div className="province-estimate">
        <span className="eyebrow">Estimated residue</span>
        <strong>{fmtRange(province.est_tonnes.low, province.est_tonnes.high, "t")}</strong>
      </div>
      <dl>
        <div><dt>Electricity potential</dt><dd>{fmtRange(province.est_mwh.low, province.est_mwh.high, "MWh")}</dd></div>
        <div><dt>Hotspots last season</dt><dd>{fmtNumber(province.hotspots_last_season)}</dd></div>
      </dl>
      <ul className="crop-bars" aria-label="Residue by crop">
        {crops.map(([crop, value]) => (
          <li key={crop} style={{ "--bar": `${(value / max) * 100}%` } as React.CSSProperties} data-crop={crop}>
            <span>{cropLabel(crop)}</span><span>{fmtNumber(value)} t</span>
          </li>
        ))}
      </ul>
      {pilot ? (
        <div className="card-actions">
          <button type="button" className="button-primary" onClick={() => cameraTo("tile")}>Open demo tile</button>
          {tile && <span className="muted-line">{tile.district} tile · {plots.length} mapped plots</span>}
        </div>
      ) : <p className="muted-line">Plot-level mapping not available yet.</p>}
      <p className="province-source">Province crop area × residue factors · {province.source}</p>
    </article>
  );
}

function NationalCard() {
  const national = useAppStore((state) => state.national);
  const persona = useAppStore((state) => state.persona);
  const select = useAppStore((state) => state.select);
  const setSelectedProvince = useAppStore((state) => state.setSelectedProvince);
  const setSearch = useAppStore((state) => state.setSearch);
  const summary = useMemo(() => {
    if (!national) return null;
    const provinces = national.features.map(({ properties }) => properties);
    const sum = (pick: (p: ProvinceProps) => number) => provinces.reduce((total, p) => total + pick(p), 0);
    return {
      tonnesLow: sum((p) => p.est_tonnes.low),
      tonnesHigh: sum((p) => p.est_tonnes.high),
      mwhLow: sum((p) => p.est_mwh.low),
      mwhHigh: sum((p) => p.est_mwh.high),
      hotspots: sum((p) => p.hotspots_last_season),
      top: [...provinces].sort((a, b) => b.est_mwh.mid - a.est_mwh.mid).slice(0, 5),
      pilot: provinces.find(isPilotProvince) ?? null,
      sample: provinces.some(({ source }) => source === "SAMPLE"),
    };
  }, [national]);
  if (!summary) return <article className="detail-card card"><h2>Thailand</h2><p className="muted-line">Loading national estimates…</p></article>;
  return (
    <article className="detail-card card">
      <span className="eyebrow">Thailand · national summary {summary.sample && <SourceBadge source="SAMPLE" />}</span>
      <h2>Crop residue potential</h2>
      <div className="estimate-block">
        <span className="eyebrow">Estimated residue</span>
        <strong className="estimate-tonnes">{fmtRange(summary.tonnesLow, summary.tonnesHigh, "t")}</strong>
        <dl className="estimate-grid">
          <div><dt>Electricity</dt><dd>{fmtRange(summary.mwhLow, summary.mwhHigh, "MWh")}</dd></div>
          <div><dt>Hotspots last season</dt><dd>{fmtNumber(summary.hotspots)}</dd></div>
        </dl>
      </div>
      <h3 className="card-subhead">Top provinces by energy</h3>
      <ol className="top-list">
        {summary.top.map((province) => (
          <li key={province.code}>
            <button type="button" onClick={() => { select(province.code); setSelectedProvince(province); }}>
              <span>{province.name_en}</span><span>{fmtRange(province.est_mwh.low, province.est_mwh.high, "MWh")}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="card-actions">
        {summary.pilot && (
          <button type="button" className="button-primary" onClick={() => { select(summary.pilot!.code); setSelectedProvince(summary.pilot); cameraTo("tile"); }}>
            Go to Nakhon Sawan pilot
          </button>
        )}
        {persona === "buyer" && <button type="button" onClick={() => setSearch({ open: true })}>Find supply</button>}
      </div>
      <p className="card-footer">Province crop area × residue factors; SAMPLE values for every province.</p>
    </article>
  );
}

function BuyerSearch() {
  const search = useAppStore((state) => state.search);
  const setSearch = useAppStore((state) => state.setSearch);
  const buyers = useAppStore((state) => state.buyers);
  const groups = useAppStore((state) => state.groups);
  const plots = useAppStore((state) => state.plots);
  const select = useAppStore((state) => state.select);
  const persona = useAppStore((state) => state.persona);
  const [results, setResults] = useState<SearchResults | null>(null);
  const [error, setError] = useState<string | null>(null);
  const buyer = buyers.find(({ id }) => id === DEMO_BUYER_ID);
  const liveKey = groups.map((group) => `${group.id}:${group.status}:${group.requests.length}`).join("|")
    + plots.filter(({ properties }) => properties.status !== "estimated").map(({ properties }) => properties.id).join(",");

  useEffect(() => {
    if (!buyer) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ lng: String(buyer.lnglat[0]), lat: String(buyer.lnglat[1]), radius_km: String(search.radiusKm) });
      if (search.crop) params.set("crop", search.crop);
      apiGet<SearchResults>(`/api/search?${params}`)
        .then((data) => { if (!cancelled) { setResults(data); setError(null); } })
        .catch((caught: unknown) => { if (!cancelled) setError(caught instanceof Error ? caught.message : "Search failed."); });
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [buyer, search.crop, search.radiusKm, liveKey]);

  return (
    <article className="detail-card card">
      <header className="search-header">
        <div>
          <span className="eyebrow">Buyer search · {buyer?.name ?? "Demo Mill"} <SourceBadge source={buyer?.source} /></span>
          <h2>Find residue supply</h2>
        </div>
        <button type="button" className="help-close" aria-label="Close search" onClick={() => setSearch({ open: false })}>×</button>
      </header>
      <label className="field">
        <span>Radius · {search.radiusKm} km</span>
        <input type="range" min={10} max={100} step={5} value={search.radiusKm} onChange={(event) => setSearch({ radiusKm: Number(event.target.value) })} />
      </label>
      <label className="field">
        <span>Crop</span>
        <select value={search.crop} onChange={(event) => setSearch({ crop: event.target.value as Crop | "" })}>
          <option value="">All crops</option>
          {CROPS.map((crop) => <option key={crop} value={crop}>{cropLabel(crop)}</option>)}
        </select>
      </label>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {results && results.groups.length === 0 && results.listings.length === 0 && (
        <p className="muted-line">No listed residue within {search.radiusKm} km yet. Listings appear here live as farmers list in LINE.</p>
      )}
      {results && results.groups.length > 0 && (
        <>
          <h3 className="card-subhead">Pickup groups</h3>
          <ul className="result-list">
            {results.groups.map((result) => {
              const group = groups.find(({ id }) => id === result.id) ?? result;
              return (
                <li key={result.id} className="result">
                  <button type="button" className="result-main" onClick={() => { select(group.id); flyTo(group.id); }}>
                    <strong>{group.name}</strong>
                    <span>{fmtTonnes(group.total_tonnes.low, group.total_tonnes.high)} · {group.plot_ids.length} farms</span>
                    <span>{fmtKm(result.distance_km)} · harvest {fmtDate(group.harvest_window[0])}–{fmtDate(group.harvest_window[1])}</span>
                  </button>
                  {persona === "buyer" && <RequestButton group={group} />}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {results && results.listings.length > 0 && (
        <>
          <h3 className="card-subhead">Single listings</h3>
          <ul className="result-list">
            {results.listings.map((listing) => (
              <li key={listing.id} className="result">
                <button type="button" className="result-main" onClick={() => { select(listing.id); flyTo(listing.id); }}>
                  <strong>{listing.id} · {listing.owner_alias ?? "Listed"}</strong>
                  <span>{listing.est ? fmtTonnes(listing.est.tonnes.low, listing.est.tonnes.high) : "No estimate"} · {cropLabel(listing.crop)}</span>
                  <span>{fmtKm(listing.distance_km)} · waiting for a neighbour to pool with</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="card-footer">Straight-line distance from the buyer · groups sorted by pooled tonnes</p>
    </article>
  );
}

export function Details() {
  const selectedId = useAppStore((state) => state.selectedId);
  const selectedProvince = useAppStore((state) => state.selectedProvince);
  const plots = useAppStore((state) => state.plots);
  const groups = useAppStore((state) => state.groups);
  const buyers = useAppStore((state) => state.buyers);
  const searchOpen = useAppStore((state) => state.search.open);

  let content: React.ReactNode;
  const plot = plots.find(({ properties }) => properties.id === selectedId)?.properties;
  const group = groups.find(({ id }) => id === selectedId);
  const buyer = buyers.find(({ id }) => id === selectedId);
  if (searchOpen) content = <BuyerSearch />;
  else if (selectedProvince) content = <ProvinceCard province={selectedProvince} />;
  else if (plot) content = <PlotCard plot={plot} />;
  else if (group) content = <GroupCard group={group} />;
  else if (buyer) content = <BuyerCard buyer={buyer} />;
  else content = <NationalCard />;

  return (
    <aside className="details panel" aria-label="Details panel">
      {(selectedId || searchOpen) && (
        <button type="button" className="link-button back-link" onClick={() => { useAppStore.getState().select(null); useAppStore.getState().setSearch({ open: false }); }}>
          ‹ National summary
        </button>
      )}
      {content}
    </aside>
  );
}
