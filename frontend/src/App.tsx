import { useEffect, useState } from "react";
import { advanceMockStep, apiPost, isMockMode } from "./api/client";
import { useLiveData } from "./api/live";
import { Clicky } from "./assistant/Clicky";
import { MapView } from "./map/MapView";
import { Toasts } from "./map/Toasts";
import { Community } from "./panels/left/Community";
import { Details } from "./panels/right/Details";
import { PERSONAS, useAppStore } from "./state/store";
import type { Persona } from "./state/store";

const P0_VIEWS = ["satellite", "map", "3d_energy"] as const;
const VIEW_LABELS = { satellite: "Satellite", map: "Map", "3d_energy": "3D" } as const;

export function App() {
  useLiveData();
  const [demoMode, setDemoMode] = useState(() => new URLSearchParams(window.location.search).get("demo") === "1");
  const [demoStep, setDemoStep] = useState(2);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const leftCollapsed = useAppStore((state) => state.leftCollapsed);
  const rightCollapsed = useAppStore((state) => state.rightCollapsed);
  const setLeftCollapsed = useAppStore((state) => state.setLeftCollapsed);
  const setRightCollapsed = useAppStore((state) => state.setRightCollapsed);
  const view = useAppStore((state) => state.view);
  const setView = useAppStore((state) => state.setView);
  const persona = useAppStore((state) => state.persona);
  const setPersona = useAppStore((state) => state.setPersona);
  const selectedId = useAppStore((state) => state.selectedId);
  const farmPlotId = useAppStore((state) => state.farmPlotId);
  const openFarmView = useAppStore((state) => state.openFarmView);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditing =
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if (isEditing || event.altKey || event.ctrlKey || event.metaKey) return;

      if (event.key === "Escape" && helpOpen) {
        setHelpOpen(false);
      } else if (event.code === "Space" && (isMockMode || demoMode)) {
        event.preventDefault();
        if (isMockMode) {
          setDemoStep(advanceMockStep(event.shiftKey ? -1 : 1));
          setDemoError(null);
        } else {
          const nextStep = Math.max(2, Math.min(6, demoStep + (event.shiftKey ? -1 : 1)));
          void apiPost<{ ok: boolean; step: number }>("/api/demo/step", { n: nextStep })
            .then(({ step }) => { setDemoStep(step); setDemoError(null); })
            .catch((error: unknown) => setDemoError(error instanceof Error ? error.message : "Demo step failed."));
        }
      } else if (event.key === "[") {
        event.preventDefault();
        setLeftCollapsed(!leftCollapsed);
      } else if (event.key === "]") {
        event.preventDefault();
        setRightCollapsed(!rightCollapsed);
      } else if (event.key.toLowerCase() === "v") {
        const currentIndex = P0_VIEWS.indexOf(view as (typeof P0_VIEWS)[number]);
        setView(P0_VIEWS[(currentIndex + 1) % P0_VIEWS.length] ?? "satellite");
      } else if (event.key.toLowerCase() === "f" && !farmPlotId && selectedId?.startsWith("NS-")) {
        event.preventDefault();
        openFarmView(selectedId);
      } else if (event.key.toLowerCase() === "d") {
        setDemoMode((current) => !current);
      } else if (event.key === "?") {
        event.preventDefault();
        setHelpOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [demoMode, demoStep, farmPlotId, helpOpen, leftCollapsed, openFarmView, rightCollapsed, selectedId, setLeftCollapsed, setRightCollapsed, setView, view]);

  const shellClasses = [
    "app-shell",
    demoMode && "demo-mode",
    leftCollapsed && "left-collapsed",
    rightCollapsed && "right-collapsed",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <main className={shellClasses}>
      <header className="topbar">
        <strong className="brand">
          <span className="sunset-brand-mark" aria-hidden="true" />
          <span>FangFah</span>
          <span lang="th">ฟางฟ้า</span>
        </strong>
        <span className="sample-badge">SAMPLE DATA</span>
        {demoMode && <span className="demo-badge" aria-live="polite">DEMO · STEP {demoStep}</span>}
        <nav className="view-switcher" aria-label="Map view">
          {P0_VIEWS.map((option) => (
            <button
              key={option}
              className="view-option"
              type="button"
              aria-pressed={view === option}
              title={`${VIEW_LABELS[option]} view`}
              onClick={() => setView(option)}
            >
              {VIEW_LABELS[option]}
            </button>
          ))}
        </nav>
        <label className="persona">
          <span>View as</span>
          <select value={persona} onChange={(event) => setPersona(event.target.value as Persona)} aria-label="View as persona">
            {PERSONAS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        <nav className="topbar-actions" aria-label="Panel controls">
          <button className="panel-toggle help-toggle" type="button" aria-label="Keyboard shortcuts" aria-expanded={helpOpen} title="Keyboard shortcuts (?)" onClick={() => setHelpOpen(!helpOpen)}>?</button>
          <button
            className="panel-toggle"
            type="button"
            aria-label={leftCollapsed ? "Open Community panel" : "Collapse Community panel"}
            aria-expanded={!leftCollapsed}
            title="Toggle Community panel ([)"
            onClick={() => setLeftCollapsed(!leftCollapsed)}
          >
            [
          </button>
          <button
            className="panel-toggle"
            type="button"
            aria-label={rightCollapsed ? "Open Details panel" : "Collapse Details panel"}
            aria-expanded={!rightCollapsed}
            title="Toggle Details panel (])"
            onClick={() => setRightCollapsed(!rightCollapsed)}
          >
            ]
          </button>
        </nav>
      </header>
      <Community />
      <MapView />
      <Details />
      <Clicky />
      <Toasts />
      {demoError && <div className="demo-error card" role="alert">{demoError}</div>}
      {helpOpen && (
        <div className="help-backdrop" onClick={() => setHelpOpen(false)}>
          <section className="help-dialog card" role="dialog" aria-modal="true" aria-labelledby="help-title" onClick={(event) => event.stopPropagation()}>
            <header><div><span className="eyebrow">Keyboard reference</span><h2 id="help-title">FangFah shortcuts</h2></div><button type="button" className="help-close" aria-label="Close shortcuts" onClick={() => setHelpOpen(false)}>×</button></header>
            <dl>
              <div><dt>Next demo beat</dt><dd><kbd>Space</kbd></dd></div>
              <div><dt>Previous demo beat</dt><dd><kbd>Shift</kbd> + <kbd>Space</kbd></dd></div>
              <div><dt>Camera · Thailand / province / tile</dt><dd><kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd></dd></div>
              <div><dt>Cycle map views</dt><dd><kbd>V</kbd></dd></div>
              <div><dt>Community / details panels</dt><dd><kbd>[</kbd> / <kbd>]</kbd></dd></div>
              <div><dt>Open farm view for selected plot</dt><dd><kbd>F</kbd></dd></div>
              <div><dt>Toggle demo chrome</dt><dd><kbd>D</kbd></dd></div>
              <div><dt>Replay camera intro</dt><dd><kbd>I</kbd></dd></div>
              <div><dt>Ask Clicky · or right-click a plot, group or province</dt><dd><kbd>/</kbd></dd></div>
              <div><dt>Close this help</dt><dd><kbd>?</kbd> / <kbd>Esc</kbd></dd></div>
            </dl>
          </section>
        </div>
      )}
    </main>
  );
}
