export const DIP_WATCHLIST = "NVDA MSFT AAPL AMZN GOOGL META AVGO AMD TSLA PLTR SOFI MU";
export const DIP_DEFAULTS = Object.freeze({ minMarketCap: 500_000_000, smaDays: 200, redDays: 3, supportLookback: 20, nearPct: 1 });

export function evaluateDip({ bars, marketCap, session, recent = null, nearPct = DIP_DEFAULTS.nearPct }) {
  const d = DIP_DEFAULTS;
  const rows = [...new Map(bars.filter(b => b.date <= session).map(b => [b.date, b])).values()]
    .sort((a, b) => a.date.localeCompare(b.date));
  const last = rows.at(-1);
  const base = { session, close: last?.date === session ? last.close : null, marketCap: marketCap ?? null, nearPct };
  const result = (status, reason, extra = {}) => ({ ...base, status, reason, ...extra });
  if (!last || last.date !== session) return result("missing", "No hay vela para la sesión de referencia.");
  const window = rows.slice(-d.smaDays);
  if (window.length < d.smaDays || window.some(b => !Number.isFinite(b.close) || b.close <= 0))
    return result("missing", "Se necesitan 200 cierres válidos.");
  if (!Number.isFinite(marketCap) || marketCap <= 0) return result("missing", "Capitalización no disponible.");
  const sma200 = window.reduce((sum, b) => sum + b.close, 0) / d.smaDays;
  if (marketCap <= d.minMarketCap) return result("excluded", "Capitalización de US$500 M o menos.", { sma200 });
  if (last.close <= sma200) return result("excluded", "El cierre no está por encima de la SMA200.", { sma200 });
  const tail = rows.slice(-d.redDays);
  if (recent && (recent.length !== d.redDays || tail.some((bar, i) => bar.date !== recent[i])))
    return result("missing", "Faltan velas de las últimas tres ruedas.", { sma200 });
  if (tail.some(b => !Number.isFinite(b.open) || b.open <= 0 || !Number.isFinite(b.low) || b.low <= 0))
    return result("missing", "Apertura o mínimo no disponible.", { sma200 });
  if (!tail.every(b => b.close < b.open)) return result("excluded", "Las tres últimas velas no son rojas.", { sma200 });

  // A pivot must have been knowable before the first red day; the last 2
  // prior sessions can confirm a pivot, but cannot themselves be pivots.
  const start = rows.length - d.redDays;
  const supports = [];
  for (let i = Math.max(2, rows.length - 1 - d.supportLookback); i + 2 < start; i++) {
    const b = rows[i];
    const neighbors = [rows[i-2], rows[i-1], rows[i+1], rows[i+2]];
    if (!(b.low > 0) || !neighbors.every(n => n.low > b.low)) continue;
    // An intraday wick may pierce the level; a daily close below it invalidates it.
    if (rows.slice(i + 1).some(n => n.close < b.low)) continue;
    const distancePct = 100 * (last.close - b.low) / b.low;
    supports.push({ support: b.low, supportDate: b.date, distancePct });
  }
  supports.sort((a, b) => a.distancePct - b.distancePct || b.supportDate.localeCompare(a.supportDate));
  const nearest = supports[0];
  if (!nearest) return result("excluded", "No hay mínimo previo confirmado y vigente.", { sma200 });
  if (nearest.distancePct > nearPct + 1e-9) return result("excluded", "El cierre está demasiado lejos del soporte.", { sma200, ...nearest });
  return result("candidate", "Cumple el filtro diario; revisa el gráfico para decidir la entrada.", { sma200, ...nearest });
}
