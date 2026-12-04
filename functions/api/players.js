export async function onRequestGet({ env }) {
  try {
    const [playersResult, tiersResult] = await Promise.all([
      env.DB.prepare("SELECT * FROM players").all(),
      env.DB.prepare(
        "SELECT player_id, list_type, mode, tier FROM tiers"
      ).all()
    ]);

    const players = playersResult.results.map(player => {
      const main = {};
      const sub = {};

      for (const tier of tiersResult.results) {
        if (tier.player_id !== player.id) continue;

        if (tier.list_type === "main") {
          main[tier.mode] = tier.tier;
        } else if (tier.list_type === "sub") {
          sub[tier.mode] = tier.tier;
        }
      }

      return {
        id: player.id,
        name: player.minecraft_name,
        skin: player.skin_name || player.minecraft_name,
        mainRank: player.main_rank,
        subRank: player.sub_rank,
        main,
        sub
      };
    });

    return Response.json({ success: true, players });
  } catch (error) {
    return Response.json(
      { success: false, error: "Database error" },
      { status: 500 }
    );
  }
}
