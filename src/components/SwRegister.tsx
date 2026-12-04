"use client";
import { useEffect } from "react";
import { flushQueue } from "./api";

/** Registers the service worker and flushes offline captures when the connection returns. */
export function SwRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    const flush = () => flushQueue().catch(() => {});
    flush();
    window.addEventListener("online", flush);
    const onVisible = () => document.visibilityState === "visible" && flush();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
