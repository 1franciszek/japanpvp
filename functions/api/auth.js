
export async function onRequestGet({ request, env }) {
  try {
    const cookie = request.headers.get("Cookie") || "";
    const match = cookie.match(/(?:^|;\s*)jp_session=([^;]+)/);

    if (!match) {
      return Response.json({ authenticated: false }, { status: 401 });
    }

    const token = decodeURIComponent(match[1]);
    const data = new TextEncoder().encode(token);
    const digest = await crypto.subtle.digest("SHA-256", data);

    const hash = Array.from(new Uint8Array(digest))
      .map(b => b.toString(16).padStart(2, "0"))
      .join("");

    const session = await env.DB.prepare(
      "SELECT expires_at FROM admin_sessions WHERE token_hash = ?"
    ).bind(hash).first();

    if (!session || session.expires_at <= Math.floor(Date.now() / 1000)) {
      return Response.json({ authenticated: false }, { status: 401 });
    }

    return Response.json({ authenticated: true });
  } catch {
    return Response.json({ authenticated: false }, { status: 500 });
  }
}
