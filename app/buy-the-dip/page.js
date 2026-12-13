"use client";

import { useState } from "react";
import { DIP_WATCHLIST } from "@/lib/strategies/buy-the-dip";
import s from "./dip.module.css";

const price = new Intl.NumberFormat("es-CO",{style:"currency",currency:"USD",minimumFractionDigits:2,maximumFractionDigits:4});
const compact = new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2});
const show = (x, f = price) => Number.isFinite(x) ? f.format(x) : "—";

export default function BuyTheDip() {
  const [tickers, setTickers] = useState(DIP_WATCHLIST);
  const [near, setNear] = useState("1");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  async function scan(event) {
    event.preventDefault();
    setLoading(true); setError(""); setData(null);
    try {
      const query = new URLSearchParams({ tickers, nearPct: near });
      const response = await fetch("/api/buy-the-dip?" + query, {cache:"no-store"});
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setData(body);
    } catch (err) { setError(err.message || "No se pudo completar el escaneo."); }
    finally { setLoading(false); }
  }
  const candidates = data?.rows.filter(r => r.status === "candidate").length ?? 0;
  return <main className={s.page}>
    <nav><a href="/scanner">Scanner</a><a href="/short-squeeze">Short Squeeze</a><a href="/buy-the-dip" aria-current="page">Buy the Dip</a></nav>
    <header><p className={s.label}>ESTRATEGIAS / FILTRO DIARIO</p><h1>Buy the Dip</h1>
      <p>Candidatos de EE. UU. con tres velas rojas consecutivas, capitalización mayor a US$500 M y cierre sobre la SMA200, cerca de un mínimo previo.</p>
    </header>
    <form onSubmit={scan} className={s.form}>
      <label>Watchlist (hasta 20 símbolos)<input value={tickers} onChange={e=>setTickers(e.target.value)} required maxLength={340}/></label>
      <label>Distancia máxima al mínimo (%)<input type="number" min=".1" max="5" step=".1" value={near} onChange={e=>setNear(e.target.value)} required/></label>
      <button disabled={loading}>{loading ? "Consultando…" : "Escanear"}</button>
    </form>
    {error && <p role="alert" className={s.error}>{error}</p>}
    {data && <section className={s.results}>
      <h2>{candidates} {candidates === 1 ? "candidato" : "candidatos"} de {data.scanned}</h2>
      <p>Sesión evaluada: {data.session} (Nueva York) · Fuente: Massive</p>
      <div className={s.scroll}><table>
      <thead><tr>{["Símbolo","Estado","Cierre","SMA200","Capitalización","Mínimo previo","Distancia","Motivo"].map(x=><th key={x}>{x}</th>)}</tr></thead>
      <tbody>{data.rows.map(r=><tr key={r.ticker}><td><a href={`/scanner?ticker=${encodeURIComponent(r.ticker)}#chart`} aria-label={`Ver gráfico diario de ${r.ticker}`}><strong>{r.ticker}</strong></a></td>
      <td data-status={r.status}>{({candidate:"Candidato",excluded:"No cumple",missing:"Falta dato"})[r.status]}</td>
      <td>{show(r.close)}</td><td>{show(r.sma200)}</td><td>{show(r.marketCap,compact)}</td>
      <td>{show(r.support)}{r.supportDate && <small>{r.supportDate}</small>}</td>
      <td>{Number.isFinite(r.distancePct) ? r.distancePct.toFixed(2) + "%" : "—"}</td><td>{r.reason}</td></tr>)}</tbody>
      </table></div>
    </section>}
    <footer>Escaneo bajo demanda de la watchlist, no de todo el mercado. Identifica candidatos; la entrada se valida en el gráfico diario. No envía órdenes.</footer>
  </main>;
}
