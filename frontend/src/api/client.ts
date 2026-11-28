import fixtureData from "./fixtures/demo.json";
import type {
  ApiEvent,
  AppStateResponse,
  AssistantRequest,
  AssistantResponse,
  Buyer,
  BuyerRequest,
  Group,
  Hotspot,
  Message,
  NationalResponse,
  PlotFeature,
  PlotsResponse,
  SearchResults,
  Thread,
  Tile,
} from "./types";

interface DemoFixtures {
  national: NationalResponse;
  tile: Tile;
  plots: PlotsResponse;
  groups: Group[];
  group: Group;
  buyers: Buyer[];
  search: SearchResults;
  threads: Thread[];
  groupThread: Thread;
  messages: Message[];
  hotspots: Hotspot[];
  state: AppStateResponse;
  assistant: AssistantResponse;
  request: BuyerRequest;
  message: Message;
  tilePng: string;
  sample_distance_km: number;
}

type ListingInput = { plot_id: string; alias: string; harvest_declared?: string; crop?: string; rai?: number };
type RequestInput = { buyer_id: string; group_id: string; price_baht_per_t: number };
type AnswerInput = { plot_id: string; answer: "yes" | "no" };
type MessageInput = { author: string; text: string };
type PlanInput = Partial<NonNullable<Group["plan"]>>;
type StepInput = { n: number };
type MockEventListener = (event: ApiEvent) => void;

const fixtures = fixtureData as unknown as DemoFixtures;
const baseUrl = import.meta.env.VITE_API_BASE ?? "";
export const isMockMode = import.meta.env.VITE_USE_MOCKS !== "0";

const clone = <T>(value: T): T => structuredClone(value);
const listeners = new Set<MockEventListener>();
let plots: PlotsResponse["features"] = clone(fixtures.plots.features);
let groups: Group[] = clone(fixtures.groups);
let threads: Thread[] = clone(fixtures.threads);
let messages: Message[] = clone(fixtures.messages);
let requests: BuyerRequest[] = [];
let demoStep = 2;

const emit = (event: ApiEvent) => listeners.forEach((listener) => listener(event));

function findPlot(plotId: string): PlotFeature {
  const plot = plots.find(({ properties }) => properties.id === plotId);
  if (!plot) throw new Error(`Unknown plot ${plotId}`);
  return plot;
}

function addGroup() {
  if (groups.length) return groups[0];
  const group = clone(fixtures.group);
  groups = [group];
  plots = plots.map((feature) =>
    group.plot_ids.includes(feature.properties.id)
      ? { ...feature, properties: { ...feature.properties, group_id: group.id, status: "grouped" } }
      : feature,
  );
  if (!threads.some(({ id }) => id === fixtures.groupThread.id)) {
    threads = [...threads, clone(fixtures.groupThread)];
  }
  emit({ type: "group.formed", group: clone(group) });
  return group;
}

function createListing(input: ListingInput) {
  const plot = findPlot(input.plot_id);
  plot.properties = {
    ...plot.properties,
    status: "listed",
    owner_alias: input.alias,
    listed_at: new Date().toISOString(),
    harvest: {
      ...plot.properties.harvest,
      declared: input.harvest_declared ?? plot.properties.harvest.declared,
    },
  };
  emit({ type: "plot.listed", plot: clone(plot) });
  return clone(plot.properties);
}

function createRequest(input: RequestInput) {
  const request = clone(fixtures.request);
  request.id = `R-${String(requests.length + 1).padStart(3, "0")}`;
  request.buyer_id = input.buyer_id;
  request.group_id = input.group_id;
  request.price_baht_per_t = input.price_baht_per_t;
  requests = [...requests, request];
  groups = groups.map((group) =>
    group.id === request.group_id
      ? { ...group, status: "requested", requests: [...group.requests, request] }
      : group,
  );
  emit({ type: "request.created", request: clone(request), group_id: request.group_id });
  const group = groups.find(({ id }) => id === request.group_id);
  if (group) emit({ type: "group.updated", group: clone(group) });
  return clone(request);
}

