"""Small LINE event adapters; private LINE identifiers are used only in-memory."""

from __future__ import annotations

import base64
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs

from app.ai.parse_text import parse_farmer_text
from app.ai.vision import check_residue_photo
from app.config import get_settings
from app.estimator import estimate_for_plot
from app.events import event_bus
from app.line.client import LineClient
from app.line.messages import estimate_card, text_message
from app.models import ListRequest
from app.services.request_workflow import BuyerRequest, RequestConflictError, answer_request
from app.services.listing_workflow import create_listing
from app.services.thread_messages import answer_messages


def _db_path() -> Path:
    return Path(get_settings().database_path)


def _save_draft(user_id: str, values: dict) -> None:
    # LINE ID is storage-only and is never returned, displayed, or logged.
    with sqlite3.connect(_db_path()) as db:
        db.execute("INSERT OR REPLACE INTO drafts(line_user_id,data,updated_at) VALUES(?,?,?)",
                   (user_id, json.dumps(values), datetime.now(timezone.utc).isoformat()))
        db.commit()


def _get_draft(user_id: str) -> dict:
    with sqlite3.connect(_db_path()) as db:
        row = db.execute("SELECT data FROM drafts WHERE line_user_id=?", (user_id,)).fetchone()
    return json.loads(row[0]) if row else {}


def _get_plot(plot_id: str) -> dict | None:
    with sqlite3.connect(_db_path()) as db:
        row = db.execute("SELECT data FROM plots WHERE id=?", (plot_id,)).fetchone()
    return json.loads(row[0]) if row else None


def _link_demo_farmer(user_id: str, *, plot_id: str | None = None) -> bool:
    """Allow only the first LINE account to claim the demo plot."""
    plot_id = plot_id or get_settings().demo_snap_plot_id
    with sqlite3.connect(_db_path()) as db:
        db.execute("BEGIN IMMEDIATE")
        current = db.execute("SELECT line_user_id FROM users WHERE id=?", (plot_id,)).fetchone()
        linked_elsewhere = db.execute("SELECT id FROM users WHERE line_user_id=?", (user_id,)).fetchone()
        if current:
            if current[0] is None and linked_elsewhere is None:
                db.execute("UPDATE users SET line_user_id=?, alias=?, persona=? WHERE id=?",
                           (user_id, "Farmer A", "farmer", plot_id))
                linked = True
            else:
                linked = current[0] == user_id and linked_elsewhere and linked_elsewhere[0] == plot_id
        elif linked_elsewhere:
            linked = False
        else:
            db.execute(
                "INSERT INTO users(id,line_user_id,alias,persona) VALUES(?,?,?,?)",
                (plot_id, user_id, "Farmer A", "farmer"),
            )
            linked = True
        db.commit()
    return bool(linked)


def _is_linked_demo_farmer(user_id: str) -> bool:
    """Check the private account mapping before any demo-plot operation."""
    with sqlite3.connect(_db_path()) as db:
        row = db.execute(
            "SELECT 1 FROM users WHERE id=? AND line_user_id=? AND alias='Farmer A'",
            (get_settings().demo_snap_plot_id, user_id),
        ).fetchone()
    return row is not None


async def _start_loading(client: LineClient, user_id: str) -> None:
    try:
        await client.loading(user_id, seconds=20)
    except Exception:
        # The reply path should still work if LINE loading animations are unavailable.
        pass


async def on_follow(event: dict) -> None:
    token = event.get("replyToken")
    user_id = event.get("source", {}).get("userId")
    linked = _link_demo_farmer(user_id) if user_id else False
    if token:
        message = (
            "Welcome to FangFah. Send crop, area, and harvest date, then share your farm location and a residue photo for an estimate."
            if linked else "This demo farmer account is already in use. Please contact the team to join the demo."
        )
        await LineClient().reply(token, [text_message(message)])


async def on_message(event: dict) -> None:
    source = event.get("source", {})
    user_id = source.get("userId")
    reply_token = event.get("replyToken")
    message = event.get("message", {})
    if not user_id or not reply_token:
        return
    draft = _get_draft(user_id)
    kind = message.get("type")
    if kind == "text":
        client = LineClient()
        await _start_loading(client, user_id)
        try:
            fields = await parse_farmer_text(message.get("text", ""))
        except Exception:
            await LineClient().reply(reply_token, [text_message("Please send crop, area in rai, and harvest date in one message.")])
            return
        draft.update(fields)
        _save_draft(user_id, draft)
        await LineClient().reply(reply_token, [text_message("Thanks. Now share your farm location and a photo of the crop residue.")])
        return
    if kind == "location":
        draft["plot_id"] = get_settings().demo_snap_plot_id
        if not _link_demo_farmer(user_id, plot_id=draft["plot_id"]):
            await LineClient().reply(reply_token, [text_message("This demo farmer account is already in use. Please contact the team to join the demo.")])
            return
        _save_draft(user_id, draft)
        await LineClient().reply(reply_token, [text_message("Location received for the demo plot. Please send a residue photo.")])
        return
    if kind == "image":
        if not _is_linked_demo_farmer(user_id):
            await LineClient().reply(reply_token, [text_message("This demo farmer account is not enabled. Please contact the team to join the demo.")])
            return
        plot_id = draft.get("plot_id", get_settings().demo_snap_plot_id)
        try:
            client = LineClient()
            await _start_loading(client, user_id)
            raw = await client.get_image(message.get("id", ""))
            if raw.startswith(b"\xff\xd8\xff"):
                mime = "image/jpeg"
            elif raw.startswith(b"\x89PNG\r\n\x1a\n"):
                mime = "image/png"
            else:
                raise ValueError("Unsupported photo format")
            image_data = f"data:{mime};base64," + base64.b64encode(raw).decode("ascii")
            photo = await check_residue_photo(image_data)
            feature = _get_plot(plot_id)
            if not feature:
                raise ValueError("Demo plot unavailable")
            props = feature["properties"]
            props["photo_check"] = photo
            with sqlite3.connect(_db_path()) as db:
                db.execute("UPDATE plots SET data=? WHERE id=?", (json.dumps(feature), plot_id))
                db.commit()
            crop = draft.get("crop", props.get("crop", "unknown"))
            rai = draft.get("rai", props["area_rai"])
            estimate = estimate_for_plot({**props, "crop": crop, "area_rai": rai,
                                          "source": "SAMPLE" if props.get("source") == "SAMPLE" else props.get("source", "SATELLITE")})
            draft.update(plot_id=plot_id, photo_check=photo)
            _save_draft(user_id, draft)
            if estimate is None:
                await LineClient().reply(reply_token, [text_message("I could not estimate this crop yet. Please contact the pilot team.")])
                return
            await LineClient().reply(reply_token, [estimate_card(plot_id, crop,
                (f"{estimate.tonnes.low:.0f}", f"{estimate.tonnes.high:.0f}"),
                f"{estimate.mwh_electric:.0f}",
                (f"{estimate.baht.low:.0f}", f"{estimate.baht.high:.0f}"))])
            return
        except Exception:
            await LineClient().reply(reply_token, [text_message("I couldn't check that photo just now. Please try again or ask the team for help.")])


