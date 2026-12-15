import { cached, validTicker } from "@/lib/market-data";
import { fetchTickerDailyRange, fetchTickerDetails } from "@/lib/massive";
import { sessionCeiling } from "@/lib/strategies/buy-the-dip-data";
import { policy } from "@/lib/scanner-builder-config";
import { breakoutPreset, dipPreset, evaluate, schema, validateRule } from "@/lib/scanner-builder";

export const runtime = "nodejs";
export const maxDuration = 30;
const format = (payload,status=200) => Response.json(payload,{status,headers:{"Cache-Control":"no-store"}});
const shift = (day,n) => new Date(Date.parse(day+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
let nextScan = 0;

function isAllowed(request) {
  // This pilot relies on the project's Vercel Authentication. Refuse local,
  // production, and custom hosts; do not expose through an unprotected domain.
  if (process.env.VERCEL_ENV !== "preview" || process.env.SCANNER_BUILDER_ENABLED !== "true") return false;
  const host = new URL(request.url).hostname;
  const exact = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL];
  return host.endsWith(".vercel.app") && exact.includes(host);
}

async function translate(prompt) {
  const apiKey = process.env.OPENAI_API_KEY || (process.env.VERCEL_ENV === "preview" ? process.env.scanner : undefined);
  const model = process.env.SCANNER_BUILDER_MODEL || "gpt-5.4-mini";
  if (!apiKey)
    return {status:503, error:"Modelo no configurado. Puedes probar con el ejemplo o editar sus parámetros."};
  const response=await fetch("https://api.openai.com/v1/responses",{
    method:"POST", headers:{Authorization:"Bearer "+apiKey,"Content-Type":"application/json"},
    body:JSON.stringify({model,store:false,max_output_tokens:1600,
      instructions:policy.instructions,input:prompt,
      text:{format:{type:"json_schema",name:"daily_scanner",strict:true,schema}}}),
    signal:AbortSignal.timeout(12000)
  });
  if (!response.ok) {
    const err=await response.json().catch(()=>null);
    const rawCode=err?.error?.code;
    const code=typeof rawCode==="string"&&/^[a-z0-9_]{1,60}$/.test(rawCode)?rawCode:"unknown";
    console.warn("scanner_builder_openai", JSON.stringify({status:response.status,code}));
    if(response.status===401) return {status:502,error:"OpenAI no aceptó la clave configurada en Preview."};
    if(code==="insufficient_quota") return {status:429,error:"La cuenta de OpenAI no tiene cuota disponible."};
    if(code==="model_not_found"||response.status===403) return {status:502,error:"El proyecto de OpenAI no tiene acceso al modelo configurado."};
    return {status:response.status===429?429:502,error:"El generador de IA no respondió. Puedes usar una estrategia de ejemplo sin IA."};
  }
  const data=await response.json();
  const content=data.output?.flatMap(item=>item.content??[]).find(item=>item.type==="output_text")?.text;
  if(!content || data.status!=="completed") return {status:422,error:"No se generó una regla completa."};
  return {status:200,rule:validateRule(JSON.parse(content))};
}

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
    try { const {status,...data}=await translate(body.prompt.trim()); return format({...data,version:policy.version,mode:"ai"},status); }
    catch { return format({error:"El modelo no devolvió una regla válida."},422); }
  }
  if (body.action!=="scan") return format({error:"Acción inválida."},400);
  let rule;
  try { rule=validateRule(body.rule); }
  catch(e) { return format({error:e.message},400); }
  if(!rule.ready) return format({error:"Aclara la regla antes de correrla."},422);
  const tickers=[...new Set(String(body.tickers??policy.defaultSymbols).toUpperCase().split(/[\s,;]+/).filter(Boolean))];
  if(!tickers.length || tickers.length>policy.maxSymbols || !tickers.every(validTicker))
    return format({error:"Usa de 1 a "+policy.maxSymbols+" tickers válidos."},400);

  if(Date.now()<nextScan) return format({error:"Espera un minuto antes de otro escaneo con el plan gratuito."},429);
  nextScan=Date.now()+65000;
  try {
    const ceiling=sessionCeiling(new Date()), from=shift(ceiling,-460);
    const ref=await cached("builder-cal:"+ceiling,300000,()=>fetchTickerDailyRange("SPY",from,ceiling));
    const dates=[...new Set(ref.filter(b=>b.date<=ceiling&&b.close>0).map(b=>b.date))].sort();
    const session=dates.at(-1);
    if(!session || session<shift(ceiling,-5)) return format({error:"No hay una rueda cerrada y reciente en la fuente."},503);
    const rows=[];
    for(const ticker of tickers) {
      try {
        const info=await cached("builder-meta:"+ticker,3600000,()=>fetchTickerDetails(ticker));
        if(info.type!=="CS" || info.market!=="stocks" || info.locale!=="us" || info.primary_exchange==="OTC") {
          rows.push({ticker,status:"excluded",reason:"Fuera del universo de acciones ordinarias de EE. UU."});continue;
        }
        let bars=[];
        if(Number.isFinite(info.market_cap) && info.market_cap>rule.minMarketCap)
          bars=ticker==="SPY"?ref:await cached("builder-bars:"+ticker+":"+session,300000,()=>fetchTickerDailyRange(ticker,from,session));
        rows.push({ticker,...evaluate(rule,{bars,marketCap:info.market_cap,dates})});
      } catch(e) {
        if(e.status===429) return format({error:"Massive alcanzó el límite del plan. Reintenta en un minuto."},429);
        rows.push({ticker,status:"missing",reason:e.status===403?"Tu plan no permite leer esta fuente.":"No se pudo verificar el símbolo."});
      }
    }
    return format({session,source:"Massive",rows,version:policy.version});
  } catch(e) {
    return format({error:e.status===429?"Massive alcanzó su límite.":"No pude verificar el calendario con Massive."},e.status===429?429:503);
  }
}
