"""Buyer request endpoints and event publication."""

import json
import asyncio
import logging
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.config import get_settings
from app.events import event_bus
from app.line.client import LineClient
from app.line.messages import request_card
from app.repositories import groups
from app.services.thread_messages import answer_messages as _answer_messages
from app.services.request_workflow import BuyerRequest, CreateRequest, RequestConflictError, answer_request, create_request

router = APIRouter(prefix="/api", tags=["requests"])
logger = logging.getLogger(__name__)


def _db_path() -> Path:
    return Path(get_settings().database_path)


class AnswerBody(BaseModel):
    plot_id: str
    answer: str = Field(pattern="^(yes|no)$")


@router.post("/requests", response_model=BuyerRequest)
async def post_request(payload: CreateRequest) -> BuyerRequest:
    with sqlite3.connect(_db_path()) as db:
        db.row_factory = sqlite3.Row
        group_row = db.execute("SELECT data FROM groups_data WHERE id=?", (payload.group_id,)).fetchone()
        group = json.loads(group_row["data"]) if group_row else next((item for item in groups() if item.get("id") == payload.group_id), None)
        if not group:
            raise HTTPException(404, "Group not found")
        buyer = db.execute("SELECT 1 FROM buyers WHERE id=?", (payload.buyer_id,)).fetchone()
        if not buyer:
            raise HTTPException(404, "Buyer not found")
        request = create_request(payload, group.get("plot_ids", []))
        db.execute(
            "INSERT INTO requests(id,buyer_id,group_id,data,status,created_at) VALUES(?,?,?,?,?,?)",
            (request.id, request.buyer_id, request.group_id, request.model_dump_json(), request.status, request.created_at),
        )
        group["status"] = "requested"
        group.setdefault("requests", []).append(request.model_dump())
        db.execute("INSERT OR REPLACE INTO groups_data(id,data) VALUES(?,?)", (group["id"], json.dumps(group)))
        thread = db.execute("SELECT id FROM threads WHERE kind='group' AND ref_id=?", (group["id"],)).fetchone()
        thread_id = thread["id"] if thread else f"T-{group['id']}"
        db.execute("INSERT OR IGNORE INTO threads(id,kind,ref_id,title) VALUES(?,?,?,?)", (thread_id, "group", group["id"], group.get("name", "Pickup group")))
        message = {"id": f"M-{uuid4().hex[:12].upper()}", "thread_id": thread_id, "author": "system", "kind": "request", "text": "Buyer request sent", "created_at": datetime.now(timezone.utc).isoformat(), "ref": {"kind": "request", "id": request.id}}
        db.execute("INSERT INTO messages(id,thread_id,author,kind,text,ref,created_at) VALUES(?,?,?,?,?,?,?)", (message["id"], thread_id, "system", "request", message["text"], json.dumps(message["ref"]), message["created_at"]))
        missing_line = []
        if get_settings().demo_auto_accept:
            for plot_id in request.answers:
                plot_row = db.execute("SELECT data FROM plots WHERE id=?", (plot_id,)).fetchone()
                props = json.loads(plot_row["data"]).get("properties", {}) if plot_row else {}
                alias = props.get("owner_alias")
                linked = db.execute("SELECT 1 FROM users WHERE line_user_id IS NOT NULL AND (id=? OR alias=?) LIMIT 1", (plot_id, alias)).fetchone()
                if not linked:
                    missing_line.append(plot_id)
        db.commit()
    await event_bus.publish("group.updated", {"group": group})
    await event_bus.publish("message.created", {"message": message})
    await event_bus.publish("request.created", {"request": request.model_dump(), "group_id": request.group_id})
    settings = get_settings()
    if settings.line_channel_access_token:
        placeholders = ",".join("?" for _ in request.answers)
        with sqlite3.connect(_db_path()) as db:
            member_rows = db.execute(
                f"SELECT u.line_user_id FROM plots p JOIN users u ON (u.id=p.id OR u.alias=json_extract(p.data, '$.properties.owner_alias')) WHERE p.id IN ({placeholders}) AND u.line_user_id IS NOT NULL",
                tuple(request.answers),
            ).fetchall()
            buyer_row = db.execute("SELECT data FROM buyers WHERE id=?", (request.buyer_id,)).fetchone()
        buyer_data = json.loads(buyer_row[0]) if buyer_row else {}
        buyer_name = buyer_data.get("name", "Buyer")
        line = LineClient()
        for (line_user_id,) in dict.fromkeys(member_rows):
            try:
                await line.push(line_user_id, [request_card(buyer_name, group.get("name", "Pickup group"), round(request.price_baht_per_t), request.id)])
            except Exception:
                # Keep secrets and private LINE IDs out of logs and the API response.
                logger.warning("LINE buyer-request push failed")
    for plot_id in missing_line:
        await asyncio.sleep(2)
        with sqlite3.connect(_db_path()) as db:
            row = db.execute("SELECT data FROM requests WHERE id=?", (request.id,)).fetchone()
            if not row:
                continue
            current = BuyerRequest.model_validate_json(row[0])
            if current.status != "sent" or current.answers.get(plot_id) != "waiting":
                continue
            request = answer_request(current, plot_id, "yes")
            db.execute("UPDATE requests SET data=?,status=? WHERE id=?", (request.model_dump_json(), request.status, request.id))
            current_group_row = db.execute("SELECT data FROM groups_data WHERE id=?", (request.group_id,)).fetchone()
            if current_group_row:
                group = json.loads(current_group_row[0])
                if request.status == "accepted":
                    group["status"] = "accepted"
                group["requests"] = [request.model_dump() if item.get("id") == request.id else item for item in group.get("requests", [])]
                db.execute("UPDATE groups_data SET data=? WHERE id=?", (json.dumps(group), request.group_id))
            answer_messages = _answer_messages(db, request, plot_id, "yes")
            db.commit()
        await event_bus.publish("request.answered", {"request": request.model_dump(), "plot_id": plot_id, "answer": "yes"})
        for answer_message in answer_messages:
            await event_bus.publish("message.created", {"message": answer_message})
        if request.status == "accepted" and current_group_row:
            await event_bus.publish("group.updated", {"group": group})
    with sqlite3.connect(_db_path()) as db:
        final_row = db.execute("SELECT data FROM requests WHERE id=?", (request.id,)).fetchone()
    if not final_row:
        raise HTTPException(500, "Request was not persisted")
    return BuyerRequest.model_validate_json(final_row[0])


