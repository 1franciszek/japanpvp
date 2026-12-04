export async function onRequestGet({ env }) {
  try {
    const playersResult = await env.DB.prepare(
      "SELECT * FROM players ORDER BY id ASC"
    ).all();

    const tiersResult = await env.DB.prepare(
      "SELECT player_id, list_type, mode, tier FROM tiers"
    ).all();

    const players = playersResult.results.map(player => {
      const playerTiers = tiersResult.results.filter(
        tier => tier.player_id === player.id
      );

      const main = {};
      const sub = {};

      playerTiers.forEach(tier => {
        if (tier.list_type === "main") {
          main[tier.mode] = tier.tier;
        } else if (tier.list_type === "sub") {
          sub[tier.mode] = tier.tier;
        }
      });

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

    return Response.json({
      success: true,
      players
    });
  } catch (error) {
    return Response.json({
      success: false,
      error: "Database error"
    }, { status: 500 });
  }
}