async def on_postback(event: dict) -> None:
    data = parse_qs(event.get("postback", {}).get("data", ""))
    user_id = event.get("source", {}).get("userId")
    reply_token = event.get("replyToken")
    if data.get("action") == ["list"] and user_id and reply_token:
        if not _is_linked_demo_farmer(user_id):
            await LineClient().reply(reply_token, [text_message("This demo farmer account is not enabled. Please contact the team to join the demo.")])
            return
        draft = _get_draft(user_id)
        plot_id = draft.get("plot_id", get_settings().demo_snap_plot_id)
        try:
            await create_listing(ListRequest(plot_id=plot_id, alias="Farmer A",
                crop=draft.get("crop"), rai=draft.get("rai"), harvest_declared=draft.get("harvest_date")))
            await LineClient().reply(reply_token, [text_message("Your residue is listed. Buyers nearby can now request a pickup.")])
        except Exception:
            await LineClient().reply(reply_token, [text_message("I couldn't list this plot yet. Please try again or contact the team.")])
        return

    if data.get("action") == ["answer"] and user_id and reply_token:
        request_id = (data.get("request") or [""])[0]
        answer = (data.get("answer") or [""])[0]
        if not request_id or answer not in {"yes", "no"}:
            await LineClient().reply(reply_token, [text_message("This buyer response is invalid. Please open the latest request card.")])
            return
        # Resolve the LINE account to a plot only for this operation. Never put
        # the private LINE ID in messages, events, or logs.
        group = None
        new_messages: list[dict] = []
        with sqlite3.connect(_db_path()) as db:
            db.row_factory = sqlite3.Row
            user = db.execute("SELECT id, alias FROM users WHERE line_user_id=? LIMIT 1", (user_id,)).fetchone()
            row = db.execute("SELECT data FROM requests WHERE id=?", (request_id,)).fetchone()
            if not user or not row:
                request = None
            else:
                current = BuyerRequest.model_validate_json(row["data"])
                plot_id = user["id"]
                if plot_id not in current.answers and user["alias"]:
                    candidate = db.execute("SELECT id FROM plots WHERE json_extract(data, '$.properties.owner_alias')=? LIMIT 1", (user["alias"],)).fetchone()
                    plot_id = candidate["id"] if candidate else plot_id
                if plot_id not in current.answers:
                    request = None
                elif current.status != "sent" or current.answers.get(plot_id) != "waiting":
                    request = None
                else:
                    try:
                        request = answer_request(current, plot_id, answer)  # validates membership and prior answer
                    except RequestConflictError:
                        request = None
                    if request is None:
                        # A duplicate/stale button must not overwrite a prior answer.
                        pass
                    else:
                        db.execute("UPDATE requests SET data=?,status=? WHERE id=?", (request.model_dump_json(), request.status, request_id))
                        group_row = db.execute("SELECT data FROM groups_data WHERE id=?", (request.group_id,)).fetchone()
                        group = json.loads(group_row["data"]) if group_row else None
                        if group is not None:
                            if request.status == "accepted":
                                group["status"] = "accepted"
                            group["requests"] = [request.model_dump() if item.get("id") == request.id else item for item in group.get("requests", [])]
                            db.execute("UPDATE groups_data SET data=? WHERE id=?", (json.dumps(group), request.group_id))
                        new_messages = answer_messages(db, request, plot_id, answer)
                        db.commit()
        if request is None:
            await LineClient().reply(reply_token, [text_message("This request is not assigned to your listing. Ask the team for help if this seems wrong.")])
            return
        await event_bus.publish("request.answered", {"request": request.model_dump(), "plot_id": plot_id, "answer": answer})
        if group is not None:
            await event_bus.publish("group.updated", {"group": group})
        for message in new_messages:
            await event_bus.publish("message.created", {"message": message})
        await LineClient().reply(reply_token, [text_message("Your response has been sent to the buyer.")])
