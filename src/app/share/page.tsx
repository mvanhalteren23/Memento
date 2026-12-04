import Link from "next/link";

export default async function Share({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  return (
    <main style={{ paddingTop: "20vh", textAlign: "center" }}>
      <h1>{status === "saved" ? "Saved to Inbox" : "Nothing to save"}</h1>
      <p className="muted">You can go back to what you were doing.</p>
      <Link className="btn" href="/inbox">
        Open Inbox
      </Link>
    </main>
  );
}
