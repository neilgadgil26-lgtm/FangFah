import { useEffect } from "react";
import { useAppStore } from "../state/store";
import { apiGet, connectEvents } from "./client";
import type { AppStateResponse, Buyer, Group, Message, NationalResponse, PlotsResponse, Thread, Tile } from "./types";

const POLL_MS = 4000;

async function loadThreads() {
  const { persona, setLiveData, setMessages } = useAppStore.getState();
  const threads = await apiGet<Thread[]>(`/api/threads?persona=${encodeURIComponent(persona)}`);
  setLiveData({ threads });
  await Promise.all(threads.map(async (thread) => {
    setMessages(thread.id, await apiGet<Message[]>(`/api/threads/${encodeURIComponent(thread.id)}/messages`));
  }));
}

/** Reload plots, groups, threads and messages (initial load, demo reset, polling recovery). */
export async function reloadLiveData() {
  const [plots, groups] = await Promise.all([
    apiGet<PlotsResponse>("/api/plots"),
    apiGet<Group[]>("/api/groups"),
  ]);
  useAppStore.getState().setLiveData({ plots: plots.features, groups });
  await loadThreads();
}

/**
 * Loads every API resource once into the shared store, subscribes to SSE, and
 * falls back to polling `/api/state` while the event stream is down.
 */
export function useLiveData(): string | null {
  useEffect(() => {
    let cancelled = false;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let lastSignature = "";
    const store = useAppStore.getState;

    void Promise.all([
      apiGet<NationalResponse>("/api/national"),
      apiGet<Tile>("/api/tile"),
      apiGet<Buyer[]>("/api/buyers"),
    ])
      .then(([national, tile, buyers]) => { if (!cancelled) store().setBaseData({ national, tile, buyers }); })
      .catch((error: unknown) => { if (!cancelled) setLoadError(error); });
    void reloadLiveData().catch((error: unknown) => { if (!cancelled) setLoadError(error); });

    const poll = async () => {
      try {
        const state = await apiGet<AppStateResponse>("/api/state");
        const signature = JSON.stringify([state.plots, state.groups.map((group) => [group.id, group.status, group.requests.length]), state.last_message_id]);
        if (signature !== lastSignature) {
          lastSignature = signature;
          await reloadLiveData();
        }
      } catch {
        // Keep polling; the backend may be restarting.
      }
    };
    const startPolling = () => {
      if (pollTimer) return;
      store().setLiveMode("polling");
      void poll();
      pollTimer = setInterval(() => void poll(), POLL_MS);
    };
    const stopPolling = () => {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = undefined;
    };

    // If the stream has not opened within 5 s (proxy buffering, backend down), poll meanwhile.
    const watchdog = window.setTimeout(() => {
      if (store().liveMode !== "sse") startPolling();
    }, 5000);

    const disconnect = connectEvents(
      (event) => {
        store().applyEvent(event);
        // A new pickup group comes with a new Community thread.
        if (event.type === "group.formed") void loadThreads().catch(() => undefined);
      },
      (status) => {
        if (status === "open") {
          const wasPolling = Boolean(pollTimer);
          stopPolling();
          store().setLiveMode("sse");
          // Catch up on anything missed while the stream was down.
          if (wasPolling) void reloadLiveData().catch(() => undefined);
        } else {
          startPolling();
        }
      },
    );

    const handleReset = () => window.setTimeout(() => void reloadLiveData().catch(() => undefined), 0);
    const handleThreadsStale = () => void loadThreads().catch(() => undefined);
    window.addEventListener("fangfah:demo-reset", handleReset);
    window.addEventListener("fangfah:threads-stale", handleThreadsStale);
    return () => {
      cancelled = true;
      window.clearTimeout(watchdog);
      disconnect();
      stopPolling();
      window.removeEventListener("fangfah:demo-reset", handleReset);
      window.removeEventListener("fangfah:threads-stale", handleThreadsStale);
    };
  }, []);

  return useAppStore((state) => state.loadError);
}

function setLoadError(error: unknown) {
  useAppStore.setState({ loadError: error instanceof Error ? error.message : "Data could not be loaded." });
}
