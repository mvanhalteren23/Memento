import { signOut } from "@/auth";
import { pageData } from "@/lib/page-data";
import { requireUser } from "@/lib/session";
import { SettingsClient } from "./settings-client";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();
  const { projects } = await pageData(user.id);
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