@router.post("/requests/{request_id}/answer", response_model=BuyerRequest)
async def post_answer(request_id: str, payload: AnswerBody) -> BuyerRequest:
    with sqlite3.connect(_db_path()) as db:
        row = db.execute("SELECT data FROM requests WHERE id=?", (request_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Request not found")
        current = BuyerRequest.model_validate_json(row[0])
        try:
            updated = answer_request(current, payload.plot_id, payload.answer)  # type: ignore[arg-type]
        except RequestConflictError as exc:
            raise HTTPException(409, str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        db.execute("UPDATE requests SET data=?,status=? WHERE id=?", (updated.model_dump_json(), updated.status, request_id))
        group_row = db.execute("SELECT data FROM groups_data WHERE id=?", (updated.group_id,)).fetchone()
        if group_row:
            group = json.loads(group_row[0])
            if updated.status == "accepted":
                group["status"] = "accepted"
            group["requests"] = [updated.model_dump() if item.get("id") == updated.id else item for item in group.get("requests", [])]
            db.execute("UPDATE groups_data SET data=? WHERE id=?", (json.dumps(group), updated.group_id))
        answer_messages = _answer_messages(db, updated, payload.plot_id, payload.answer)
        db.commit()
    await event_bus.publish("request.answered", {"request": updated.model_dump(), "plot_id": payload.plot_id, "answer": payload.answer})
    for answer_message in answer_messages:
        await event_bus.publish("message.created", {"message": answer_message})
    if group_row:
        await event_bus.publish("group.updated", {"group": group})
    return updated
