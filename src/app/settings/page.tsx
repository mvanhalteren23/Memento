import { signOut } from "@/auth";
import { listDevices } from "@/lib/devices";
import { pageData } from "@/lib/page-data";
import { namesForPartner } from "@/lib/suggest/messages-ingest";
import { listPlaces } from "@/lib/places-db";
import { requireUser } from "@/lib/session";
import { SettingsClient } from "./settings-client";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();
  const [{ projects }, devices, partner, places] = await Promise.all([
    pageData(user.id),
    listDevices(user.id),
    user.role === "owner" ? namesForPartner(user) : Promise.resolve(null),
    listPlaces(user.id),
  ]);
  return (
    <main>
      <h1>Settings</h1>
      <SettingsClient
        user={{ name: user.name, email: user.email, todayDraftEnabled: user.todayDraftEnabled, todayDraftSize: user.todayDraftSize, remindersEnabled: user.remindersEnabled }}
        google={
          user.role === "owner"
            ? {
                emailSyncEnabled: user.emailSyncEnabled,
                calendarSyncEnabled: user.calendarSyncEnabled,
                emailSyncedAt: user.emailSyncedAt?.toISOString() ?? null,
                calendarSyncedAt: user.calendarSyncedAt?.toISOString() ?? null,
                outboxSyncedAt: user.outboxSyncedAt?.toISOString() ?? null,
              }
            : null
        }
        projects={projects}
        places={places}
        isOwner={user.role === "owner"}
        android={{
          devices: devices.map((d) => ({
            id: d.id,
            name: d.name,
            createdAt: d.createdAt.toISOString(),
            lastUsedAt: d.lastUsedAt?.toISOString() ?? null,
            revokedAt: d.revokedAt?.toISOString() ?? null,
          })),
          partnerNames: user.role === "owner" ? user.partnerContactNames : null,
          partnerDefault: partner?.label ?? null,
          messagesSyncedAt: user.messagesSyncedAt?.toISOString() ?? null,
        }}
      />
      <form
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/signin" });
        }}
      >
        <button className="btn ghost" style={{ marginTop: 32 }}>
          Sign out ({user.email})
        </button>
      </form>
    </main>
  );
}