function answerRequest(requestId: string, input: AnswerInput) {
  let answered: BuyerRequest | undefined;
  requests = requests.map((request) => {
    if (request.id !== requestId) return request;
    answered = {
      ...request,
      status: input.answer === "yes" ? "accepted" : "declined",
      answers: { ...request.answers, [input.plot_id]: input.answer },
    };
    return answered;
  });
  if (!answered) throw new Error(`Unknown request ${requestId}`);
  const request = answered;
  const allAccepted = Object.values(request.answers).every((answer) => answer === "yes");
  groups = groups.map((group) =>
    group.id === request.group_id
      ? { ...group, status: allAccepted ? "accepted" : group.status, requests: requests.filter((item) => item.group_id === group.id) }
      : group,
  );
  if (allAccepted) {
    plots = plots.map((feature) =>
      feature.properties.group_id === request.group_id
        ? { ...feature, properties: { ...feature.properties, status: "accepted" } }
        : feature,
    );
  }
  emit({ type: "request.answered", request: clone(request), plot_id: input.plot_id, answer: input.answer });
  const group = groups.find(({ id }) => id === request.group_id);
  if (group) emit({ type: "group.updated", group: clone(group) });
  return clone(request);
}

function createMessage(threadId: string, input: MessageInput) {
  const message: Message = {
    id: `M-${String(messages.length + 1).padStart(3, "0")}`,
    thread_id: threadId,
    author: input.author,
    kind: "text",
    text: input.text,
    created_at: new Date().toISOString(),
  };
  messages = [...messages, message];
  threads = threads.map((thread) =>
    thread.id === threadId ? { ...thread, last_message_at: message.created_at } : thread,
  );
  emit({ type: "message.created", message: clone(message) });
  return clone(message);
}

function resetMockState() {
  plots = clone(fixtures.plots.features);
  groups = clone(fixtures.groups);
  threads = clone(fixtures.threads);
  messages = clone(fixtures.messages);
  requests = [];
  demoStep = 2;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fangfah:demo-reset"));
}

function replayStep(step: number) {
  if (step >= 3) {
    const plot = findPlot("NS-014");
    if (plot.properties.status === "estimated") {
      createListing({ plot_id: plot.properties.id, alias: "Farmer A" });
    }
  }
  if (step >= 4) addGroup();
  if (step >= 5 && !requests.length) {
    const group = groups[0];
    const price = fixtures.buyers.find(({ id }) => id === "B-DEMO")?.price_baht_per_t.sugarcane;
    if (group && typeof price === "number") {
      createRequest({ buyer_id: "B-DEMO", group_id: group.id, price_baht_per_t: price });
    }
  }
  if (step >= 6) {
    const request = requests[0];
    if (request && request.answers["NS-014"] !== "yes") {
      answerRequest(request.id, { plot_id: "NS-014", answer: "yes" });
    }
  }
  demoStep = step;
  return demoStep;
}

export function advanceMockStep(direction: 1 | -1 = 1): number {
  if (direction < 0) {
    const target = Math.max(2, demoStep - 1);
    resetMockState();
    for (let step = 3; step <= target; step += 1) replayStep(step);
    return demoStep;
  }
  return replayStep(Math.min(6, Math.max(3, demoStep + 1)));
}

function mockGet<T>(path: string): T {
  const url = new URL(path, "http://fangfah.local");
  const pathname = url.pathname;
  let result: unknown;

  if (pathname === "/api/national") result = fixtures.national;
  else if (pathname === "/api/tile") result = fixtures.tile;
  else if (pathname === "/api/plots") result = { ...fixtures.plots, features: plots };
  else if (pathname === "/api/groups") result = groups;
  else if (pathname === "/api/buyers") result = fixtures.buyers;
  else if (pathname === "/api/search") {
    const currentGroups = groups.map((group) => ({ ...group, distance_km: fixtures.sample_distance_km }));
    const currentListings = plots
      .filter((feature) => feature.properties.status === "listed" && !feature.properties.group_id)
      .map(({ properties }) => ({ ...properties, distance_km: fixtures.sample_distance_km }));
    const crop = url.searchParams.get("crop");
    const radius = Number(url.searchParams.get("radius_km") ?? 50);
    const results: SearchResults = {
      groups: currentGroups.filter((group) => group.distance_km <= radius),
      listings: currentListings.filter((listing) =>
        listing.distance_km <= radius && (!crop || listing.crop === crop),
      ),
    };
    result = currentGroups.length || currentListings.length ? results : fixtures.search;
  } else if (pathname === "/api/threads") result = threads;
  else if (pathname.startsWith("/api/threads/") && pathname.endsWith("/messages")) {
    const threadId = pathname.split("/")[3];
    result = messages.filter((message) => message.thread_id === threadId);
  } else if (pathname === "/api/hotspots") result = fixtures.hotspots;
  else if (pathname === "/api/state") {
    result = {
      plots: plots.map(({ properties }) => ({ id: properties.id, status: properties.status })),
      groups,
      last_message_id: messages.at(-1)?.id ?? null,
    } satisfies AppStateResponse;
  } else if (pathname === "/seed/tile_s2.png") result = fixtures.tilePng;
  else throw new Error(`Mock fixture is not wired for GET ${pathname}`);

  return clone(result) as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  if (isMockMode) return mockGet<T>(path);
  const response = await fetch(`${baseUrl}${path}`);
  if (!response.ok) throw new Error(`API ${path}: ${response.status}`);
  return response.json() as Promise<T>;
}

