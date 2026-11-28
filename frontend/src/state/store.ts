import { create } from "zustand";
import type {
  ApiEvent,
  Buyer,
  Crop,
  Group,
  Message,
  NationalResponse,
  PlotFeature,
  ProvinceProps,
  Thread,
  Tile,
} from "../api/types";
import { fmtTonnes } from "../lib/format";

export type Persona = "buyer" | "farmer_a" | "farmer_b" | "officer";
export type View = "satellite" | "map" | "3d_energy" | "heat" | "fire";

export const PERSONAS: { id: Persona; label: string; author: string }[] = [
  { id: "buyer", label: "Buyer · Demo Mill", author: "Demo Mill" },
  { id: "farmer_a", label: "Farmer A", author: "Farmer A" },
  { id: "farmer_b", label: "Farmer B", author: "Farmer B" },
  { id: "officer", label: "Province officer", author: "Province officer" },
];
export const DEMO_BUYER_ID = "B-DEMO";

export const personaAuthor = (persona: Persona) => PERSONAS.find(({ id }) => id === persona)?.author ?? "Demo Mill";
export const isFarmerPersona = (persona: Persona) => persona === "farmer_a" || persona === "farmer_b";

export interface Toast { id: number; text: string; tone: "gold" | "leaf" }

export interface SearchState {
  open: boolean;
  radiusKm: number;
  crop: Crop | "";
}

interface AppState {
  persona: Persona;
  view: View;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  selectedId: string | null;
  selectedProvince: ProvinceProps | null;
  farmPlotId: string | null;

  // Live data shared by the map and both panels.
  national: NationalResponse | null;
  tile: Tile | null;
  plots: PlotFeature[];
  groups: Group[];
  buyers: Buyer[];
  threads: Thread[];
  messages: Record<string, Message[]>;
  activeThreadId: string | null;
  unread: Record<string, number>;
  pulsePlotId: string | null;
  toasts: Toast[];
  liveMode: "connecting" | "sse" | "polling";
  loadError: string | null;
  search: SearchState;

  setPersona: (persona: Persona) => void;
  setView: (view: View) => void;
  setLeftCollapsed: (collapsed: boolean) => void;
  setRightCollapsed: (collapsed: boolean) => void;
  select: (id: string | null) => void;
  setSelectedProvince: (province: ProvinceProps | null) => void;
  openFarmView: (plotId: string) => void;
  closeFarmView: () => void;

