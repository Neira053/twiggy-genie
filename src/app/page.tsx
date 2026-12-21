// Placeholder until the Genie chat UI lands (Module 3).
export default function Home() {
  return (
    <main style={{ fontFamily: "system-ui", padding: 32, maxWidth: 640 }}>
      <h1>Twiggy Genie</h1>
      <p>Commerce API is up. MCP endpoint and the Genie chat are coming next.</p>
      <p>
        Get a test token: <code>POST /api/eval/token</code> with{" "}
        <code>{'{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'}</code>
      </p>
    </main>
  );
}
