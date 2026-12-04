type Ev = { id: string; title: string; start: Date | string; end: Date | string; allDay: boolean; location: string | null };

const TZ = "America/Vancouver";
const t = (d: Date | string) => new Date(d).toLocaleTimeString("en-CA", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

/** Today's calendar, as a compact horizontal strip. */
export function EventStrip({ events, now }: { events: Ev[]; now: Date }) {
  if (!events.length) return null;
  return (
    <div className="events" aria-label="Today's calendar">
      {events.map((e) => (
        <div key={e.id} className={`event ${!e.allDay && new Date(e.end) < now ? "past" : ""}`} title={e.location ?? undefined}>
          <b>{e.allDay ? "All day" : t(e.start)}</b>
          {e.title}
        </div>
      ))}
    </div>
  );
}