export function apiAsset(path: string): string {
  return isMockMode ? mockGet<string>(path) : `${baseUrl}${path}`;
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  if (!isMockMode) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`API ${path}: ${response.status}`);
    return response.json() as Promise<T>;
  }

  const payload = body as Record<string, unknown>;
  if (path === "/api/listings") return createListing(payload as unknown as ListingInput) as T;
  if (path === "/api/requests") return createRequest(payload as unknown as RequestInput) as T;
  if (path === "/api/assistant") {
    if (!(body as AssistantRequest).question) throw new Error("Assistant question is required");
    return clone(fixtures.assistant) as T;
  }
  if (path === "/api/demo/step") {
    const target = (payload as unknown as StepInput).n;
    const step = replayStep(target);
    return { ok: true, step } as T;
  }
  if (path === "/api/demo/reset") {
    resetMockState();
    return { ok: true } as T;
  }
  const answerMatch = /^\/api\/requests\/([^/]+)\/answer$/.exec(path);
  if (answerMatch?.[1]) return answerRequest(answerMatch[1], payload as unknown as AnswerInput) as T;
  const messageMatch = /^\/api\/threads\/([^/]+)\/messages$/.exec(path);
  if (messageMatch?.[1]) return createMessage(messageMatch[1], payload as unknown as MessageInput) as T;
  throw new Error(`Mock fixture is not wired for POST ${path}`);
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  if (!isMockMode) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`API ${path}: ${response.status}`);
    return response.json() as Promise<T>;
  }

  const planMatch = /^\/api\/groups\/([^/]+)\/plan$/.exec(path);
  if (planMatch?.[1]) {
    const plan = body as PlanInput;
    groups = groups.map((group) =>
      group.id === planMatch[1]
        ? {
            ...group,
            plan: {
              date: plan.date ?? group.plan?.date ?? null,
              point: plan.point ?? group.plan?.point ?? null,
              baler: plan.baler ?? group.plan?.baler ?? "needed",
              answers: plan.answers ?? group.plan?.answers ?? {},
            },
          }
        : group,
    );
    const group = groups.find(({ id }) => id === planMatch[1]);
    if (!group) throw new Error(`Unknown group ${planMatch[1]}`);
    emit({ type: "group.updated", group: clone(group) });
    return clone(group) as T;
  }
  throw new Error(`Mock fixture is not wired for PUT ${path}`);
}

export function connectEvents(
  onEvent: MockEventListener,
  onStatus?: (status: "open" | "error") => void,
): () => void {
  if (isMockMode) {
    listeners.add(onEvent);
    onStatus?.("open");
    return () => listeners.delete(onEvent);
  }

  const source = new EventSource(`${baseUrl}/api/events`);
  source.onopen = () => onStatus?.("open");
  source.onerror = () => onStatus?.("error");
  const eventNames: ApiEvent["type"][] = [
    "plot.listed", "group.formed", "group.updated", "request.created", "request.answered", "message.created",
  ];
  for (const type of eventNames) {
    source.addEventListener(type, (event) => {
      onEvent({ type, ...JSON.parse((event as MessageEvent<string>).data) } as ApiEvent);
    });
  }
  return () => source.close();
}
