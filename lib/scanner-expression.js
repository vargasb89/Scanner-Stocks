import {policy} from "./scanner-builder-config.js";

const inputFields = ["open","high","low","close","volume","marketCap"];
const stockOps = {
  field:[[], "n"], constant:[[],"n"], add:[["n","n"],"n"], sub:[["n","n"],"n"],
  mul:[["n","n"],"n"], div:[["n","n"],"n"], pct_change:[["n","n"],"n"],
  gt:[["n","n"],"b"], gte:[["n","n"],"b"], lt:[["n","n"],"b"], lte:[["n","n"],"b"],
  eq:[["n","n"],"b"], and:[["b","b"],"b"], or:[["b","b"],"b"], not:[["b"],"b"],
  lag:[["n"],"n"], sma:[["n"],"n"], max:[["n"],"n"], min:[["n"],"n"], sum:[["n"],"n"],
  std:[["n"],"n"], every:[["b"],"b"], count:[["b"],"n"],
};
const W = new Set(["sma","max","min","sum","std","every","count"]);
const exactKeys = (x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const err=m=>{throw new Error(m);};
const isInt=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
const inRange=(x,max)=>Number.isFinite(x)&&Math.abs(x)<=max;
const fields=["version","ready","notes","nodes","root"];
const nodeKeys=["op","args","field","value","period"];

export const expressionSchema={
  type:"object",additionalProperties:false,required:fields,
  properties:{version:{type:"integer",enum:[2]},ready:{type:"boolean"},notes:{type:"string"},root:{type:["integer","null"]},
    nodes:{type:"array",items:{type:"object",additionalProperties:false,required:nodeKeys,properties:{
      op:{type:"string",enum:Object.keys(stockOps)},args:{type:"array",items:{type:"integer"}},
      field:{type:["string","null"],enum:[null,...inputFields]},value:{type:["number","null"]},period:{type:["integer","null"]}
    }}}
  }
};

export const expressionInstructions=policy.instructions.split("Campos:")[0]+
`Devuelve un árbol de expresión como lista de nodos topológicamente ordenados. Versión 2.
Cada nodo tiene op, args (índices previos de base 0), field, value y period. Los parámetros no usados son null. root es índice de condición booleana.
Campos: open, high, low, close, volume (acciones negociadas en la rueda), marketCap (USD al momento actual, sin histórico).
Nodos hoja: field con field y args=[], constant con value y args=[].
Operadores numéricos binarios: add, sub, mul, div, pct_change (primer operando vs segundo, resultado en porcentaje).
Comparaciones numéricas gt, gte, lt, lte, eq. Booleanos and, or, not. Puedes anidarlos.
lag mueve un valor numérico N ruedas atrás. Ventanas numéricas sma, max, min, sum, std poblacional, y booleanas every, count; incluyen el día evaluado.
Ejemplo: romper el máximo previo de 52 semanas es close > lag(max(high, 252), 1). Máximo volumen en 10 días es volume > lag(max(volume, 9), 1).
Tres velas rojas seguidas: every(close < open, 3). Volumen relativo 2×: volume > mul(lag(sma(volume,20),1),2).
La plataforma exige capitalización mayor a US$500 millones aunque la regla no la mencione. No inventes datos. No se admiten fundamentales salvo capitalización actual, noticias ni intradía.
Si no es posible representar todo el filtro, ready=false, nodes=[], root=null; explica el dato o el operador faltante en notes. No elimines una condición sin avisar.
Muestra en notes la regla que interpretaste y los supuestos. Usa máximo 40 nodos, ventana por operador hasta 253 ruedas y hasta 300 ruedas acumuladas.`;

export function validateExpression(x){
  if(!exactKeys(x,fields)||x.version!==2||typeof x.ready!=="boolean"||typeof x.notes!=="string"||x.notes.length>1400||!Array.isArray(x.nodes))
    err("Formato de regla inválido.");
  if(!x.ready){
    if(x.root!==null||x.nodes.length!==0)err("Un filtro no compatible no puede ejecutarse.");
    return x;
  }
  if(!x.nodes.length||x.nodes.length>40||!isInt(x.root,0,x.nodes.length-1))err("El filtro requiere una condición y hasta 40 pasos.");
  const out=[];
  for(const [i,n] of x.nodes.entries()){
    if(!exactKeys(n,nodeKeys)||!Object.hasOwn(stockOps,n.op)||!Array.isArray(n.args)||n.args.some(j=>!isInt(j,0,i-1)))err("Una operación referencia un paso inválido.");
    const [sig,t]=stockOps[n.op];
    if(n.args.length!==sig.length||n.args.some((j,k)=>out[j].t!==sig[k]))err("Los tipos de la regla no cuadran.");
    const periodOp=n.op==="lag"||W.has(n.op);
    if((n.op==="field"? !inputFields.includes(n.field):n.field!==null)||
       (n.op==="constant"? !inRange(n.value,1e15):n.value!==null)||
       (periodOp? !isInt(n.period,1,253): n.period!==null))err("Algún parámetro está fuera del rango permitido.");
    const cap=n.field==="marketCap"||n.args.some(j=>out[j].cap);
    if(periodOp&&cap)err("No hay histórico para la capitalización de mercado.");
    const back=Math.max(0,...n.args.map(j=>out[j].back))+(n.op==="lag"?n.period:W.has(n.op)?n.period-1:0);
    if(back>299)err("La regla pide más de 300 ruedas de historial.");
    out.push({t,cap,back});
  }
  if(out[x.root].t!=="b")err("La regla debe terminar en una condición verdadera o falsa.");
  return x;
}

export function evaluateExpression(rule,{bars,dates,marketCap}){
  const session=dates.at(-1), idx=new Map(bars.map(b=>[b.date,b]));
  const close=idx.get(session)?.close??null, base={session,marketCap:marketCap??null,close};
  const result=(status,reason)=>({...base,status,reason});
  if(!rule.ready)err("La regla requiere aclaración.");
  if(!Number.isFinite(marketCap)||marketCap<=0)return result("missing","Capitalización no disponible.");
  if(marketCap<=policy.minMarketCap)return result("excluded","Capitalización de US$500 millones o menos.");
  if(!session||close===null)return result("missing","Falta la vela de la última rueda cerrada.");
  const memo=new Map();
  function ev(i,at){
    if(at<0)return null;
    const key=i+":"+at;
    if(memo.has(key))return memo.get(key);
    const n=rule.nodes[i], arg=(j)=>ev(n.args[j],at);
    let v=null;
    if(n.op==="field"){
      const a=n.field==="marketCap"?marketCap:idx.get(dates[at])?.[n.field];
      v=Number.isFinite(a)&&a>0?a:null;
      if(n.field==="volume" && ((dates[at]>="2026-12-07")!==(session>="2026-12-07"))) v=null;
    }else if(n.op==="constant")v=n.value;
    else if(n.op==="lag")v=ev(n.args[0],at-n.period);
    else if(W.has(n.op)){
      const a=Array.from({length:n.period},(_,k)=>ev(n.args[0],at-k));
      if(!a.includes(null)){
        const total=()=>a.reduce((q,x)=>q+x,0);
        if(n.op==="sma")v=total()/a.length;
        if(n.op==="sum")v=total();
        if(n.op==="max")v=Math.max(...a);
        if(n.op==="min")v=Math.min(...a);
        if(n.op==="std"){const m=total()/a.length;v=Math.sqrt(a.reduce((q,x)=>q+(x-m)**2,0)/a.length);}
        if(n.op==="every")v=a.every(Boolean);
        if(n.op==="count")v=a.filter(Boolean).length;
      }
    }else{
      const a=arg(0),b=n.args.length===2?arg(1):null;
      if(n.op==="and")v=a===false||b===false?false:a===null||b===null?null:true;
      else if(n.op==="or")v=a===true||b===true?true:a===null||b===null?null:false;
      else if(n.op==="not")v=a===null?null:!a;
      else if(a!==null&&b!==null)switch(n.op){
        case "add":v=a+b;break; case "sub":v=a-b;break;case "mul":v=a*b;break;
        case "div":v=b===0?null:a/b;break;case "pct_change":v=b===0?null:100*(a/b-1);break;
        case "gt":v=a>b;break;case "gte":v=a>=b;break;case "lt":v=a<b;break;
        case "lte":v=a<=b;break;case "eq":v=a===b;break;
      }
    }
    if(typeof v==="number"&&!Number.isFinite(v))v=null;
    memo.set(key,v);return v;
  }
  const yes=ev(rule.root,dates.length-1);
  return yes===null?result("missing","Faltan datos para calcular una parte de la regla."):
    yes?result("candidate","Cumple la regla diaria."):result("excluded","No cumple la regla diaria.");
}
