import { spawnSync } from "node:child_process";
import { previewDb } from "../lib/scanner-universe.js";
const id=process.env.SCANNER_BOOTSTRAP_PREVIEW;
if(process.env.VERCEL_ENV==="preview"&&process.env.VERCEL_GIT_COMMIT_REF==="feature/ai-scanner-builder-pilot"&&id){
  const sql=previewDb();
  await sql`CREATE TABLE IF NOT EXISTS builder_bootstrap_once (id TEXT PRIMARY KEY, started_at TIMESTAMPTZ NOT NULL DEFAULT now(), result TEXT NOT NULL DEFAULT 'started')`;
  const lease=await sql`INSERT INTO builder_bootstrap_once(id) VALUES(${id}) ON CONFLICT(id) DO NOTHING RETURNING id`;
  if(lease.length){
    const child=spawnSync(process.execPath,["scripts/seed-scanner-universe.mjs","12"],{
      stdio:"inherit",timeout:235000,env:{...process.env,SCANNER_IMPORT_ISOLATED_NEON:"true"}});
    const result=child.status===0?"batch completed":"batch error";
    await sql`UPDATE builder_bootstrap_once SET result=${result} WHERE id=${id}`;
    console.log("Scanner bootstrap:",result);
  }else console.log("Scanner bootstrap already attempted for this run.");
}

if(process.env.VERCEL_ENV==="preview"&&process.env.VERCEL_GIT_COMMIT_REF==="feature/ai-scanner-builder-pilot"&&id){
 const sql=previewDb(), smokeId="user-breakout-smoke-20261214";
 const used=await sql`INSERT INTO builder_bootstrap_once(id) VALUES(${smokeId}) ON CONFLICT(id) DO NOTHING RETURNING id`;
 if(used.length){
  const child=spawnSync(process.execPath,["scripts/smoke-scanner-rule.mjs"],{stdio:"inherit",timeout:45000});
  await sql`UPDATE builder_bootstrap_once SET result=${child.status===0?"smoke completed":"smoke error"} WHERE id=${smokeId}`;
 }
}

if(process.env.VERCEL_ENV==="preview"&&process.env.VERCEL_GIT_COMMIT_REF==="feature/ai-scanner-builder-pilot"&&id){
 const sql=previewDb(), checkId="minute-dec14-smoke-and-rule-diagnosis";
 const used=await sql`INSERT INTO builder_bootstrap_once(id) VALUES(${checkId}) ON CONFLICT(id) DO NOTHING RETURNING id`;
 if(used.length){
   const minute=spawnSync(process.execPath,["scripts/seed-scanner-minute-day.mjs","2026-12-14","2"],{
     stdio:"inherit",timeout:85000,env:{...process.env,SCANNER_IMPORT_ISOLATED_NEON:"true",SCANNER_MINUTE_INTERNAL_SMOKE:"true"}});
   const rule=spawnSync(process.execPath,["scripts/smoke-scanner-rule.mjs"],{stdio:"inherit",timeout:45000});
   const label=minute.status===0&&rule.status===0?"checks completed":"check error";
   await sql`UPDATE builder_bootstrap_once SET result=${label} WHERE id=${checkId}`;
 }
}

if(process.env.VERCEL_ENV==="preview"&&process.env.VERCEL_GIT_COMMIT_REF==="feature/ai-scanner-builder-pilot"&&id){
 const sql=previewDb(), checkId="daily-rule-root-fix-once";
 const used=await sql`INSERT INTO builder_bootstrap_once(id) VALUES(${checkId}) ON CONFLICT(id) DO NOTHING RETURNING id`;
 if(used.length){
   const child=spawnSync(process.execPath,["scripts/smoke-scanner-rule.mjs"],{stdio:"inherit",timeout:45000});
   await sql`UPDATE builder_bootstrap_once SET result=${child.status===0?"check completed":"check error"} WHERE id=${checkId}`;
 }
}

if(process.env.VERCEL_ENV==="preview"&&process.env.VERCEL_GIT_COMMIT_REF==="feature/ai-scanner-builder-pilot"&&id){
 const sql=previewDb(), audit="audit-existing-scanner-cache-once";
 const used=await sql`INSERT INTO builder_bootstrap_once(id) VALUES(${audit}) ON CONFLICT(id) DO NOTHING RETURNING id`;
 if(used.length){
  try{
   const t=await sql`SELECT to_regclass('public.grouped_daily_payloads') AS daily,to_regclass('public.grouped_daily_bars') AS normalized,to_regclass('public.ticker_fundamentals') AS fundamentals`;
   const [d,b,f]=await Promise.all([
    t[0].daily?sql`SELECT count(*)::int AS days,min(trade_date)::text AS first,max(trade_date)::text AS last FROM grouped_daily_payloads`:[],
    t[0].normalized?sql`SELECT count(DISTINCT trade_date)::int AS days,count(DISTINCT ticker)::int AS tickers,min(trade_date)::text AS first,max(trade_date)::text AS last FROM grouped_daily_bars`:[],
    t[0].fundamentals?sql`SELECT count(*)::int AS rows,count(*) FILTER(WHERE type='CS' AND market_cap>500000000)::int AS eligible,count(*) FILTER(WHERE type='CS' AND market_cap>500000000 AND updated_at>=NOW()-INTERVAL '7 days')::int AS recent FROM ticker_fundamentals`:[]
   ]);
   console.log("Scanner existing cache:",JSON.stringify({grouped:d[0]??null,normalized:b[0]??null,fundamentals:f[0]??null}));
   await sql`UPDATE builder_bootstrap_once SET result='audit completed' WHERE id=${audit}`;
  }catch(e){
   console.log("Scanner existing cache unavailable:",typeof e?.code==="string"&&/^[a-zA-Z0-9_]+$/.test(e.code)?e.code:"unknown");
   await sql`UPDATE builder_bootstrap_once SET result='audit error' WHERE id=${audit}`;
  }
 }
}

if(process.env.VERCEL_ENV==="preview"&&process.env.VERCEL_GIT_COMMIT_REF==="feature/ai-scanner-builder-pilot"&&id){
 const sql=previewDb(), checkId="daily-sample-24-cap-qualified";
 const used=await sql`INSERT INTO builder_bootstrap_once(id) VALUES(${checkId}) ON CONFLICT(id) DO NOTHING RETURNING id`;
 if(used.length){
   const child=spawnSync(process.execPath,["scripts/seed-scanner-daily-sample.mjs"],{stdio:"inherit",timeout:1000000});
   await sql`UPDATE builder_bootstrap_once SET result=${child.status===0?"sample job finished":"sample job stopped"} WHERE id=${checkId}`;
 }
}
