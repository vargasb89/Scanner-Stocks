import { policy } from "@/lib/scanner-builder-config";
import { breakoutPreset, dipPreset, evaluate, validateRule } from "@/lib/scanner-builder";
import { validateExpression, evaluateExpression } from "@/lib/scanner-expression";
import { availableThrough, previewDb, scanUniverse } from "@/lib/scanner-universe";

export const runtime = "nodejs";
export const maxDuration = 60;
const format = (payload,status=200) => Response.json(payload,{status,headers:{"Cache-Control":"no-store"}});
const shift = (day,n) => new Date(Date.parse(day+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
let nextScan = 0, nextTranslate = 0;

function isAllowed(request) {
  // This pilot relies on the project's Vercel Authentication. Refuse local,
  // production, and custom hosts; do not expose through an unprotected domain.
  if (process.env.VERCEL_ENV !== "preview" || process.env.SCANNER_BUILDER_ENABLED !== "true") return false;
  const host = new URL(request.url).hostname;
  const exact = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL];
  return host.endsWith(".vercel.app") && exact.includes(host);
}

import { translate } from "@/lib/scanner-translate";

export async function POST(request) {
  if (!isAllowed(request)) return format({error:"Piloto privado no disponible."},404);
  let body;
  try {
    const raw=await request.text();
    if(raw.length>4000) return format({error:"Petición demasiado larga."},413);
    body=JSON.parse(raw);
    if(!body || typeof body!=="object") throw new Error();
  } catch { return format({error:"Petición inválida."},400); }

  if (body.action==="example" || body.action==="breakout") return format({rule:body.action==="breakout"?breakoutPreset:dipPreset,version:policy.version,mode:"demo"});
  if (body.action==="translate") {
    if (typeof body.prompt!=="string" || !body.prompt.trim() || body.prompt.length>policy.maxPromptChars)
      return format({error:"Describe tu scanner en máximo "+policy.maxPromptChars+" caracteres."},400);
    if (Date.now()<nextTranslate) return format({error:"Espera unos segundos antes de volver a generar."},429);
    nextTranslate=Date.now()+8000;
    try { const {status,...data}=await translate(body.prompt.trim()); return format({...data,version:policy.version,mode:"ai"},status); }
    catch { return format({error:"El modelo no devolvió una regla válida."},422); }
  }
  if (body.action!=="scan") return format({error:"Acción inválida."},400);
  let rule;
  try { rule=body.rule?.version===2?validateExpression(body.rule):validateRule(body.rule); }
  catch(e) { return format({error:e.message},400); }
  if(!rule.ready) return format({error:"Aclara la regla antes de correrla."},422);
  if (Date.now()<nextScan) return format({error:"Hay un escaneo reciente. Espera unos segundos y reintenta."},429);
  nextScan=Date.now()+8000;
  try {
    const ceiling=availableThrough(), from=shift(ceiling,-459);
    const sql=previewDb();
    const payload=await scanUniverse({sql,from,to:ceiling,evaluate:(source)=>{
      return rule.version===2?evaluateExpression(rule,source):evaluate(rule,source);
    }});
    return format({...payload,source:"Massive via Neon",version:policy.version});
  } catch(e) {
    if(e?.code==="42P01") return format({complete:false,coverage:null,rows:[],error:"La carga inicial del universo aún no está disponible en Neon Preview."},503);
    console.warn("scanner_builder_universe",typeof e?.code==="string"&&/^[a-zA-Z0-9_]+$/.test(e.code)?e.code:"unknown");
    return format({error:"No se pudo leer el universo en Neon Preview."},503);
  }
}
