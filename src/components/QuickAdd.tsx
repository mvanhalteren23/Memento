"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { buzz, newClientId, submitCapture } from "./api";
import { useToast } from "./Toast";

/** Half-typed text survives the app being closed or killed. */
const DRAFT_KEY = "memento.draft";

type Other = { id: string; name: string };

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: () => void;
  start: () => void;
  stop: () => void;
};

/** One text box, one tap away. No fields to decide; two optional toggles. */
export function QuickAdd({ others }: { others: Other[] }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [forId, setForId] = useState<string | null>(null);
  const [shared, setShared] = useState(false);
  const [listening, setListening] = useState(false);
  const [usedVoice, setUsedVoice] = useState(false);
  const recRef = useRef<SpeechRec | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const toast = useToast();
  const router = useRouter();
  const other = others[0];

  useEffect(() => {
    const openIt = () => setOpen(true);
    window.addEventListener("memento:quickadd", openIt);
    if (new URLSearchParams(location.search).get("add") === "1") {
      setOpen(true);
      history.replaceState(null, "", location.pathname);
    }
    try {
      setText((t) => t || (localStorage.getItem(DRAFT_KEY) ?? ""));
    } catch {}
    return () => window.removeEventListener("memento:quickadd", openIt);
  }, []);
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);

  const draftLoaded = useRef(false);
  useEffect(() => {
    if (!draftLoaded.current) {
      draftLoaded.current = true; // first run: the saved draft is being put back
      return;
    }
    try {
      if (text) localStorage.setItem(DRAFT_KEY, text);
      else localStorage.removeItem(DRAFT_KEY);
    } catch {}
  }, [text]);

  const speechSupported =
    typeof window !== "undefined" && !!((window as unknown as Record<string, unknown>).SpeechRecognition || (window as unknown as Record<string, unknown>).webkitSpeechRecognition);

  function toggleMic() {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const W = window as unknown as Record<string, new () => SpeechRec>;
    const Rec = W.SpeechRecognition || W.webkitSpeechRecognition;
    if (!Rec) return;
    const rec = new Rec();
    rec.lang = "en-CA";
    rec.interimResults = true;
    rec.continuous = true;
    const base = text ? text.trimEnd() + " " : "";
    rec.onresult = (e) => {
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
      setText(base + said);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setUsedVoice(true);
    setListening(true);
    buzz(15);
    rec.start();
  }

  async function save() {
    const t = text.trim();
    if (!t) return;
    if (recRef.current) {
      recRef.current.onresult = () => {}; // late words must not refill the box
      recRef.current.stop();
    }
    // Queued on the phone first, so the box can close right away; sending happens behind it.
    const sending = submitCapture({
      clientId: newClientId(),
      text: t,
      source: usedVoice ? "voice" : "phone",
      forUserId: forId,
      shared,
      capturedAt: new Date().toISOString(),
    });
    buzz(40);
    toast(forId && other ? `Sent to ${other.name}` : "Got it");
    setText("");
    setForId(null);
    setShared(false);
    setUsedVoice(false);
    setOpen(false);
    if ((await sending) === "queued") toast("Saved on this phone, will sync");
    router.refresh();
    // The tidy-up (title, times, place) lands a few seconds later.
    setTimeout(() => router.refresh(), 5000);
  }

  return (
    <>
      <button className="qa-fab" aria-label="Quick add" onClick={() => setOpen(true)}>
        +
      </button>
      {open && (
        <>
          <div className="sheet-back" onClick={() => setOpen(false)} />
          <div className="sheet" role="dialog" aria-label="Quick add">
            <textarea
              ref={inputRef}
              className="qa-text"
              value={text}
              placeholder="What's on your mind?"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
              }}
              enterKeyHint="done"
            />
            <div className="qa-actions">
              {speechSupported && (
                <button className={`btn mic ${listening ? "live" : ""}`} onClick={toggleMic} aria-label={listening ? "Stop listening" : "Speak"}>
                  {listening ? "■" : "🎙"}
                </button>
              )}
              {other && (
                <button className={`toggle ${forId ? "on" : ""}`} onClick={() => setForId(forId ? null : other.id)} aria-pressed={!!forId}>
                  For {other.name}
                </button>
              )}
              <button className={`toggle ${shared ? "on" : ""}`} onClick={() => setShared(!shared)} aria-pressed={shared}>
                Home list
              </button>
              <button className="btn primary send" onClick={save} disabled={!text.trim()}>
                Save
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
