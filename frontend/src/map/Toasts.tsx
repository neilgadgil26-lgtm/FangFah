import { useAppStore } from "../state/store";

export function Toasts() {
  const toasts = useAppStore((state) => state.toasts);
  const dismissToast = useAppStore((state) => state.dismissToast);
  if (toasts.length === 0) return null;
  return (
    <ol className="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <li key={toast.id} className={`toast is-${toast.tone}`}>
          <span>{toast.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => dismissToast(toast.id)}>×</button>
        </li>
      ))}
    </ol>
  );
}
