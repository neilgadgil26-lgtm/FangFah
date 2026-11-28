import { useEffect, useRef, useState } from "react";
import { apiPost } from "../api/client";
import type { AssistantRequest, AssistantResponse } from "../api/types";
import { useAppStore } from "../state/store";
import { onClickyOpen } from "./clickyEvents";
import type { ClickyTarget } from "./clickyEvents";

const FIRST_QUESTION = "What is this and what does it mean for me?";
const SUGGESTIONS: Record<string, string[]> = {
  plot: ["How is this estimate calculated?", "Why pool with neighbours?"],
  group: ["Why does pooling make collection pay?", "What happens after a buyer request?"],
  province: ["Where do these numbers come from?", "Why is only Nakhon Sawan detailed?"],
  card: ["Where does this data come from?", "What should I do next?"],
};

interface Turn { role: "user" | "assistant"; text: string }

/** Copy without bulky geometry/series fields so the context stays under the 8 kB limit. */
function omit<T extends object>(value: T, key: keyof T): Record<string, unknown> {
  const copy = { ...value } as Record<string, unknown>;
  delete copy[key as string];
  return copy;
}

function selectionContext(): Record<string, unknown> {
  const state = useAppStore.getState();
  const id = state.selectedId;
  const plot = state.plots.find(({ properties }) => properties.id === id)?.properties;
  if (plot) return { plot: omit(plot, "ndvi_series") };
  const group = state.groups.find((item) => item.id === id);
  if (group) return { group: omit(group, "hull") };
  if (state.selectedProvince) return { province: state.selectedProvince };
  return {};
}

function targetContext(target: ClickyTarget | null): Record<string, unknown> {
  if (!target) return {};
  const state = useAppStore.getState();
  if (target.kind === "plot") {
    const plot = state.plots.find(({ properties }) => properties.id === target.id)?.properties;
    if (plot) return { target_plot: omit(plot, "ndvi_series") };
  }
  if (target.kind === "group") {
    const group = state.groups.find((item) => item.id === target.id);
    if (group) return { target_group: omit(group, "hull") };
  }
  if (target.kind === "province") {
    const province = state.national?.features.find(({ properties }) => properties.code === target.id)?.properties;
    if (province) return { target_province: province };
  }
  const buyer = state.buyers.find(({ id }) => id === target.id);
  return buyer ? { target_buyer: buyer } : {};
}

export function Clicky() {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<ClickyTarget | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);

  const ask = async (question: string, forTarget: ClickyTarget | null, history: Turn[]) => {
    const state = useAppStore.getState();
    const id = ++requestId.current;
    setBusy(true);
    setError(null);
    setTurns([...history, { role: "user", text: question }]);
    const payload: AssistantRequest = {
      question: question.slice(0, 500),
      mode: forTarget ? "click" : "ask",
      target: forTarget ?? { kind: "card", id: "app", label: "FangFah map" },
      context: {
        level: state.selectedProvince ? "province" : state.plots.length ? "tile" : "thailand",
        view: state.view,
        persona: state.persona,
        selection: { ...selectionContext(), ...targetContext(forTarget) },
        farm_view: null,
        visible_text: (document.querySelector(".details")?.textContent ?? "").replace(/\s+/g, " ").slice(0, 2000),
      },
      image: null,
      history: history.slice(-6),
    };
    try {
      const response = await apiPost<AssistantResponse>("/api/assistant", payload);
      if (id !== requestId.current) return;
      setTurns((current) => [...current, { role: "assistant", text: response.answer }]);
    } catch (caught) {
      if (id !== requestId.current) return;
      const message = caught instanceof Error ? caught.message : "";
      setError(/: 503$/.test(message)
        ? "Clicky is offline: the AI service is not available on the backend right now."
        : /: 429$/.test(message)
          ? "Clicky is answering too many questions; try again in a minute."
          : "Clicky could not answer. Try again.");
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  };

  useEffect(() => onClickyOpen(({ target: nextTarget, at: nextAt }) => {
    setOpen(true);
    setTarget(nextTarget);
    setAt(nextAt);
    setDraft("");
    setTurns([]);
    if (nextTarget) void ask(FIRST_QUESTION, nextTarget, []);
    else window.setTimeout(() => inputRef.current?.focus(), 0);
  }), []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const editing = event.target instanceof HTMLElement
        && (event.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName));
      if (event.key === "Escape" && open) {
        setOpen(false);
        requestId.current += 1;
      } else if (event.key === "/" && !editing && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        setOpen(true);
        setTarget(null);
        setAt(null);
        setTurns([]);
        window.setTimeout(() => inputRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  if (!open) {
    return (
      <button type="button" className="clicky-bar is-idle" onClick={() => { setOpen(true); setTarget(null); setAt(null); window.setTimeout(() => inputRef.current?.focus(), 0); }}>
        <span className="clicky-mark" aria-hidden="true">✦</span> Ask Clicky <kbd>/</kbd> · right-click anything
      </button>
    );
  }

  const style = at
    ? { left: Math.min(at.x + 8, window.innerWidth - 360), top: Math.min(at.y + 8, window.innerHeight - 380) }
    : undefined;
  const submit = () => {
    const question = draft.trim();
    if (!question || busy) return;
    setDraft("");
    void ask(question, target, turns);
  };

  return (
    <section className={`clicky popover${at ? " is-anchored" : ""}`} style={style} role="dialog" aria-label="Clicky assistant">
      <header>
        <span className="clicky-chip">{target ? target.label : "Ask about FangFah"}</span>
        <button type="button" className="clicky-close" aria-label="Close Clicky" onClick={() => { setOpen(false); requestId.current += 1; }}>×</button>
      </header>
      <div className="clicky-turns" aria-live="polite">
        {turns.map((turn, index) => (
          <p key={index} className={`clicky-turn is-${turn.role}`}>{turn.text}</p>
        ))}
        {busy && <p className="clicky-turn is-assistant is-busy">Thinking…</p>}
        {error && <p className="clicky-turn is-error">{error}</p>}
      </div>
      {target && !busy && (
        <div className="clicky-suggestions">
          {(SUGGESTIONS[target.kind] ?? SUGGESTIONS.card ?? []).map((suggestion) => (
            <button key={suggestion} type="button" onClick={() => void ask(suggestion, target, turns)}>{suggestion}</button>
          ))}
        </div>
      )}
      <form className="clicky-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <input
          ref={inputRef}
          value={draft}
          maxLength={500}
          placeholder={target ? "Ask a follow-up…" : "Ask about plots, pooling, buyers…"}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" disabled={busy || !draft.trim()}>Ask</button>
      </form>
    </section>
  );
}
