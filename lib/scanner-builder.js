import { policy } from "./scanner-builder-config.js";

export const dipPreset = Object.freeze({
  ready: true, minMarketCap: 500_000_000, redDays: 3, smaDays: 200,
  supportLookback: 20, nearPct: 1, breakout52Week:false, maxVolume10:false, notes: "Pivote confirmado de las últimas 20 ruedas; distancia máxima de 1%."
});

export const breakoutPreset = Object.freeze({
  ...dipPreset, redDays:null, smaDays:null, supportLookback:null, nearPct:null,
  breakout52Week:true, maxVolume10:true,
  notes:"Cierre por encima del máximo intradía de las 252 ruedas anteriores. Volumen de hoy mayor al de las 9 ruedas anteriores."
});

const fields = ["ready","minMarketCap","redDays","smaDays","supportLookback","nearPct","breakout52Week","maxVolume10","notes"];
const prop = type => ({type:[type,"null"]});
export const schema = {
  type:"object", additionalProperties:false, required:fields,
  properties:{ready:{type:"boolean"},minMarketCap:{type:"integer"},redDays:prop("integer"),
    smaDays:prop("integer"),supportLookback:prop("integer"),nearPct:prop("number"),breakout52Week:{type:"boolean"},maxVolume10:{type:"boolean"},notes:{type:"string"}}
};
const between = (x, lo, hi, integer = false) => Number.isFinite(x) && x >= lo && x <= hi && (!integer || Number.isInteger(x));
export function validateRule(rule) {
  if (!rule || typeof rule !== "object" || Object.keys(rule).length !== fields.length ||
      !fields.every(k => Object.hasOwn(rule,k))) throw new Error("La regla no tiene el formato esperado.");
  const {ready,minMarketCap,redDays,smaDays,supportLookback,nearPct,breakout52Week,maxVolume10,notes} = rule;
  if (typeof ready !== "boolean" || typeof breakout52Week !== "boolean" || typeof maxVolume10 !== "boolean" || typeof notes !== "string" || notes.length > 1200 ||
      !between(minMarketCap,policy.minMarketCap,Number.MAX_SAFE_INTEGER,true) ||
      (redDays !== null && !between(redDays,1,20,true)) ||
      (smaDays !== null && !between(smaDays,2,policy.maxSmaDays,true)) ||
      (supportLookback === null) !== (nearPct === null) ||
      (supportLookback !== null && !between(supportLookback,6,120,true)) ||
      (nearPct !== null && !between(nearPct,.1,10)))
    throw new Error("Algún parámetro está fuera de los límites del piloto.");
  return {ready,minMarketCap,redDays,smaDays,supportLookback,nearPct,breakout52Week,maxVolume10,notes};
}
const validPx = n => Number.isFinite(n) && n > 0;

export function evaluate(rule, {bars, marketCap, dates}) {
  const session = dates.at(-1);
  const count = Math.max(rule.smaDays ?? 0, rule.redDays ?? 0, (rule.supportLookback ?? 0) + 3, rule.breakout52Week ? 253 : 1, rule.maxVolume10 ? 10 : 1);
  const calendar = dates.slice(-count);
  const index = new Map(bars.map(b=>[b.date,b]));
  const rows = calendar.map(d=>index.get(d));
  const base = {session,marketCap:marketCap??null,close:rows.at(-1)?.close??null};
  const result = (status,reason,extra={}) => ({...base,status,reason,...extra});
  if (!rule.ready) throw new Error("Primero aclara la regla.");
  if (!validPx(marketCap)) return result("missing","Capitalización no disponible.");
  if (marketCap <= rule.minMarketCap) return result("excluded","Capitalización por debajo del umbral o igual a él.");
  if (calendar.length !== count || rows.some(b=>!b || !validPx(b.close)))
    return result("missing","Faltan cierres en el calendario de mercado.");
  const last = rows.at(-1);
  if (rule.breakout52Week) {
    const highs=rows.slice(-253,-1).map(b=>b.high);
    if(highs.some(h=>!validPx(h))) return result("missing","Faltan máximos en las 252 ruedas previas.");
    if(last.close<=Math.max(...highs)) return result("excluded","El cierre no supera el máximo de 52 semanas.");
  }
  if (rule.maxVolume10) {
    const volumes=rows.slice(-10).map(b=>b.volume);
    if(volumes.some(v=>!validPx(v))) return result("missing","Faltan volúmenes en las últimas 10 ruedas.");
    if(last.volume<=Math.max(...volumes.slice(0,-1))) return result("excluded","El volumen no supera el de cada una de las 9 ruedas previas.");
  }
  const window = rule.smaDays === null ? [] : rows.slice(-rule.smaDays);
  const sma = window.length ? window.reduce((sum,b)=>sum+b.close,0)/window.length : null;
  if (sma !== null && last.close <= sma) return result("excluded","El cierre no supera la SMA.",{sma});
  if (rule.redDays !== null) {
    const tail=rows.slice(-rule.redDays);
    if (tail.some(b=>!validPx(b.open))) return result("missing","Falta una apertura.",{sma});
    if (!tail.every(b=>b.close<b.open)) return result("excluded","No cumple las velas rojas consecutivas.",{sma});
  }
  if (rule.nearPct !== null) {
    const anchor=rows.length-(rule.redDays??1);
    const start=Math.max(2,rows.length-1-rule.supportLookback);
    const supports=[];
    if (rows.slice(start-2).some(b=>!validPx(b.low))) return result("missing","Faltan mínimos diarios.",{sma});
    for(let i=start;i+2<anchor;i++){
      const b=rows[i], neighbors=[rows[i-2],rows[i-1],rows[i+1],rows[i+2]];
      if(neighbors.every(n=>n.low>b.low)&&!rows.slice(i+1).some(n=>n.close<b.low))
        supports.push({support:b.low,supportDate:b.date,distancePct:100*(last.close-b.low)/b.low});
    }
    supports.sort((a,b)=>a.distancePct-b.distancePct||b.supportDate.localeCompare(a.supportDate));
    const level=supports[0];
    if(!level) return result("excluded","No hay mínimo previo confirmado y vigente.",{sma});
    if(level.distancePct>rule.nearPct+1e-9) return result("excluded","El cierre está fuera de la distancia al mínimo.",{sma,...level});
    return result("candidate","Cumple las reglas diarias.",{sma,...level});
  }
  return result("candidate","Cumple las reglas diarias.",{sma});
}
