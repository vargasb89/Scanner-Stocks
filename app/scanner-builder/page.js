"use client";
import { useState } from "react";

const fields=[
  ["minMarketCap","Capitalización estrictamente superior a (USD)"],
  ["redDays","Velas rojas consecutivas"],
  ["smaDays","Cierre por encima de la SMA (ruedas)"],
  ["supportLookback","Ventana del mínimo pivote previo (ruedas)"],
  ["nearPct","Distancia máxima al pivote (%)"]
];
const labels={candidate:"Cumple",excluded:"No cumple",missing:"Datos insuficientes"};

export default function ScannerBuilder() {
  const [prompt,setPrompt]=useState(""),
    [tickers,setTickers]=useState("AAPL MSFT"), [rule,setRule]=useState(null),
    [data,setData]=useState(null), [error,setError]=useState(""), [busy,setBusy]=useState(false),
    [meta,setMeta]=useState(null);
  async function request(action) {
    setBusy(true); setError(""); setData(null);
    if(action!=="scan"){setRule(null);setMeta(null);}
    try {
      const res=await fetch("/api/scanner-builder",{ method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action,prompt,tickers,rule})});
      const payload=await res.json();
      if(!res.ok) throw new Error(payload.error);
      if(action==="scan") setData(payload);
      else{setRule(payload.rule);setMeta(payload);}
    }catch(e){setError(e.message||"No se pudo completar la consulta.");}
    finally{setBusy(false);}
  }
  return <main style={{maxWidth:820,margin:"2rem auto",padding:"0 1rem",display:"grid",gap:16}}>
    <header><p>Piloto privado · Acciones de EE. UU.</p><h1>Creador de escáneres</h1>
      <p>Describe el filtro, revisa las reglas y prueba con hasta dos símbolos. Solo velas diarias cerradas.</p></header>
    <label>¿Qué quieres encontrar?<br/><textarea rows={4} maxLength={1000} style={{width:"100%"}} value={prompt} onChange={e=>setPrompt(e.target.value)}
      placeholder="Tres velas rojas seguidas, por encima de la SMA200 y cerca de un mínimo previo."/></label>
    <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
      <button disabled={busy||!prompt.trim()} onClick={()=>request("translate")}>Generar reglas con IA</button>
      <button disabled={busy} onClick={()=>request("example")}>Cargar ejemplo Buy the Dip</button>
      <button disabled={busy} onClick={()=>request("breakout")}>Cargar máximo 52 semanas + volumen</button>
    </div>
    {rule&&<section><h2>Reglas para revisar</h2>
      <p>{meta?.mode==="demo"?"Plantilla de prueba":"Propuesta de la IA"} · Versión {meta?.version}</p>
      <p>{rule.notes}</p>
      {rule.ready&&<>
        <fieldset style={{display:"grid",gap:8}}><legend>Filtros</legend>
          {fields.map(([k,name])=><label key={k}>{name}<br/>
            <input type="number" step={k==="nearPct"?".1":"1"} value={rule[k]??""}
              onChange={e=>{const v=e.target.value;setRule(r=>({...r,[k]:v===""?null:Number(v)}));setData(null);}}/>
          </label>)}
          <label><input type="checkbox" checked={rule.breakout52Week} onChange={e=>{setRule(r=>({...r,breakout52Week:e.target.checked}));setData(null);}}/> Cierre por encima del máximo de 52 semanas</label>
          <label><input type="checkbox" checked={rule.maxVolume10} onChange={e=>{setRule(r=>({...r,maxVolume10:e.target.checked}));setData(null);}}/> Mayor volumen de las últimas 10 ruedas</label>
        </fieldset>
        <label>Símbolos (máximo 2)<br/><input value={tickers} onChange={e=>{setTickers(e.target.value);setData(null);}}/></label>
        <p><button disabled={busy||!tickers.trim()} onClick={()=>request("scan")}>Ejecutar escáner</button></p>
      </>}
    </section>}
    {busy&&<p aria-live="polite">Consultando…</p>}
    {error&&<p role="alert">{error}</p>}
    {data&&<section aria-live="polite"><h2>Rueda: {data.session}</h2><p>Fuente: {data.source}</p>
      <ul>{data.rows.map(row=><li key={row.ticker}><strong>{row.ticker}: {labels[row.status]}</strong>. {row.reason}
        {row.close!=null?" Cierre: "+row.close+".":""}{row.sma!=null?" SMA: "+row.sma.toFixed(2)+".":""}
        {row.distancePct!=null?" Distancia al soporte: "+row.distancePct.toFixed(2)+"%.":""}</li>)}</ul>
    </section>}
  </main>;
}
