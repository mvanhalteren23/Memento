"use client";
import { useRouter } from "next/navigation";
import { api, buzz } from "./api";
import { useToast } from "./Toast";
import type { UIItem } from "./types";

type SetList = React.Dispatch<React.SetStateAction<UIItem[]>>;

/**
 * Done / Today / Drop for any list: the row goes at once, the toast offers Undo, and if the server
 * can't be reached the row comes back with a plain message instead of vanishing.
 */
export function useItemActions(setList: SetList) {
  const router = useRouter();
  const toast = useToast();

  function change(i: UIItem, message: string, send: () => Promise<unknown>, undo: Record<string, unknown> | null) {
    let at = 0;
    setList((l) => {
      at = Math.max(0, l.findIndex((x) => x.id === i.id));
      return l.filter((x) => x.id !== i.id);
    });
    const restore = () => setList((l) => (l.some((x) => x.id === i.id) ? l : [...l.slice(0, at), i, ...l.slice(at)]));
    const sent = send().then(
      () => {
        router.refresh();
        return true;
      },
      () => {
        restore();
        toast("That didn't go through. Try again in a moment.");
        return false;
      },
    );
    toast(
      message,
      undo
        ? {
            label: "Undo",
            run: async () => {
              restore();
              if (!(await sent)) return;
              try {
                await api(`/api/items/${i.id}`, { method: "PATCH", json: undo });
              } catch {
                toast("Couldn't undo that. Try again in a moment.");
              }
              router.refresh();
            },
          }
        : undefined,
    );
  }

  return {
    done(i: UIItem) {
      buzz(40);
      if (i.status === "done") return change(i, "Back in your inbox", () => api(`/api/items/${i.id}`, { method: "PATCH", json: { status: "inbox" } }), null);
      change(i, "Done", () => api(`/api/items/${i.id}/done`, { method: "POST" }), { status: i.status });
    },
    toToday(i: UIItem) {
      buzz(20);
      change(i, "Added to Today", () => api(`/api/items/${i.id}`, { method: "PATCH", json: { status: "today" } }), { status: "inbox" });
    },
    drop(i: UIItem) {
      buzz(20);
      change(i, "Dropped", () => api(`/api/items/${i.id}`, { method: "PATCH", json: { status: "dropped" } }), { status: i.status });
    },
  };
}
