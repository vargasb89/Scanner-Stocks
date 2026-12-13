import { loadDip, parseDipParams } from "@/lib/strategies/buy-the-dip-data";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET(request) {
  const params = parseDipParams(new URL(request.url).searchParams);
  if (params.error) return Response.json({ error: params.error }, { status: 400, headers });
  try {
    return Response.json(await loadDip(params), { headers });
  } catch (error) {
    const status = [401, 403, 429].includes(error.status) ? error.status : 503;
    return Response.json({ error: error.message || "No se pudo consultar Massive." }, { status, headers });
  }
}
