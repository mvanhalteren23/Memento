/** Shown at once while a screen loads (the free database can take a moment to wake up). */
export default function Loading() {
  return (
    <main aria-busy="true" aria-label="Loading">
      <div className="list" style={{ marginTop: 48 }}>
        <div className="skel big" />
        <div className="skel" />
        <div className="skel" />
        <div className="skel" />
      </div>
    </main>
  );
}
