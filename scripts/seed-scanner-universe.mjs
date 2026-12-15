// Run one worker against an isolated Neon Preview branch, never production.
// SCANNER_IMPORT_ISOLATED_NEON=true node scripts/seed-scanner-universe.mjs [max-provider-calls]
import { initializeUniverse, previewDb } from "../lib/scanner-universe.js";
import { sessionCeiling } from "../lib/strategies/buy-the-dip-data.js";
const stop=(m)=>{throw new Error(m);};
if(process.env.SCANNER_IMPORT_ISOLATED_NEON!=="true"||process.env.VERCEL_ENV==="production")
  stop("Confirma conexión Neon aislada de Preview, no Production.");
const key=process.env.MASSIVE_API_KEY;
if(!key)stop("Configura la clave Massive Basic en un secreto del entorno.");
const maxCalls=Number(process.argv[2]??20);
if(!Number.isInteger(maxCalls)||maxCalls<1||maxCalls>5000)stop("El presupuesto debe ser de 1 a 5000 llamadas.");
const sql=previewDb();
await initializeUniverse(sql);
const cutoff=sessionCeiling(new Date());
const to=new Date(new Date(cutoff+"T00:00:00Z").getTime()-86400000).toISOString().slice(0,10);
const sleep=ms=>new Promise(ok=>setTimeout(ok,ms));
let calls=0,nextAt=0;
async function data(path,params={}){
  if(calls>=maxCalls)return null;
  const url=new URL(path,"https://api.massive.com");
  if(url.origin!=="https://api.massive.com")stop("Origen no permitido");
  url.searchParams.delete("apiKey");
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  if(nextAt>Date.now())await sleep(nextAt-Date.now());
  nextAt=Date.now()+15300;calls++;
  const r=await fetch(url,{headers:{Authorization:"Bearer "+key},signal:AbortSignal.timeout(18000)});
  if(!r.ok)stop("Massive "+r.status+". El progreso existente se conserva; no se reintenta automáticamente.");
  const x=await r.json();
  if(x.status&&x.status!=="OK"&&x.status!=="DELAYED")stop("Massive no confirmó el resultado.");
  return x;
}
const done=await sql`SELECT day::text AS day FROM builder_market_sessions`;
const listed=new Set(done.map(d=>d.day));
const tradingDays=[];
for(let i=0;i<460;i++){
  const d=new Date(Date.parse(to+"T00:00:00Z")-i*86400000);
  if(d.getUTCDay()!==0&&d.getUTCDay()!==6)tradingDays.push(d.toISOString().slice(0,10));
}
if(calls<maxCalls){
  const ref=await sql`SELECT asof::text AS "asOf" FROM builder_census_run WHERE asof >= ${to}::date-7 ORDER BY asof DESC LIMIT 1`;
  let asOf=ref[0]?.asOf??null;
  if(!asOf){
    asOf=to;
    let path="/v3/reference/tickers",params={market:"stocks",type:"CS",active:true,date:asOf,limit:1000},roster=new Map();
    do {
      const x=await data(path,params);if(!x){path=null;roster=null;break;}
      for(const row of x.results??[])if(row.type==="CS"&&row.locale==="us"&&row.market==="stocks"&&row.ticker&&row.primary_exchange&&row.primary_exchange!=="OTC")roster.set(row.ticker,{ticker:row.ticker,name:row.name});
      path=x.next_url??null;params={};
    }while(path);
    if(roster?.size){
      await sql`INSERT INTO builder_census(asof,ticker,name,state)
        SELECT ${asOf}::date,ticker,name,'pending' FROM jsonb_to_recordset(${JSON.stringify([...roster.values()])}::jsonb) AS x(ticker text,name text)
        ON CONFLICT(asof,ticker) DO NOTHING`;
      await sql`INSERT INTO builder_census_run(asof,expected) VALUES(${asOf},${roster.size}) ON CONFLICT(asof) DO NOTHING`;
    }else asOf=null;
  }
  if(asOf){
    const pending=await sql`SELECT ticker FROM builder_census WHERE asof=${asOf} AND state='pending' ORDER BY ticker LIMIT ${maxCalls-calls}`;
    for(const {ticker} of pending){
      const x=await data("/v3/reference/tickers/"+encodeURIComponent(ticker));if(!x)break;
      const cap=x.results?.market_cap;
      const valid=Number.isFinite(cap)&&cap>0;
      await sql`UPDATE builder_census SET market_cap=${valid?cap:null},state=${valid?"ready":"unknown"} WHERE asof=${asOf} AND ticker=${ticker}`;
    }
  }
}
const [complete]=await sql`SELECT r.asof::text AS "asOf",r.expected,
   count(c.ticker)::int AS seen,count(*) FILTER(WHERE c.state='pending')::int AS pending
   FROM builder_census_run r LEFT JOIN builder_census c USING(asof)
   WHERE r.asof >= ${to}::date-7 GROUP BY r.asof,r.expected ORDER BY r.asof DESC LIMIT 1`;
if(complete&&complete.seen===complete.expected&&complete.pending===0){
const universe=await sql`SELECT ticker FROM builder_census WHERE asof=${complete.asOf} AND state='ready' AND market_cap>500000000`;
const eligible=new Set(universe.map(r=>r.ticker));
if(!eligible.size)stop("No se verificaron símbolos elegibles.");
for(const day of tradingDays.filter(d=>!listed.has(d))){
  const x=await data("/v2/aggs/grouped/locale/us/market/stocks/"+day,{adjusted:true,include_otc:false});if(!x)break;
  const rows=(x.results??[]).filter(b=>typeof b.T==="string"&&[b.o,b.h,b.l,b.c,b.v].every(Number.isFinite));
  if(rows.length){
    const payload=rows.filter(b=>eligible.has(b.T)).map(b=>({ticker:b.T,o:b.o,h:b.h,l:b.l,c:b.c,v:b.v}));
    await sql`INSERT INTO builder_market_bars (ticker,day,o,h,l,c,v)
      SELECT ticker,${day}::date,o,h,l,c,v FROM jsonb_to_recordset(${JSON.stringify(payload)}::jsonb)
      AS x(ticker text,o numeric,h numeric,l numeric,c numeric,v numeric)
      ON CONFLICT(ticker,day) DO UPDATE SET o=EXCLUDED.o,h=EXCLUDED.h,l=EXCLUDED.l,c=EXCLUDED.c,v=EXCLUDED.v`;
  }
  if(!rows.length&&(x.resultsCount??x.queryCount)!==0)stop("Respuesta de velas incompleta; no se marca el día.");
  await sql`INSERT INTO builder_market_sessions(day,state,symbols) VALUES(${day},${rows.length?"closed":"holiday"},${rows.length}) ON CONFLICT(day) DO NOTHING`;
  listed.add(day);
}
}
console.log(JSON.stringify({providerCalls:calls,businessDatesLoaded:tradingDays.filter(d=>listed.has(d)).length,businessDatesTarget:tradingDays.length,to}));
