export default function Home() {
  return (
    <main style={{ padding: "2rem", fontFamily: "sans-serif" }}>
      <h1>Inngest Trial</h1>
      <p>
        Inngest Dev Server:{" "}
        <a href="http://localhost:8288" target="_blank" rel="noreferrer">
          http://localhost:8288
        </a>
      </p>
      <p>Events are triggered via GitHub webhooks (issue creation).</p>
      <p>Trigger event: <code>github/issue.opened</code></p>
    </main>
  );
}
