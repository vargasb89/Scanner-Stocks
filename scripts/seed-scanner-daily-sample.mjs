import { previewDb, availableThrough } from "../lib/scanner-universe.js";
import { policy } from "../lib/scanner-builder-config.js";
if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="feature/ai-scanner-builder-pilot")
  throw new Error("Muestra disponible solo en Preview aislado.");
const key=process.env.MASSIVE_API_KEY;
if(!key)throw new Error("Falta el secreto Massive Basic.");
const symbols="AAPL MSFT NVDA AMZN GOOGL META AVGO TSLA JPM V MA NFLX COST WMT XOM CVX UNH ABBV ORCL AMD INTC CRM PLTR UBER".split(" ");
const sql=previewDb();
await sql`CREATE TABLE IF NOT EXISTS builder_sample_daily(
  asof DATE NOT NULL,ticker TEXT NOT NULL,name TEXT,market_cap NUMERIC NOT NULL,
  bars JSONB NOT NULL,PRIMARY KEY(asof,ticker))`;
const asOf=availableThrough();
const since=new Date(Date.parse(asOf+"T00:00:00Z")-459*86400000).toISOString().slice(0,10);
let next=0,requests=0,refBars=0,stocks=0,barsTotal=0;
async function load(path,params={}){
 if(requests>=49)throw new Error("Límite de esta prueba alcanzado.");
 if(next>Date.now()) await new Promise(r=>setTimeout(r,next-Date.now()));
 next=Date.now()+15300;requests++;
 const u=new URL(path,"https://api.massive.com");
 for(const [k,v] of Object.entries(params))u.searchParams.set(k,String(v));
 const r=await fetch(u,{headers:{Authorization:"Bearer "+key},signal:AbortSignal.timeout(18000)});
 if(!r.ok)throw new Error("Massive respondió HTTP "+r.status);
 const a=await r.json();
 if(a.next_url||!["OK","DELAYED"].includes(a.status))throw new Error("El resultado de Massive no está completo.");
 return a.results;
}
async function fetchBars(t){
 const a=await load("/v2/aggs/ticker/"+encodeURIComponent(t)+"/range/1/day/"+since+"/"+asOf,{adjusted:true,sort:"asc",limit:5000});
 return (a??[]).filter(b=>[b.t,b.o,b.h,b.l,b.c,b.v].every(Number.isFinite)).map(b=>({date:new Date(b.t).toISOString().slice(0,10),open:b.o,high:b.h,low:b.l,close:b.c,volume:b.v}));
}
async function save(t,name,cap,b){
 await sql`INSERT INTO builder_sample_daily(asof,ticker,name,market_cap,bars)
 VALUES(${asOf},${t},${name},${cap},${JSON.stringify(b)}::jsonb)
 ON CONFLICT(asof,ticker) DO UPDATE SET market_cap=EXCLUDED.market_cap,bars=EXCLUDED.bars`;
}
try{
 const calendar=await fetchBars("SPY");
 if(calendar.length<260||Date.parse(asOf)-Date.parse(calendar.at(-1)?.date)>5*86400000)
   throw new Error("No se pudo validar el calendario de la muestra.");
 refBars=calendar.length;
 await save("SPY","Calendario de mercado",0,calendar);
 for(const ticker of symbols){
   const meta=await load("/v3/reference/tickers/"+ticker,{date:asOf});
   if(meta?.market!=="stocks"||meta.type!=="CS"||meta.locale!=="us"||
      !Number.isFinite(meta.market_cap)||meta.market_cap<=policy.minMarketCap)continue;
   const prices=await fetchBars(ticker);
   if(prices.length<260||prices.at(-1)?.date!==calendar.at(-1)?.date)continue;
   await save(ticker,meta.name??null,meta.market_cap,prices);
   stocks++;barsTotal+=prices.length;
 }
}catch(e){
 console.log("Scanner sample stop:",/^Massive respondió HTTP \d+$/.test(e?.message??"")?e.message:"datos incompletos o conectividad");
}
console.log("Scanner daily sample:",JSON.stringify({asOf,requests,refBars,stocks,barsTotal,planned:symbols.length}));
