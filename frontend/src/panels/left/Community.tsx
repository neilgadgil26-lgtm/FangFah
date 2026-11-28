import { useEffect, useRef, useState } from "react";
import { apiPost } from "../../api/client";
import type { Message, Thread } from "../../api/types";
import { fmtRelative, fmtTime } from "../../lib/format";
import { personaAuthor, useAppStore } from "../../state/store";

const KIND_LABEL: Record<Thread["kind"], string> = {
  activity: "Activity",
  group: "Pickup group",
  requests: "Buyer requests",
};
const KIND_ORDER: Record<Thread["kind"], number> = { group: 0, requests: 1, activity: 2 };

function flyTo(id: string) {
  window.dispatchEvent(new CustomEvent("fangfah:fly-to", { detail: id }));
}

function MessageRow({ message, own }: { message: Message; own: boolean }) {
  const select = useAppStore((state) => state.select);
  const isSystem = message.author === "system" || message.kind !== "text";
  const ref = message.ref;
  const target = ref && (ref.kind === "plot" || ref.kind === "group") ? ref.id : null;
  const content = (
    <>
      <span className="message-text">{message.text}</span>
      <time dateTime={message.created_at}>{fmtTime(message.created_at)}</time>
    </>
  );
  if (isSystem) {
    return (
      <li className={`message is-system is-${message.kind}`}>
        {target ? (
          <button type="button" onClick={() => { select(target); flyTo(target); }} title={`Show ${target} on the map`}>{content}</button>
        ) : <div>{content}</div>}
      </li>
    );
  }
  return (
    <li className={`message is-text${own ? " is-own" : ""}`}>
      <span className="message-author">{message.author}</span>
      <div className="message-bubble">{content}</div>
    </li>
  );
}

function Composer({ threadId }: { threadId: string }) {
  const persona = useAppStore((state) => state.persona);
  const applyEvent = useAppStore((state) => state.applyEvent);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const send = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setError(null);
    try {
      const message = await apiPost<Message>(`/api/threads/${encodeURIComponent(threadId)}/messages`, {
        author: personaAuthor(persona),
        text: value,
      });
      setText("");
      // The SSE echo is de-duplicated by id, so adding it now is safe.
      applyEvent({ type: "message.created", message });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Message not sent.");
    } finally {
      setSending(false);
    }
  };

  return (
    <form className="composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <textarea
        value={text}
        rows={2}
        maxLength={2000}
        placeholder={`Message as ${personaAuthor(persona)}…`}
        aria-label="Message"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // Thai IME: Enter while composing confirms the candidate, it must not send.
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
          }
        }}
      />
      <button type="submit" disabled={sending || !text.trim()}>Send</button>
      {error && <p className="composer-error" role="alert">{error}</p>}
    </form>
  );
}

export function Community() {
  const threads = useAppStore((state) => state.threads);
  const messages = useAppStore((state) => state.messages);
  const activeThreadId = useAppStore((state) => state.activeThreadId);
  const openThread = useAppStore((state) => state.openThread);
  const unread = useAppStore((state) => state.unread);
  const persona = useAppStore((state) => state.persona);
  const liveMode = useAppStore((state) => state.liveMode);
  const listRef = useRef<HTMLOListElement>(null);

  const sorted = [...threads].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
    || (b.last_message_at ?? "").localeCompare(a.last_message_at ?? ""));
  const active = threads.find(({ id }) => id === activeThreadId) ?? sorted[0] ?? null;
  const activeMessages = active ? messages[active.id] ?? [] : [];
  const author = personaAuthor(persona);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [activeMessages.length, active?.id]);

  return (
    <aside className="community panel" aria-label="Community panel">
      <header className="community-header">
        <h2>Community</h2>
        <span className={`live-dot is-${liveMode}`} title={liveMode === "sse" ? "Live" : liveMode === "polling" ? "Reconnecting · polling" : "Connecting"}>
          {liveMode === "sse" ? "Live" : liveMode === "polling" ? "Polling" : "…"}
        </span>
      </header>
      {sorted.length === 0 ? (
        <p>Pickup groups, buyer requests, and activity will appear here.</p>
      ) : (
        <nav className="thread-list" aria-label="Threads">
          {sorted.map((thread) => {
            const count = unread[thread.id] ?? 0;
            return (
              <button
                key={thread.id}
                type="button"
                className="thread-row"
                aria-current={thread.id === active?.id}
                onClick={() => openThread(thread.id)}
              >
                <span className="thread-kind">{KIND_LABEL[thread.kind]}</span>
                <strong>{thread.title}</strong>
                <span className="thread-meta">
                  {thread.last_message_at ? fmtRelative(thread.last_message_at) : "No messages yet"}
                  {count > 0 && thread.id !== active?.id && <i className="unread-dot" aria-label={`${count} unread`}>{count}</i>}
                </span>
              </button>
            );
          })}
        </nav>
      )}
      {active && (
        <section className="thread" aria-label={`${active.title} thread`}>
          <header>
            <span className="eyebrow">{KIND_LABEL[active.kind]}</span>
            <h3>{active.title}</h3>
            {active.kind === "group" && active.ref_id && (
              <button type="button" className="link-button" onClick={() => { useAppStore.getState().select(active.ref_id); flyTo(active.ref_id!); }}>
                Show on map
              </button>
            )}
          </header>
          <ol className="message-list" ref={listRef}>
            {activeMessages.length === 0 && <li className="message is-empty">No messages yet. Listings, pickup groups and buyer requests post here automatically.</li>}
            {activeMessages.map((message) => (
              <MessageRow key={message.id} message={message} own={message.author === author} />
            ))}
          </ol>
          <Composer threadId={active.id} />
        </section>
      )}
    </aside>
  );
}