  setBaseData: (data: { national: NationalResponse; tile: Tile; buyers: Buyer[] }) => void;
  setLiveData: (data: { plots?: PlotFeature[]; groups?: Group[]; threads?: Thread[] }) => void;
  setMessages: (threadId: string, messages: Message[]) => void;
  openThread: (threadId: string | null) => void;
  applyEvent: (event: ApiEvent) => void;
  pushToast: (text: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
  setLiveMode: (mode: AppState["liveMode"]) => void;
  setSearch: (search: Partial<SearchState>) => void;
}

let toastId = 0;
let pulseTimer: ReturnType<typeof setTimeout> | undefined;

const GROUP_DRIVEN_STATUS = new Set<Group["status"]>(["requested", "accepted", "collected"]);

/** Member plots show their group's request/accept state (the API keeps them at "grouped"). */
function withGroupStatus(plots: PlotFeature[], groups: Group[]): PlotFeature[] {
  const byPlot = new Map<string, Group>();
  for (const group of groups) for (const id of group.plot_ids) byPlot.set(id, group);
  return plots.map((plot) => {
    const group = byPlot.get(plot.properties.id);
    if (!group || !GROUP_DRIVEN_STATUS.has(group.status) || plot.properties.status === group.status) return plot;
    return { ...plot, properties: { ...plot.properties, group_id: group.id, status: group.status as PlotFeature["properties"]["status"] } };
  });
}

function upsertGroup(groups: Group[], group: Group): Group[] {
  return groups.some(({ id }) => id === group.id)
    ? groups.map((item) => (item.id === group.id ? group : item))
    : [...groups, group];
}

export const useAppStore = create<AppState>((set, get) => ({
  persona: "buyer",
  view: "satellite",
  leftCollapsed: typeof window !== "undefined" && window.matchMedia("(max-width: 1099px)").matches,
  rightCollapsed: false,
  selectedId: null,
  selectedProvince: null,
  farmPlotId: null,

  national: null,
  tile: null,
  plots: [],
  groups: [],
  buyers: [],
  threads: [],
  messages: {},
  activeThreadId: null,
  unread: {},
  pulsePlotId: null,
  toasts: [],
  liveMode: "connecting",
  loadError: null,
  search: { open: false, radiusKm: 50, crop: "" },

  setPersona: (persona) => set({ persona }),
  setView: (view) => set({ view }),
  setLeftCollapsed: (leftCollapsed) => set({ leftCollapsed }),
  setRightCollapsed: (rightCollapsed) => set({ rightCollapsed }),
  select: (selectedId) => set((state) => ({
    selectedId,
    selectedProvince: selectedId && state.selectedProvince?.code === selectedId ? state.selectedProvince : null,
    search: selectedId ? { ...state.search, open: false } : state.search,
  })),
  setSelectedProvince: (selectedProvince) => set({ selectedProvince }),
  openFarmView: (farmPlotId) => set({ farmPlotId }),
  closeFarmView: () => set({ farmPlotId: null }),

  setBaseData: ({ national, tile, buyers }) => set({ national, tile, buyers }),
  setLiveData: (data) => set((state) => ({
    plots: withGroupStatus(data.plots ?? state.plots, data.groups ?? state.groups),
    groups: data.groups ?? state.groups,
    threads: data.threads ?? state.threads,
    activeThreadId: state.activeThreadId ?? data.threads?.[0]?.id ?? null,
  })),
  setMessages: (threadId, messages) => set((state) => ({ messages: { ...state.messages, [threadId]: messages } })),
  openThread: (activeThreadId) => set((state) => ({
    activeThreadId,
    unread: activeThreadId ? { ...state.unread, [activeThreadId]: 0 } : state.unread,
  })),

  applyEvent: (event) => {
    const state = get();
    if (event.type === "plot.listed") {
      const { plot } = event;
      const exists = state.plots.some(({ properties }) => properties.id === plot.properties.id);
      set({
        plots: exists
          ? state.plots.map((item) => (item.properties.id === plot.properties.id ? plot : item))
          : [...state.plots, plot],
        pulsePlotId: plot.properties.id,
      });
      if (pulseTimer) clearTimeout(pulseTimer);
      // Long enough to be seen on stage after the camera arrives.
      pulseTimer = setTimeout(() => set({ pulsePlotId: null }), 6000);
      const tonnes = plot.properties.est ? ` · ${fmtTonnes(plot.properties.est.tonnes.low, plot.properties.est.tonnes.high)}` : "";
      state.pushToast(`New listing · ${plot.properties.crop}${tonnes}`);
    } else if (event.type === "group.formed" || event.type === "group.updated") {
      const { group } = event;
      const previous = state.groups.find(({ id }) => id === group.id);
      let plots = state.plots;
      if (event.type === "group.formed" || !previous) {
        plots = plots.map((plot) => group.plot_ids.includes(plot.properties.id) && plot.properties.status !== "accepted"
          ? { ...plot, properties: { ...plot.properties, group_id: group.id, status: "grouped" } }
          : plot);
      }
      if (group.status === "requested" || group.status === "accepted" || group.status === "collected") {
        const status = group.status;
        plots = plots.map((plot) => group.plot_ids.includes(plot.properties.id)
          ? { ...plot, properties: { ...plot.properties, group_id: group.id, status } }
          : plot);
      }
      set({ groups: upsertGroup(state.groups, group), plots });
      if (event.type === "group.formed") {
        state.pushToast(`Pickup group ${group.name} formed · ${group.plot_ids.length} farms`);
        if (!state.selectedId && !state.selectedProvince) set({ selectedId: group.id });
      } else if (group.status === "accepted" && previous?.status !== "accepted") {
        state.pushToast(`${group.name} accepted by all farmers`, "leaf");
      }
    } else if (event.type === "request.created") {
      const group = state.groups.find(({ id }) => id === event.group_id);
      if (group) {
        set({
          groups: upsertGroup(state.groups, {
            ...group,
            status: group.status === "forming" ? "requested" : group.status,
            requests: [...group.requests.filter(({ id }) => id !== event.request.id), event.request],
          }),
        });
      }
      if (isFarmerPersona(state.persona)) state.pushToast(`Buyer request for ${group?.name ?? "your pickup group"}`);
    } else if (event.type === "request.answered") {
      const group = state.groups.find(({ id }) => id === event.request.group_id);
      if (group) {
        set({
          groups: upsertGroup(state.groups, {
            ...group,
            requests: group.requests.map((request) => (request.id === event.request.id ? event.request : request)),
          }),
        });
      }
    } else if (event.type === "message.created") {
      const { message } = event;
      const current = state.messages[message.thread_id] ?? [];
      if (current.some(({ id }) => id === message.id)) return;
      const knownThread = state.threads.some(({ id }) => id === message.thread_id);
      set({
        messages: { ...state.messages, [message.thread_id]: [...current, message] },
        threads: state.threads.map((thread) => thread.id === message.thread_id
          ? { ...thread, last_message_at: message.created_at }
          : thread),
        unread: state.activeThreadId === message.thread_id
          ? state.unread
          : { ...state.unread, [message.thread_id]: (state.unread[message.thread_id] ?? 0) + 1 },
      });
      if (!knownThread) window.dispatchEvent(new Event("fangfah:threads-stale"));
    }
  },

  pushToast: (text, tone = "gold") => {
    const id = ++toastId;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, text, tone }] }));
    setTimeout(() => get().dismissToast(id), 4500);
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
  setLiveMode: (liveMode) => set({ liveMode }),
  setSearch: (search) => set((state) => ({
    search: { ...state.search, ...search },
    ...(search.open ? { selectedId: null, selectedProvince: null } : {}),
  })),
}));
