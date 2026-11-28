"""System lines for Community threads (activity feed and pickup-group threads)."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

ACTIVITY_THREAD_ID = "T-ACTIVITY"


def add_system_message(
    db: sqlite3.Connection,
    thread_id: str,
    text: str,
    ref: dict[str, str] | None = None,
) -> dict[str, Any] | None:
    """Insert a system message; returns the Message payload, or None if the thread is missing."""
    if not db.execute("SELECT 1 FROM threads WHERE id=?", (thread_id,)).fetchone():
        return None
    message = {
        "id": f"M-{uuid4().hex[:12].upper()}",
        "thread_id": thread_id,
        "author": "system",
        "kind": "system",
        "text": text,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "ref": ref,
    }
    db.execute(
        "INSERT INTO messages(id,thread_id,author,kind,text,ref,created_at) VALUES(?,?,?,?,?,?,?)",
        (message["id"], thread_id, "system", "system", text, json.dumps(ref) if ref else None, message["created_at"]),
    )
    return message


def group_thread_id(db: sqlite3.Connection, group_id: str) -> str:
    row = db.execute("SELECT id FROM threads WHERE kind='group' AND ref_id=?", (group_id,)).fetchone()
    return row[0] if row else f"T-{group_id}"


def plot_alias(db: sqlite3.Connection, plot_id: str) -> str:
    row = db.execute("SELECT data FROM plots WHERE id=?", (plot_id,)).fetchone()
    if not row:
        return plot_id
    alias = json.loads(row[0]).get("properties", {}).get("owner_alias")
    return alias or plot_id


def tonnes_text(value: Any) -> str:
    """"≈17–31 t" from a Range dict, or "" when no estimate exists."""
    if not isinstance(value, dict):
        return ""
    try:
        return f"≈{round(float(value['low'])):,}–{round(float(value['high'])):,} t"
    except (KeyError, TypeError, ValueError):
        return ""


def answer_messages(db: sqlite3.Connection, request: Any, plot_id: str, answer: str) -> list[dict[str, Any]]:
    """System lines for a farmer's answer to a buyer request (request is a BuyerRequest)."""
    verb = "accepted" if answer == "yes" else "declined"
    thread_id = group_thread_id(db, request.group_id)
    ref = {"kind": "request", "id": request.id}
    messages = [add_system_message(db, thread_id, f"{plot_alias(db, plot_id)} {verb} the buyer request", ref)]
    if request.status == "accepted":
        text = "All members accepted · pickup group accepted"
        messages.append(add_system_message(db, thread_id, text, ref))
        messages.append(add_system_message(db, ACTIVITY_THREAD_ID, text, ref))
    return [message for message in messages if message]
