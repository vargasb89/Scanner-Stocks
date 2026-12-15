"use client";
import { useState } from "react";

const ops={add:"+",sub:"−",mul:"×",div:"÷",pct_change:"variación % de",gt:">",gte:"≥",lt:"<",lte:"≤",eq:"=",and:"Y",or:"O",not:"NO",lag:"Desplazar",sma:"Media",max:"Máximo",min:"Mínimo",sum:"Suma",std:"Desviación estándar",every:"Todas cumplen",count:"Contar"};
const fieldNames={open:"Apertura",high:"Máximo",low:"Mínimo",close:"Cierre",volume:"Volumen negociado",marketCap:"Capitalización"};
function describe(n){
  if(n.op==="constant") return String(n.value);
  if(n.op==="field") return fieldNames[n.field]??n.field;
  const p=n.args.map(i=>"#"+(i+1));
  if(["add","sub","mul","div","gt","gte","lt","lte","eq","and","or"].includes(n.op))return p.join(" "+ops[n.op]+" ");
  return (ops[n.op]??n.op)+" "+p.join(" vs. ")+(n.period!==null?" · "+n.period+" ruedas":"");
}
async function call(body){
  const res=await fetch("/api/scanner-builder",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const p=await res.json();if(!res.ok)throw new Error(p.error);return p;
}
export default function ScannerBuilder(){
 const [prompt,setPrompt]=useState(""),[rule,setRule]=useState(null),[result,setResult]=useState(null),
   [error,setError]=useState(""),[stage,setStage]=useState("");
 async function run(){
   setStage("Interpretando tu filtro…");setRule(null);setResult(null);setError("");
   try{
     const {rule}=await call({action:"translate",prompt});setRule(rule);
     if(rule.ready){setStage("Buscando en el universo…");setResult(await call({action:"scan",rule}));}
   }catch(e){setError(e.message||"No se pudo completar el escaneo.");}
   finally{setStage("");}
 }
 return <main style={{maxWidth:820,margin:"2rem auto",padding:"0 1rem",display:"grid",gap:16}}>
   <header><p>Piloto privado · Acciones de EE. UU. · Capitalización &gt; US$500 M</p><h1>Creador de escáneres</h1>
    <p>Escribe qué quieres encontrar. La IA arma la regla y el escáner busca en el universo disponible, sin que elijas los símbolos.</p></header>
   <label>¿Qué quieres encontrar?<br/><textarea rows={4} maxLength={1000} style={{width:"100%"}} value={prompt} onChange={e=>setPrompt(e.target.value)}
     placeholder="Acciones que cierren por encima del máximo de 52 semanas y negocien el mayor volumen de las últimas 10 ruedas."/></label>
   <p><button disabled={Boolean(stage)||!prompt.trim()} onClick={run}>Buscar acciones</button></p>
   {stage&&<p aria-live="polite">{stage}</p>}
   {rule&&<section><h2>{rule.ready?"Regla interpretada":"La regla necesita una aclaración"}</h2><p>{rule.notes}</p>
     {rule.version===2&&rule.ready&&<><h3>Pseudocódigo</h3><pre style={{whiteSpace:"pre-wrap"}}>{rule.nodes.map((n,i)=>"#"+(i+1)+" = "+describe(n)).concat("COINCIDE si #"+(rule.root+1)).join("\n")}</pre></>}</section>}
   {error&&<p role="alert">{error}</p>}
   {result&&<section aria-live="polite"><h2>Resultados</h2>
     {result.session&&<p>Rueda: {result.session} · Datos de Massive · Censo de capitalización: {result.coverage.asOf??"sin fecha"}</p>}
     {result.session>="2026-12-07"&&<p>Desde el 7 de diciembre el volumen diario incluye 23 horas. Una condición que combine ambos regímenes queda sin datos comparables.</p>}
     {result.scanned===undefined?
       <p>El universo aún no está listo. {result.coverage.roster}/{result.coverage.expected} símbolos censados, {result.coverage.pending} pendientes de capitalización y {result.coverage.gaps} fechas pendientes. No es un resultado de cero coincidencias.</p>:
       <><p>{result.scanned} símbolos elegibles evaluados · {result.matched} coincidencias.</p>
       {!result.complete&&<p>Cobertura parcial: {result.missing} símbolos elegibles con datos insuficientes y {result.coverage.unknown} símbolos sin capitalización verificable.</p>}
       {result.matched>result.rows.length&&<p>Mostrando las primeras {result.rows.length} coincidencias por símbolo.</p>}
       <ul>{result.rows.map(row=><li key={row.ticker}><strong>{row.ticker}</strong>{row.name?" · "+row.name:""}{row.close!=null?" · Cierre: "+row.close:""}</li>)}</ul></>}
   </section>}
 </main>;
}
