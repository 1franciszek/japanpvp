
export async function onRequestPost({ request, env }) {
  try {
    const { password } = await request.json();

    if (!password || password !== env.ADMIN_PASSWORD) {
      return Response.json(
        { success: false, error: "Nieprawidłowe hasło" },
        { status: 401 }
      );
    }

    const token = crypto.randomUUID() + crypto.randomUUID();

    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)"
    ).run();

    const tokenHash = await hashToken(token);
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;

    await env.DB.prepare(
      "INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, ?)"
    ).bind(tokenHash, expiresAt).run();

    return new Response(
      JSON.stringify({ success: true }),
      {
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie": `jp_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=3600`
        }
      }
    );
  } catch {
    return Response.json(
      { success: false, error: "Błąd serwera" },
      { status: 500 }
    );
  }
}

async function hashToken(token) {
  const data = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}
