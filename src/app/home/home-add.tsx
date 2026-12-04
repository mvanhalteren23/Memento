"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { buzz, newClientId, submitCapture } from "@/components/api";
import { useToast } from "@/components/Toast";

export function HomeAdd() {
  const [text, setText] = useState("");
  const router = useRouter();
  const toast = useToast();
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const r = await submitCapture({ clientId: newClientId(), text: text.trim(), source: "phone", shared: true, capturedAt: new Date().toISOString() });
    buzz(30);
    toast(r === "sent" ? "Added to Home" : "Saved offline");
    setText("");
    router.refresh();
  }
  return (
    <form className="search" onSubmit={add} style={{ marginBottom: 16 }}>
      <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add to the Home list" enterKeyHint="done" />
      <button className="btn primary">Add</button>
    </form>
  );
}
