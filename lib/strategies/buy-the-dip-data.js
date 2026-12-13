import { cached, validTicker } from "../market-data.js";
import { fetchTickerDailyRange, fetchTickerDetails } from "../massive.js";
import { DIP_WATCHLIST, evaluateDip } from "./buy-the-dip.js";

const clock = new Intl.DateTimeFormat("en", {timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23"});
const dayOffset = (date, days) => new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
export function sessionCeiling(now) {
  const p = Object.fromEntries(clock.formatToParts(now).map(({type, value}) => [type, value]));
  const today = `${p.year}-${p.month}-${p.day}`;
  return Number(p.hour) >= 17 ? today : dayOffset(today, -1);
}

export function parseDipParams(search) {
  const tickers = [...new Set((search.get("tickers") ?? DIP_WATCHLIST).toUpperCase().split(/[\s,;]+/).filter(Boolean))];
  const limit = Number(search.get("nearPct") ?? 1);
  if (!tickers.length || tickers.length > 20 || !tickers.every(validTicker))
    return { error: "Introduce de 1 a 20 símbolos válidos." };
  if (!Number.isFinite(limit) || limit < .1 || limit > 5)
    return { error: "La tolerancia debe estar entre 0,1% y 5%." };
  return { tickers, nearPct: limit };
}

export async function loadDip({ tickers, nearPct }, now = new Date()) {
  const ceiling = sessionCeiling(now);
  const from = dayOffset(ceiling, -450);
  const reference = await cached(`dip-session:${ceiling}`, 120000,
    () => fetchTickerDailyRange("SPY", dayOffset(ceiling, -25), ceiling));
  const recent = reference.filter(b => b.date <= ceiling && b.close > 0).map(b => b.date).slice(-3);
  const session = recent.at(-1);
  if (!session) throw new Error("No hay una sesión cerrada verificable.");
  if (session < dayOffset(ceiling, -5)) throw new Error("La referencia de mercado está desactualizada.");
  const rows = [];
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(3, tickers.length) }, async () => {
    while (index < tickers.length) {
      const ticker = tickers[index++];
      try {
        const [bars, info] = await Promise.all([
          cached(`dip-bars:${ticker}:${session}`, 300000, () => fetchTickerDailyRange(ticker, from, session)),
          cached(`dip-reference:${ticker}`, 3600000, () => fetchTickerDetails(ticker)),
        ]);
        const result = evaluateDip({ bars, marketCap: info.market_cap, session, recent, nearPct });
        rows.push({ ticker, ...result });
      } catch (error) {
        rows.push({ ticker, session, status: "missing", reason: error.status === 403
          ? "El plan no permite consultar esta fuente." : error.status === 429
          ? "Massive limitó la consulta; vuelve a intentarlo." : "No se pudieron verificar los datos." });
      }
    }
  }));
  const order = { candidate: 0, excluded: 1, missing: 2 };
  rows.sort((a, b) => order[a.status] - order[b.status] || (a.distancePct ?? Infinity) - (b.distancePct ?? Infinity) || a.ticker.localeCompare(b.ticker));
  return { session, scanned: tickers.length, rows };
}
