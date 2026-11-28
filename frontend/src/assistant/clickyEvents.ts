import type { AssistantRequest } from "../api/types";

export type ClickyTarget = AssistantRequest["target"];
export interface ClickyOpenDetail { target: ClickyTarget | null; at: { x: number; y: number } | null }

const EVENT = "fangfah:clicky";

/** Open Clicky on a target (right-click) or as the free ask bar (target null). */
export function openClicky(
  target: { kind: string; id: string; label: string } | null,
  at: { x: number; y: number } | null = null,
) {
  const kinds: ClickyTarget["kind"][] = ["plot", "group", "province", "card", "message", "farm_view"];
  const normalized = target
    ? { ...target, kind: (kinds as string[]).includes(target.kind) ? (target.kind as ClickyTarget["kind"]) : "card" }
    : null;
  window.dispatchEvent(new CustomEvent<ClickyOpenDetail>(EVENT, { detail: { target: normalized, at } }));
}

export function onClickyOpen(handler: (detail: ClickyOpenDetail) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<ClickyOpenDetail>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
