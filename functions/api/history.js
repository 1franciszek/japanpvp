async function isAdmin(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\s*)jp_session=([^;]+)/);
  if (!match) return false;

  let token;
  try {
    token = decodeURIComponent(match[1]);
  } catch {
    return false;
  }

  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );

  const hash = Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");

  const session = await env.DB.prepare(
    "SELECT expires_at FROM admin_sessions WHERE token_hash = ?"
  ).bind(hash).first();

  return !!session &&
    session.expires_at > Math.floor(Date.now() / 1000);
}

async function authorize(request, env) {
  return request.headers.get("Origin") === new URL(request.url).origin &&
    isAdmin(request, env);
}

function response(data, status = 200) {
  return Response.json(data, { status });
}

export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const playerId = Number(url.searchParams.get("player_id"));

    if (!Number.isInteger(playerId) || playerId < 1) {
      return response({ error: "Invalid player ID" }, 400);
    }

    const result = await env.DB.prepare(
      `SELECT id, player_id, list_type, mode,
              old_tier, new_tier, tested_at, note
       FROM test_history
       WHERE player_id = ?
       ORDER BY tested_at DESC, id DESC`
    ).bind(playerId).all();

    return response({
      success: true,
      history: result.results
    });
  } catch {
    return response({ error: "Could not load history" }, 500);
  }
}

export async function onRequestPatch({ request, env }) {
  try {
    if (!(await authorize(request, env))) {
      return response({ error: "Unauthorized" }, 401);
    }

    const body = await request.json();
    const id = Number(body.id);

    if (!Number.isInteger(id) || id < 1) {
      return response({ error: "Invalid history ID" }, 400);
    }

    const entry = await env.DB.prepare(
      "SELECT id FROM test_history WHERE id = ?"
    ).bind(id).first();

    if (!entry) {
      return response({ error: "History entry not found" }, 404);
    }

    if (body.note !== undefined && (
      typeof body.note !== "string" || body.note.length > 1000
    )) {
      return response({ error: "Invalid note" }, 400);
    }

    if (body.tested_at !== undefined && (
      typeof body.tested_at !== "string" ||
      !/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}:\d{2})?$/.test(body.tested_at)
    )) {
      return response({ error: "Invalid date" }, 400);
    }

    await env.DB.prepare(
      `UPDATE test_history
       SET note = COALESCE(?, note),
           tested_at = COALESCE(?, tested_at)
       WHERE id = ?`
    ).bind(
      body.note === undefined ? null : body.note,
      body.tested_at === undefined ? null : body.tested_at,
      id
    ).run();

    return response({ success: true });
  } catch {
    return response({ error: "Could not update history" }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  try {
    if (!(await authorize(request, env))) {
      return response({ error: "Unauthorized" }, 401);
    }

    const body = await request.json();
    const id = Number(body.id);

    if (!Number.isInteger(id) || id < 1) {
      return response({ error: "Invalid history ID" }, 400);
    }

    await env.DB.prepare(
      "DELETE FROM test_history WHERE id = ?"
    ).bind(id).run();

    return response({ success: true });
  } catch {
    return response({ error: "Could not delete history" }, 500);
  }
}
