
export async function onRequestPost({ request, env }) {
  try {
    const cookie = request.headers.get("Cookie") || "";
    const match = cookie.match(/(?:^|;\s*)jp_session=([^;]+)/);

    if (match) {
      const token = decodeURIComponent(match[1]);
      const data = new TextEncoder().encode(token);
      const digest = await crypto.subtle.digest("SHA-256", data);

      const hash = Array.from(new Uint8Array(digest))
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");

      await env.DB.prepare(
        "DELETE FROM admin_sessions WHERE token_hash = ?"
      ).bind(hash).run();
    }

    return new Response(
      JSON.stringify({ success: true }),
      {
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie": "jp_session=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0"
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
