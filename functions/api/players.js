
export async function onRequestGet({ env }) {
  try {
    const result = await env.DB.prepare(
      "SELECT * FROM players ORDER BY id ASC"
    ).all();

    return Response.json({
      success: true,
      players: result.results
    });
  } catch (error) {
    return Response.json({
      success: false,
      error: "Database error"
    }, { status: 500 });
  }
}
