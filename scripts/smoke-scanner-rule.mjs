import { translate } from "../lib/scanner-translate.js";
import { previewDb, availableThrough, coverage } from "../lib/scanner-universe.js";
const to=availableThrough(),from=new Date(Date.parse(to+"T00:00:00Z")-459*86400000).toISOString().slice(0,10);
const {closed,...c}=await coverage(previewDb(),from,to);
console.log("Scanner smoke coverage:",JSON.stringify({reference:c.asOf,censusRows:c.roster,expected:c.expected,capPending:c.pending,capUnknown:c.unknown,eligibleKnown:c.eligible,marketSessions:closed.length,unloadedDates:c.gaps}));
try{
 const x=await translate("Acciones que tengan el cierre por encima del máximo intradía de las últimas 52 semanas, sin incluir hoy, y cuyo volumen de hoy sea mayor al de cada una de las nueve ruedas anteriores.");
 if(x.status!==200){console.log("Scanner smoke OpenAI:",JSON.stringify({status:x.status,error:x.error}));}
 else{
  const safe=x.rule;
  console.log("Scanner smoke OpenAI:",JSON.stringify({status:x.status,ready:safe.ready,rule:safe.notes,ops:safe.nodes.map(n=>[n.op,n.field,n.period])}));
 }
}catch{console.log("Scanner smoke OpenAI: conexión o formato no verificable.");}
