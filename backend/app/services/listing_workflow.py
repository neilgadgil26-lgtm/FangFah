"""Listing mutation, pooling, persistence, and event publication."""

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from app.config import get_settings
from app.events import event_bus
from app.models import ListRequest, PlotProps
from app.estimator import estimate_for_plot
from app.pooling import form_groups
from app.repositories import plots_geojson
from app.services.thread_messages import ACTIVITY_THREAD_ID, add_system_message, tonnes_text


def _database_path() -> Path:
    return Path(get_settings().database_path)


def _load_features(db: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = db.execute("SELECT data FROM plots ORDER BY id").fetchall()
    if rows:
        return [json.loads(row[0]) for row in rows]
    return plots_geojson().get("features", [])


def _persist_group(db: sqlite3.Connection, group: dict[str, Any]) -> None:
    for plot_id in group["plot_ids"]:
        row = db.execute("SELECT data FROM plots WHERE id=?", (plot_id,)).fetchone()
        if not row:
            continue
        feature = json.loads(row[0])
        feature.setdefault("properties", {})["group_id"] = group["id"]
        feature["properties"]["status"] = "grouped"
        db.execute("UPDATE plots SET data=? WHERE id=?", (json.dumps(feature), plot_id))
    db.execute(
        "INSERT OR REPLACE INTO groups_data(id,data) VALUES(?,?)",
        (group["id"], json.dumps(group)),
    )
    db.execute(
        "INSERT OR IGNORE INTO threads(id,kind,ref_id,title) VALUES(?,?,?,?)",
        (f"T-{group['id']}", "group", group["id"], group["name"]),
    )


async def create_listing(payload: ListRequest) -> PlotProps:
    """List a plot, persist any compatible pooling groups, and publish events."""
    path = _database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(path) as db:
        db.row_factory = sqlite3.Row
        row = db.execute("SELECT data FROM plots WHERE id=?", (payload.plot_id,)).fetchone()
        if row is None:
            raise KeyError(payload.plot_id)
        feature = json.loads(row["data"])
        props = feature.setdefault("properties", {})
        allowed_crops = {"sugarcane", "rice", "maize", "cassava", "unknown"}
        if payload.crop is not None and payload.crop not in allowed_crops:
            raise ValueError(f"Unsupported crop: {payload.crop}")
        if payload.crop:
            props["crop"] = payload.crop
        if props.get("crop") == "unknown" and payload.crop is None:
            raise ValueError("A crop must be identified before a plot can be listed")
        estimate_changed = payload.crop is not None
        if payload.rai is not None:
            if payload.rai <= 0:
                raise ValueError("rai must be greater than zero")
            props["area_rai"] = payload.rai
            estimate_changed = True
        if estimate_changed:
            estimate = estimate_for_plot(props)
            props["est"] = estimate.model_dump() if estimate is not None else None
        harvest = props.setdefault("harvest", {})
        if payload.harvest_declared:
            harvest["declared"] = payload.harvest_declared
        props.update(
            status="listed",
            owner_alias=payload.alias.strip() or "Farmer",
            listed_at=datetime.now(timezone.utc).isoformat(),
        )
        db.execute("UPDATE plots SET data=? WHERE id=?", (json.dumps(feature), payload.plot_id))

        pool_plots = []
        for other in _load_features(db):
            p = other.get("properties", {})
            pool_plots.append({**p, "geometry": other.get("geometry")})
        groups = form_groups(pool_plots)
        group_events: list[tuple[str, dict[str, Any]]] = []
        messages: list[dict[str, Any]] = []
        crop_label = props.get("crop", "residue")
        listed_tonnes = tonnes_text((props.get("est") or {}).get("tonnes"))
        listing_text = f"{props['owner_alias']} listed {payload.plot_id} · {crop_label}" + (f" · {listed_tonnes}" if listed_tonnes else "")
        messages.append(add_system_message(db, ACTIVITY_THREAD_ID, listing_text, {"kind": "plot", "id": payload.plot_id}))
        for group in groups:
            previous = db.execute("SELECT data FROM groups_data WHERE id=?", (group["id"],)).fetchone()
            if previous is None:
                _persist_group(db, group)
                group_events.append(("group.formed", group))
                members = ", ".join(group.get("plot_ids", []))
                window = group.get("harvest_window") or []
                window_text = f" · harvest {window[0]} to {window[-1]}" if window else ""
                group_tonnes = tonnes_text(group.get("total_tonnes"))
                formed_text = f"Pickup group {group['name']} formed: {members}{window_text}" + (f" · {group_tonnes}" if group_tonnes else "")
                messages.append(add_system_message(db, f"T-{group['id']}", formed_text, {"kind": "group", "id": group["id"]}))
                messages.append(add_system_message(db, ACTIVITY_THREAD_ID, formed_text, {"kind": "group", "id": group["id"]}))
            elif json.loads(previous[0]) != group:
                _persist_group(db, group)
                group_events.append(("group.updated", group))
        final_row = db.execute("SELECT data FROM plots WHERE id=?", (payload.plot_id,)).fetchone()
        final_feature = json.loads(final_row[0]) if final_row else feature
        db.commit()

    await event_bus.publish("plot.listed", {"plot": final_feature})
    for event_name, group in group_events:
        await event_bus.publish(event_name, {"group": group})
    for message in messages:
        if message:
            await event_bus.publish("message.created", {"message": message})
    return PlotProps.model_validate(final_feature["properties"])
