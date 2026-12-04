
const MODES = {
  main: [
    "Sword", "Axe", "UHC", "Mace", "Neth OP",
    "D Pot", "SMP", "Vanilla", "Spear-Mace"
  ],
  sub: [
    "Cart", "Legacy DSMP", "DSMP", "Money SMP",
    "Creeper", "Bow", "Trident", "D Vanilla",
    "OG Vanilla", "Speed"
  ]
};

const TIERS = [
  "HT1", "LT1", "HT2", "LT2", "HT3", "LT3",
  "HT4", "LT4", "HT5", "LT5"
];

async function isAdmin(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\s*)jp_session=([^;]+)/);

  if (!match) return false;

  const token = decodeURIComponent(match[1]);
  const data = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", data);

  const hash = Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");

  const session = await env.DB.prepare(
    "SELECT expires_at FROM admin_sessions WHERE token_hash = ?"
  ).bind(hash).first();

  return !!session &&
    session.expires_at > Math.floor(Date.now() / 1000);
}

function validateTiers(tiers) {
  if (!Array.isArray(tiers)) return false;

  return tiers.every(t =>
    MODES[t.list_type]?.includes(t.mode) &&
    TIERS.includes(t.tier)
  );
}

function response(data, status = 200) {
  return Response.json(data, { status });
}

async function authorize(request, env) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    return false;
  }

  return isAdmin(request, env);
}

export async function onRequestPost({ request, env }) {
  try {
    if (!(await authorize(request, env))) {
      return response({ error: "Unauthorized" }, 401);
    }

    const body = await request.json();
    const name = body.minecraft_name?.trim();
    const skin = body.skin_name?.trim() || null;
    const tiers = body.tiers || [];

    if (!/^[A-Za-z0-9_]{3,16}$/.test(name || "")) {
      return response({ error: "Invalid Minecraft nickname" }, 400);
    }

    if (!validateTiers(tiers)) {
      return response({ error: "Invalid tiers" }, 400);
    }

    const result = await env.DB.prepare(
      "INSERT INTO players (minecraft_name, skin_name) VALUES (?, ?)"
    ).bind(name, skin).run();

    const id = result.meta.last_row_id;

    const statements = tiers.map(t =>
      env.DB.prepare(
        `INSERT INTO tiers (player_id, list_type, mode, tier)
         VALUES (?, ?, ?, ?)`
      ).bind(id, t.list_type, t.mode, t.tier)
    );

    if (statements.length) {
      await env.DB.batch(statements);
    }

    return response({ success: true, player_id: id }, 201);
  } catch {
    return response({ error: "Could not create player" }, 500);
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
      return response({ error: "Invalid player ID" }, 400);
    }

    const player = await env.DB.prepare(
      "SELECT * FROM players WHERE id = ?"
    ).bind(id).first();

    if (!player) return response({ error: "Player not found" }, 404);

    const name = body.minecraft_name === undefined
      ? player.minecraft_name
      : body.minecraft_name.trim();

    const skin = body.skin_name === undefined
      ? player.skin_name
      : (body.skin_name?.trim() || null);

    if (!/^[A-Za-z0-9_]{3,16}$/.test(name || "")) {
      return response({ error: "Invalid nickname" }, 400);
    }

    const statements = [
      env.DB.prepare(
        "UPDATE players SET minecraft_name = ?, skin_name = ? WHERE id = ?"
      ).bind(name, skin, id)
    ];

    if (body.tiers !== undefined) {
      if (!validateTiers(body.tiers)) {
        return response({ error: "Invalid tiers" }, 400);
      }

      for (const t of body.tiers) {
        const old = await env.DB.prepare(
          "SELECT tier FROM tiers WHERE player_id = ? AND list_type = ? AND mode = ?"
        ).bind(id, t.list_type, t.mode).first();

        if (old?.tier !== t.tier) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO test_history
               (player_id, list_type, mode, old_tier, new_tier)
               VALUES (?, ?, ?, ?, ?)`
            ).bind(id, t.list_type, t.mode, old?.tier || null, t.tier)
          );

          statements.push(
            env.DB.prepare(
              `INSERT INTO tiers (player_id, list_type, mode, tier)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(player_id, list_type, mode)
               DO UPDATE SET tier = excluded.tier,
               updated_at = CURRENT_TIMESTAMP`
            ).bind(id, t.list_type, t.mode, t.tier)
          );
        }
      }
    }

    await env.DB.batch(statements);

    return response({ success: true });
  } catch {
    return response({ error: "Could not update player" }, 500);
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
      return response({ error: "Invalid player ID" }, 400);
    }

    await env.DB.prepare(
      "DELETE FROM players WHERE id = ?"
    ).bind(id).run();

    return response({ success: true });
  } catch {
    return response({ error: "Could not delete player" }, 500);
  }
}
