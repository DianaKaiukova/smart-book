"use client";

import { Bot, Check, Send, Sparkles, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { SpinLoader } from "@/components/ui/spin-loader";
import type { AssistantResponse, ChatMessage, PendingAction } from "@/lib/assistant/types";
import { cn } from "@/lib/cn";

// Minimal, safe Markdown: **bold**, `code`, and "- " bullet lists.
function renderInline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`"))
      return <code key={i} className="rounded bg-black/5 px-1 text-[0.85em]">{part.slice(1, -1)}</code>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function MessageContent({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (!bullets.length) return;
    const items = bullets;
    blocks.push(
      <ul key={`ul-${blocks.length}`} className="ml-4 list-disc space-y-0.5">
        {items.map((b, i) => (
          <li key={i}>{renderInline(b)}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };
  for (const line of text.split("\n")) {
    const bullet = line.match(/^\s*[-*•]\s+(.*)/);
    if (bullet) bullets.push(bullet[1]);
    else {
      flush();
      if (line.trim()) blocks.push(<p key={`p-${blocks.length}`}>{renderInline(line)}</p>);
    }
  }
  flush();
  return <div className="flex flex-col gap-1.5">{blocks}</div>;
}

const ROOM_RE = /\bN\.\d+\.\d+[a-z]?\b/g;
/** Room ids mentioned in a reply, for one-tap "Book …" chips. */
function roomChips(text: string): string[] {
  return [...new Set(text.match(ROOM_RE) ?? [])].slice(0, 4);
}

const STORAGE_KEY = "smartbook.assistant.history";
const SUGGESTIONS = [
  "Find me a quiet room for 2 people now",
  "Is there anything free near N.1.42?",
  "Why is N.0.15 marked as ghost?",
  "What are my bookings?",
];

type Entry = ChatMessage & { pending?: PendingAction; error?: boolean };

function loadHistory(): Entry[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Entry[]) : [];
  } catch {
    return [];
  }
}

async function callAssistant(body: object): Promise<AssistantResponse> {
  try {
    const response = await fetch("/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
    return (await response.json()) as AssistantResponse;
  } catch {
    return { ok: false, error: "Network error — try again." };
  }
}

export function ChatPanel({ className, onClose }: { className?: string; onClose?: () => void }) {
  const router = useRouter();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Thinking…");
  const scrollRef = useRef<HTMLDivElement>(null);
  const loaded = useRef(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from sessionStorage once on mount
    setEntries(loadHistory());
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (loaded.current) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-40)));
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [entries]);

  const history = (list: Entry[]): ChatMessage[] =>
    list.filter((e) => !e.error).map(({ role, content }) => ({ role, content }));

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    const next = [...entries.map((e) => ({ ...e, pending: undefined })), { role: "user" as const, content }];
    setEntries(next);
    setInput("");
    setBusy(true);
    setStatus("Thinking…");
    const fail = (message: string) =>
      setEntries((all) => [...all, { role: "assistant", content: message, error: true }]);
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history(next), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      });
      if (!response.ok || !response.body) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        fail(body?.error ?? "Something went wrong — try again.");
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          let event: { type?: string; text?: string; reply?: string; pendingAction?: PendingAction; error?: string };
          try {
            event = JSON.parse(line);
          } catch {
            continue;
          }
          if (event.type === "status" && event.text) setStatus(event.text);
          else if (event.type === "result")
            setEntries((all) => [...all, { role: "assistant", content: event.reply ?? "", pending: event.pendingAction }]);
          else if (event.type === "error") fail(event.error ?? "Something went wrong — try again.");
        }
      }
    } catch {
      fail("Network error — try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resolve(index: number, action: PendingAction, confirmed: boolean) {
    setEntries((all) => all.map((e, i) => (i === index ? { ...e, pending: undefined } : e)));
    if (!confirmed) {
      setEntries((all) => [...all, { role: "assistant", content: "Okay, I didn't do it." }]);
      return;
    }
    setBusy(true);
    const result = await callAssistant({ confirm: action });
    setBusy(false);
    setEntries((all) => [
      ...all,
      result.ok ? { role: "assistant", content: result.reply } : { role: "assistant", content: result.error, error: true },
    ]);
    if (result.ok && result.changed) router.refresh();
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send(input);
  }

  return (
    <div className={cn("flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-white", className)}>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="flex size-7 items-center justify-center rounded-lg bg-accent text-white">
          <Bot className="size-4" aria-hidden />
        </span>
        <div className="flex-1">
          <p className="text-sm font-semibold text-ink">SmartBookBot</p>
          <p className="text-[11px] text-ink-muted">Asks before it books or cancels anything</p>
        </div>
        {entries.length > 0 ? (
          <button
            type="button"
            title="Clear conversation"
            onClick={() => setEntries([])}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle hover:text-ink-secondary"
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        ) : null}
        {onClose ? (
          <button type="button" title="Close" onClick={onClose} className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle">
            <X className="size-4" aria-hidden />
          </button>
        ) : null}
      </div>

      <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {entries.length === 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-ink-muted">Try asking:</p>
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void send(s)}
                className="rounded-xl border border-line px-3 py-2 text-left text-sm text-ink-secondary hover:border-accent hover:bg-accent-soft"
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}
        {entries.map((entry, index) => {
          const isAssistant = entry.role === "assistant";
          const chips =
            isAssistant && !entry.error && !entry.pending && index === entries.length - 1 ? roomChips(entry.content) : [];
          return (
            <div key={index} className={cn("flex flex-col gap-2", entry.role === "user" ? "items-end" : "items-start")}>
              <div
                className={cn(
                  "max-w-[85%] rounded-2xl px-3 py-2 text-sm",
                  entry.role === "user" && "whitespace-pre-wrap bg-accent text-white",
                  isAssistant && !entry.error && "bg-subtle text-ink",
                  entry.error && "border border-danger-soft bg-danger-soft text-danger",
                )}
              >
                {isAssistant && !entry.error ? <MessageContent text={entry.content} /> : entry.content}
              </div>
              {chips.length > 0 ? (
                <div className="flex max-w-[85%] flex-wrap gap-1.5">
                  {chips.map((roomId) => (
                    <button
                      key={roomId}
                      type="button"
                      disabled={busy}
                      onClick={() => void send(`Book ${roomId} for 60 minutes now`)}
                      className="rounded-full border border-accent/40 bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent-hover hover:bg-accent hover:text-white disabled:opacity-60"
                    >
                      Book {roomId}
                    </button>
                  ))}
                </div>
              ) : null}
              {entry.pending ? (
                <div className="flex max-w-[90%] flex-col gap-2 rounded-xl border border-warning-soft bg-warning-soft/70 p-3 text-sm">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-warning">
                    <Sparkles className="size-3.5" aria-hidden /> Confirm to continue
                  </p>
                  <p className="font-medium text-ink">{entry.pending.summary}</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void resolve(index, entry.pending!, true)}
                      className="flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-60"
                    >
                      <Check className="size-3.5" aria-hidden /> Confirm
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void resolve(index, entry.pending!, false)}
                      className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-canvas disabled:opacity-60"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
        {busy ? <SpinLoader size="sm" label={status} className="self-start text-ink-muted" /> : null}
      </div>

      <form onSubmit={onSubmit} className="flex gap-2 border-t border-line p-3">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask for a room…"
          maxLength={1000}
          className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-accent"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="flex size-9 items-center justify-center rounded-xl bg-accent text-white hover:bg-accent-hover disabled:opacity-50"
        >
          <Send className="size-4" aria-hidden />
          <span className="sr-only">Send</span>
        </button>
      </form>
    </div>
  );
}
