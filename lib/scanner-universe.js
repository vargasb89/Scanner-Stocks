import { neon } from "@neondatabase/serverless";
import { policy } from "./scanner-builder-config.js";

export function availableThrough(now=new Date()){
  const fmt=new Intl.DateTimeFormat("en",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const p=Object.fromEntries(fmt.formatToParts(now).map(({type,value})=>[type,value]));
  const base=Date.parse(p.year+"-"+p.month+"-"+p.day+"T00:00:00Z");
  return new Date(base-(Number(p.hour)*60+Number(p.minute)<1215?86400000:0)).toISOString().slice(0,10);
}

export function previewDb() {
  if (process.env.VERCEL_ENV==="production"||!process.env.DATABASE_URL)
    throw new Error("Neon de Preview no está configurado.");
  return neon(process.env.DATABASE_URL);
}
export async function initializeUniverse(sql) {
  await sql`CREATE TABLE IF NOT EXISTS builder_market_sessions(
    day DATE PRIMARY KEY, state TEXT NOT NULL CHECK (state IN ('closed','holiday')),
    symbols INT NOT NULL)`;
  await sql`CREATE TABLE IF NOT EXISTS builder_market_bars(
    ticker TEXT NOT NULL, day DATE NOT NULL, o NUMERIC NOT NULL,h NUMERIC NOT NULL,
    l NUMERIC NOT NULL,c NUMERIC NOT NULL,v NUMERIC NOT NULL, PRIMARY KEY(ticker,day))`;
  await sql`CREATE INDEX IF NOT EXISTS builder_market_bars_day ON builder_market_bars(day)`;
  await sql`CREATE TABLE IF NOT EXISTS builder_census(
    asof DATE NOT NULL,ticker TEXT NOT NULL,name TEXT, state TEXT NOT NULL,
    market_cap NUMERIC,PRIMARY KEY(asof,ticker))`;
  await sql`CREATE TABLE IF NOT EXISTS builder_census_run(
    asof DATE PRIMARY KEY, expected INT NOT NULL)`;
}
export async function coverage(sql,from,to) {
  const [runs, sessions]=await Promise.all([
    sql`SELECT asof::text AS "asOf",expected FROM builder_census_run ORDER BY asof DESC LIMIT 1`,
    sql`SELECT day::text AS day,state FROM builder_market_sessions WHERE day BETWEEN ${from} AND ${to} ORDER BY day`
  ]);
  const reference=runs[0];
  const closed=sessions.filter(x=>x.state==="closed").map(x=>x.day);
  const [summary]=reference?await sql`
     SELECT count(*)::int AS roster,count(*) FILTER(WHERE state='pending')::int AS pending,
       count(*) FILTER(WHERE state='unknown')::int AS unknown,
       count(*) FILTER(WHERE state='ready' AND market_cap>${policy.minMarketCap})::int AS eligible
     FROM builder_census WHERE asof=${reference.asOf}`:[{roster:0,pending:0,unknown:0,eligible:0}];
  const accounted=new Set(sessions.map(x=>x.day));
  let gaps=0,cur=new Date(from+"T00:00:00Z"),end=new Date(to+"T00:00:00Z");
  for(;cur<=end;cur.setUTCDate(cur.getUTCDate()+1)){
    if(cur.getUTCDay()===0||cur.getUTCDay()===6)continue;
    if(!accounted.has(cur.toISOString().slice(0,10)))gaps++;
  }
  return {asOf:reference?.asOf??null,expected:reference?.expected??0,...summary,closed,gaps};
}
export async function scanUniverse({sql,from,to,evaluate}) {
  const cov=await coverage(sql,from,to);
  const {closed,...brief}=cov;
  const session=closed.at(-1);
  if(!session||cov.gaps||cov.pending||!cov.eligible||cov.roster!==cov.expected||!cov.asOf||Date.parse(to)-Date.parse(cov.asOf)>7*86400000)
    return readSample(sql,to,evaluate,{complete:false,coverage:brief,session:session??null,sessions:closed.length,rows:[]});
  const present=await sql`SELECT ticker,name,market_cap::float8 AS "marketCap"
    FROM builder_census WHERE asof=${cov.asOf} AND state='ready' AND market_cap>${policy.minMarketCap}
    ORDER BY ticker`;
  let index=0,matched=0,missing=0;const results=[];
  await Promise.all(Array.from({length:4},async()=>{
    while(index<present.length){
      const stocks=present.slice(index,index+=75),list=stocks.map(r=>r.ticker);
      const records=await sql`SELECT ticker,json_agg(json_build_array(day::text,o::float8,h::float8,l::float8,c::float8,v::float8) ORDER BY day) AS bars
        FROM builder_market_bars WHERE ticker=ANY(${list}::text[]) AND day BETWEEN ${from} AND ${to} GROUP BY ticker`;
      const byTicker=new Map(records.map(r=>[r.ticker,r.bars]));
      for(const r of stocks){
        const bars=(byTicker.get(r.ticker)??[]).map(([date,open,high,low,close,volume])=>({date,open,high,low,close,volume}));
        const a=evaluate({bars,marketCap:r.marketCap,dates:closed,recent:closed.slice(-3),session});
        if(a.status==="missing")missing++;
        if(a.status==="candidate"){matched++;results.push({ticker:r.ticker,name:r.name,...a});}
      }
    }
  }));
  results.sort((a,b)=>a.ticker.localeCompare(b.ticker));
  return {complete:missing===0&&cov.unknown===0,coverage:brief,session,sessions:closed.length,
    scanned:present.length,missing,matched,rows:results.slice(0,150)};
}

async function readSample(sql,to,evaluate,missingUniverse){
 const [schema]=await sql`SELECT to_regclass('public.builder_sample_daily') AS sample`;
 if(!schema?.sample)return missingUniverse;
 const [x]=await sql`SELECT max(asof)::text AS date FROM builder_sample_daily WHERE asof<=${to}`;
 if(!x?.date||Date.parse(to)-Date.parse(x.date)>5*86400000)return missingUniverse;
 const dataset=await sql`SELECT ticker,name,market_cap::float8 AS "marketCap",bars FROM builder_sample_daily WHERE asof=${x.date} ORDER BY ticker`;
 const calendar=dataset.find(x=>x.ticker==="SPY")?.bars??[];
 const stocks=dataset.filter(x=>x.marketCap>policy.minMarketCap);
 if(stocks.length<10||!calendar.length)return missingUniverse;
 const dates=[...new Set(calendar.map(row=>row.date))].sort(), session=dates.at(-1),rows=[];
 let missing=0;
 for(const r of stocks){
   const x=evaluate({bars:r.bars,marketCap:r.marketCap,dates,recent:dates.slice(-3),session});
   if(x.status==="missing")missing++;
   if(x.status==="candidate")rows.push({ticker:r.ticker,name:r.name,...x});
 }
 return {...missingUniverse,session,sessions:dates.length,mode:"sample",complete:false,
   scanned:stocks.length,missing,matched:rows.length,rows};
}
