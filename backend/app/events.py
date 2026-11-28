"""In-process event bus and SSE serialization boundary."""

from collections.abc import AsyncIterator
import asyncio
import json


class EventBus:
    def __init__(self) -> None:
        self._subscribers: set[asyncio.Queue[tuple[str, dict]]] = set()

    async def publish(self, name: str, data: dict) -> None:
        for queue in tuple(self._subscribers):
            await queue.put((name, data))

    async def subscribe(self) -> AsyncIterator[dict[str, str]]:
        queue: asyncio.Queue[tuple[str, dict]] = asyncio.Queue()
        self._subscribers.add(queue)
        try:
            # Flush headers + a first chunk now; proxies (Vite, ngrok) otherwise
            # hold the stream until the first 15 s keep-alive ping.
            yield {"comment": "connected"}
            while True:
                name, data = await queue.get()
                # sse-starlette frames a dict as `event: <name>` + `data: <json>`. A
                # pre-formatted string is wrapped as data, which hides the event name.
                yield {"event": name, "data": json.dumps(data)}
        finally:
            self._subscribers.discard(queue)


event_bus = EventBus()
