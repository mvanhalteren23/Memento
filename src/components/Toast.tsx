"use client";
import { createContext, useCallback, useContext, useRef, useState } from "react";

export type ToastAction = { label: string; run: () => void };
type Show = (msg: string, action?: ToastAction) => void;

const Ctx = createContext<Show>(() => {});
export const useToast = () => useContext(Ctx);

/** One short message at a time. With an action (Undo) it stays long enough to reach for it. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [cur, setCur] = useState<{ msg: string; action?: ToastAction } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback<Show>((msg, action) => {
    if (timer.current) clearTimeout(timer.current);
    setCur({ msg, action });
    timer.current = setTimeout(() => setCur(null), action ? 7000 : 2500);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div role="status" aria-live="polite">
        {cur && (
          <div className="toast">
            <span>{cur.msg}</span>
            {cur.action && (
              <button
                onClick={() => {
                  const a = cur.action!;
                  setCur(null);
                  a.run();
                }}
              >
                {cur.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}
