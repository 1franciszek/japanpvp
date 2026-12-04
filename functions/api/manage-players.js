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

function response(data, status = 200) {
  return Response.json(data, { status });
}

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
  const origin = request.headers.get("Origin");
  if (origin !== new URL(request.url).origin) return false;
  return isAdmin(request, env);
}

function validRank(value) {
  return value === null ||
    (Number.isInteger(value) && value >= 1 && value <= 100000);
}

function validTiers(tiers) {
  if (!Array.isArray(tiers)) return false;

  const seen = new Set();

  for (const tier of tiers) {
    if (
      !tier ||
      !MODES[tier.list_type]?.includes(tier.mode) ||
      !TIERS.includes(tier.tier)
    ) return false;

    const key = `${tier.list_type}:${tier.mode}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }

  return true;
}

function validName(name) {
  return typeof name === "string" &&
    /^[A-Za-z0-9_]{3,16}$/.test(name);
}

function validSkin(skin) {
  return skin === null ||
    (typeof skin === "string" &&
      skin.length <= 64 &&
      /^[A-Za-z0-9_ -]*$/.test(skin));
}

export async function onRequestPost({ request, env }) {
  try {
    if (!(await authorize(request, env))) {
      return response({ error: "Unauthorized" }, 401);
    }

    const body = await request.json();

    const name = typeof body.minecraft_name === "string"
      ? body.minecraft_name.trim()
      : "";

    const skin = typeof body.skin_name === "string"
      ? body.skin_name.trim() || null
      : null;

    const mainRank = body.main_rank ?? null;
    const subRank = body.sub_rank ?? null;
    const tiers = body.tiers ?? [];

    if (!validName(name)) {
      return response({ error: "Invalid Minecraft nickname" }, 400);
    }

    if (!validSkin(skin)) {
      return response({ error: "Invalid skin name" }, 400);
    }

    if (!validRank(mainRank) || !validRank(subRank)) {
      return response({ error: "Invalid ranking position" }, 400);
    }

    if (!validTiers(tiers)) {
      return response({ error: "Invalid tiers" }, 400);
    }

    const statements = [
      env.DB.prepare(
        `INSERT INTO players
         (minecraft_name, skin_name, main_rank, sub_rank)
         VALUES (?, ?, ?, ?)`
      ).bind(name, skin, mainRank, subRank)
    ];

    for (const tier of tiers) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO tiers (player_id, list_type, mode, tier)
           SELECT id, ?, ?, ? FROM players
           WHERE minecraft_name = ?`
        ).bind(tier.list_type, tier.mode, tier.tier, name)
      );
    }

    await env.DB.batch(statements);

    const player = await env.DB.prepare(
      "SELECT id FROM players WHERE minecraft_name = ?"
    ).bind(name).first();

    return response({
      success: true,
      player_id: player.id
    }, 201);
  } catch (error) {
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

    if (!player) {
      return response({ error: "Player not found" }, 404);
    }

    const name = body.minecraft_name === undefined
      ? player.minecraft_name
      : body.minecraft_name.trim();

    const skin = body.skin_name === undefined
      ? player.skin_name
      : (body.skin_name?.trim() || null);

    const mainRank = body.main_rank === undefined
      ? player.main_rank
      : body.main_rank;

    const subRank = body.sub_rank === undefined
      ? player.sub_rank
      : body.sub_rank;

    if (!validName(name) || !validSkin(skin)) {
      return response({ error: "Invalid player data" }, 400);
    }

    if (!validRank(mainRank) || !validRank(subRank)) {
      return response({ error: "Invalid ranking position" }, 400);
    }

    const statements = [
      env.DB.prepare(
        `UPDATE players
         SET minecraft_name = ?, skin_name = ?,
             main_rank = ?, sub_rank = ?
         WHERE id = ?`
      ).bind(name, skin, mainRank, subRank, id)
    ];

    if (body.tiers !== undefined) {
      if (!validTiers(body.tiers)) {
        return response({ error: "Invalid tiers" }, 400);
      }

      const oldResult = await env.DB.prepare(
        `SELECT list_type, mode, tier FROM tiers WHERE player_id = ?`
      ).bind(id).all();

      const oldMap = new Map(
        oldResult.results.map(t => [
          `${t.list_type}:${t.mode}`, t.tier
        ])
      );

      const newMap = new Map(
        body.tiers.map(t => [
          `${t.list_type}:${t.mode}`, t.tier
        ])
      );

      for (const [key, oldTier] of oldMap) {
        const [listType, mode] = key.split(":");
        const newTier = newMap.get(key);

        if (newTier !== oldTier) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO test_history
               (player_id, list_type, mode, old_tier, new_tier)
               VALUES (?, ?, ?, ?, ?)`
            ).bind(id, listType, mode, oldTier, newTier || "—")
          );
        }
      }

      for (const [key, newTier] of newMap) {
        const [listType, mode] = key.split(":");
        const oldTier = oldMap.get(key);

        if (newTier !== oldTier && !oldTier) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO test_history
               (player_id, list_type, mode, old_tier, new_tier)
               VALUES (?, ?, ?, ?, ?)`
            ).bind(id, listType, mode, null, newTier)
          );
        }
      }

      statements.push(
        env.DB.prepare("DELETE FROM tiers WHERE player_id = ?").bind(id)
      );

      for (const tier of body.tiers) {
        statements.push(
          env.DB.prepare(
            `INSERT INTO tiers (player_id, list_type, mode, tier)
             VALUES (?, ?, ?, ?)`
          ).bind(id, tier.list_type, tier.mode, tier.tier)
        );
      }
    }

    await env.DB.batch(statements);

    return response({ success: true });
  } catch (error) {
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
  } catch (error) {
    return response({ error: "Could not delete player" }, 500);
  }
}
