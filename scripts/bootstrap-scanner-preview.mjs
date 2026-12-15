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
