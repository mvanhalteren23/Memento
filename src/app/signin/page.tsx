import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { currentUser } from "@/lib/session";

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await currentUser()) redirect("/");
  const { error } = await searchParams;
  return (
    <main style={{ paddingTop: "20vh", textAlign: "center" }}>
      <h1 style={{ fontSize: 34 }}>Memento</h1>
      <p className="muted">Get it out of your head.</p>
      {error && <p className="banner">That Google account isn’t on the list for this app.</p>}
      <form
        action={async () => {
          "use server";
          await signIn("google", { redirectTo: "/" });
        }}
      >
        <button className="btn primary" style={{ marginTop: 24, minWidth: 240 }}>
          Sign in with Google
        </button>
      </form>
    </main>
  );
}
