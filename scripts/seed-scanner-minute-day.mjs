import { initializeUniverse, previewDb } from "../lib/scanner-universe.js";
import { policy } from "../lib/scanner-builder-config.js";
const day=process.argv[2], cap=Number(process.argv[3]??5);
const pilot=process.env.SCANNER_MINUTE_INTERNAL_SMOKE==="true";
if(process.env.VERCEL_ENV==="production"||process.env.SCANNER_IMPORT_ISOLATED_NEON!=="true")
  throw new Error("Se requiere un Neon de Preview aislado.");
if(!/^\d{4}-\d{2}-\d{2}$/.test(day??"")||!Number.isFinite(Date.parse(day+"T12:00:00Z"))||
   !Number.isInteger(cap)||cap<1||cap>5000) throw new Error("Usa fecha YYYY-MM-DD y presupuesto de 1 a 5000 llamadas.");
const key=process.env.MASSIVE_API_KEY;
if(!key)throw new Error("Falta la clave Massive Basic en Preview.");
const sql=previewDb();
await initializeUniverse(sql);
await sql`CREATE TABLE IF NOT EXISTS builder_minute_bars (
  ticker TEXT NOT NULL, trade_day DATE NOT NULL, ts BIGINT NOT NULL,
  o NUMERIC NOT NULL,h NUMERIC NOT NULL,l NUMERIC NOT NULL,c NUMERIC NOT NULL,v NUMERIC NOT NULL,
  PRIMARY KEY(ticker,trade_day,ts))`;
await sql`CREATE TABLE IF NOT EXISTS builder_minute_progress (
  ticker TEXT NOT NULL, trade_day DATE NOT NULL, bars INT NOT NULL,
  PRIMARY KEY(ticker,trade_day))`;
const [snap]=await sql`SELECT r.asof::text AS "asOf",r.expected,
  count(c.ticker)::int AS seen,count(*) FILTER(WHERE c.state='pending')::int AS pending,
  count(*) FILTER(WHERE c.state='unknown')::int AS unknown
  FROM builder_census_run r LEFT JOIN builder_census c USING(asof)
  WHERE r.asof=${day}::date GROUP BY r.asof,r.expected LIMIT 1`;
if(!snap||snap.seen!==snap.expected || (snap.pending>0&&!pilot)){
  console.log("Scanner minute:",JSON.stringify({day,censusIncomplete:true,pending:snap?.pending??null,requested:0}));process.exit(0);
}
const all=await sql`SELECT ticker FROM builder_census WHERE asof=${snap.asOf} AND state='ready' AND market_cap>${policy.minMarketCap}`;
const pending=await sql`SELECT c.ticker FROM builder_census c
  LEFT JOIN builder_minute_progress p ON p.trade_day=${day}::date AND p.ticker=c.ticker
  WHERE c.asof=${snap.asOf} AND c.state='ready' AND c.market_cap>${policy.minMarketCap} AND p.ticker IS NULL ORDER BY c.ticker LIMIT ${cap}`;
const fmt=new Intl.DateTimeFormat("en",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
let requested=0,bars=0,tickersWithBars=0,next=0;
for(const {ticker} of pending){
  if(next>Date.now())await new Promise(r=>setTimeout(r,next-Date.now()));
  next=Date.now()+15300;requested++;
  const u=new URL("/v2/aggs/ticker/"+encodeURIComponent(ticker)+"/range/1/minute/"+day+"/"+day,"https://api.massive.com");
  u.searchParams.set("adjusted","true");u.searchParams.set("limit","5000");u.searchParams.set("sort","asc");
  const response=await fetch(u,{headers:{Authorization:"Bearer "+key},signal:AbortSignal.timeout(20000)});
  if(!response.ok){console.log("Scanner minute provider status:",response.status);break;}
  const info=await response.json();
  if(info.next_url||!["OK","DELAYED"].includes(info.status))throw new Error("El agregado de un día no llegó completo.");
  const rows=(info.results??[]).filter(b=>{
    if(![b.t,b.o,b.h,b.l,b.c,b.v].every(Number.isFinite))return false;
    const p=Object.fromEntries(fmt.formatToParts(new Date(b.t)).map(({type,value})=>[type,value]));
    const m=Number(p.hour)*60+Number(p.minute);
    return p.year+"-"+p.month+"-"+p.day===day&&m>=570&&m<960;
  }).map(b=>({ts:b.t,o:b.o,h:b.h,l:b.l,c:b.c,v:b.v}));
  if(rows.length){
    await sql`INSERT INTO builder_minute_bars(ticker,trade_day,ts,o,h,l,c,v)
      SELECT ${ticker},${day}::date,ts,o,h,l,c,v FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
      AS x(ts bigint,o numeric,h numeric,l numeric,c numeric,v numeric) ON CONFLICT(ticker,trade_day,ts) DO NOTHING`;
    tickersWithBars++;bars+=rows.length;
  }
  await sql`INSERT INTO builder_minute_progress(ticker,trade_day,bars) VALUES(${ticker},${day}::date,${rows.length}) ON CONFLICT DO NOTHING`;
}
console.log("Scanner minute:",JSON.stringify({day,session:"09:30–16:00 ET",threshold:policy.minMarketCap,eligibleKnown:all.length,
censusPending:snap.pending,censusUnknown:snap.unknown,requested,tickersWithBars,bars,partial:pilot||requested<all.length||snap.unknown>0}));
