export const runtime = 'nodejs';

/** Self-registration is closed: new workers join through an invitation link (/join/<code>). */
export async function POST() {
  return Response.json({ error: 'registration is by invitation only' }, { status: 410 });
}
