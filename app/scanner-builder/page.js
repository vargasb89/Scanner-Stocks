"use client";
import { useState } from "react";
import { Activity, ScanSearch, Sparkles } from "lucide-react";
import s from "../scanner/scanner.module.css";
import v from "./builder.module.css";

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
 const compact=new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2});
 const fmt=(n)=>Number.isFinite(n)?compact.format(n):"—";
 return <main className={s.app}>
   <header className={s.topbar}><a className={s.brand} href="/scanner"><span className={s.mark}><Activity size={33}/></span><span>Momentum Screener<small>PERSONAL WORKSPACE</small></span></a>
     <div className={s.account}><i/>Massive<span className={s.avatar}>BV</span></div></header>
   <nav className={s.nav} aria-label="Principal"><a href="/scanner">Scanner</a><a href="/runs">DayTrade · Corridas</a><a href="/short-squeeze">Short Squeeze</a><a href="/buy-the-dip">Buy the Dip</a><a href="/scanner-builder" className={s.active} aria-current="page">Scanner con IA</a></nav>
   <header className={v.heading}><h1>Scanner con IA</h1><p>Acciones de EE. UU. · Capitalización superior a US$500 M · Velas diarias cerradas</p></header>
   <div className={v.workspace}>
     <section className={s.panel+" "+v.panel}><header className={s.panelHead}><h2><Sparkles size={13}/>Estrategia</h2><span className={s.badge}>PILOTO PRIVADO</span></header>
       <form className={v.promptForm} onSubmit={e=>{e.preventDefault();if(prompt.trim()&&!stage)run();}}>
         <label htmlFor="scanner-prompt">¿Qué acciones quieres encontrar?</label>
         <textarea id="scanner-prompt" rows={4} maxLength={1000} value={prompt} onChange={e=>setPrompt(e.target.value)}
          placeholder="Acciones que cierren por encima del máximo de 52 semanas y negocien el mayor volumen de las últimas 10 ruedas." required/>
         <button className={v.primary} disabled={Boolean(stage)||!prompt.trim()}><ScanSearch size={15}/>Buscar acciones</button>
         {stage&&<p className={v.status} aria-live="polite">{stage}</p>}
         {error&&<p className={s.error} role="alert">{error}</p>}
         {rule&&<div className={v.ruleBlock}>
           <span className={v.sectionLabel}>{rule.ready?"REGLA INTERPRETADA":"REGLA POR ACLARAR"}</span><span>{rule.notes}</span>
           {rule.version===2&&rule.ready&&<><span className={v.sectionLabel}>PSEUDOCÓDIGO</span><pre className={v.ruleCode}>{rule.nodes.map((n,i)=>"#"+(i+1)+" = "+describe(n)).concat("COINCIDE si #"+(rule.root+1)).join("\n")}</pre></>}
         </div>}
       </form>
     </section>
     <section className={s.panel+" "+v.panel} aria-live="polite"><header className={s.panelHead}><h2><Activity size={13}/>Coincidencias</h2><span className={s.badge}>CIERRE DIARIO</span></header>
       {!result?<div className={s.empty}><ScanSearch size={25}/><strong>{stage?"Ejecutando búsqueda":"Sin escaneo todavía"}</strong><p>Escribe una estrategia para buscar en el universo disponible. No necesitas elegir símbolos.</p></div>:
       <div className={v.body}>
         {result.session&&<p>Rueda: {result.session} · Massive · Censo de capitalización: {result.coverage.asOf??"sin fecha"}</p>}
         {result.session>="2026-12-07"&&<p className={s.notice+" "+v.message}>Desde el 7 de diciembre, el volumen diario incluye 23 horas. No se mezclan los dos periodos en una misma comparación.</p>}
         {result.scanned===undefined?<p className={s.notice+" "+v.message}>Universo aún en carga: {result.coverage.roster}/{result.coverage.expected} símbolos censados, {result.coverage.pending} capitalizaciones y {result.coverage.gaps} fechas pendientes. No equivale a cero coincidencias.</p>:
         <><div className={v.resultStats}><div><span>Evaluados</span><strong>{result.scanned}</strong></div><div><span>Coincidencias</span><strong>{result.matched}</strong></div><div><span>Datos insuficientes</span><strong>{result.missing}</strong></div></div>
          {result.mode==="sample"?<p className={s.notice+" "+v.message}>Muestra piloto de {result.scanned} acciones elegibles. No equivale a todo el universo: siguen pendientes {result.coverage.pending} capitalizaciones en el censo.</p>:!result.complete&&<p className={s.notice+" "+v.message}>Cobertura parcial. {result.coverage.unknown} símbolos sin capitalización verificable, aparte de los elegibles con datos insuficientes.</p>}
          {result.matched>result.rows.length&&<p>Primeras {result.rows.length} coincidencias por símbolo.</p>}
          {result.rows.length>0&&<div className={s.scroll}><table className={s.table}><thead><tr><th>Símbolo</th><th>Cierre</th><th>Capitalización</th></tr></thead><tbody>{result.rows.map(row=><tr key={row.ticker}><td><a className={s.ticker} href={"/scanner?ticker="+encodeURIComponent(row.ticker)+"#chart"}><strong>{row.ticker}</strong><small>{row.name}</small></a></td><td>{row.close?.toFixed(2)??"—"}</td><td>{fmt(row.marketCap)}</td></tr>)}</tbody></table></div>}</>}
       </div>}
     </section>
   </div>
   <footer className={s.footer}><span>Fuente: Massive · Vista preliminar</span><span>Solo escaneo · No envía órdenes</span></footer>
 </main>;
}
