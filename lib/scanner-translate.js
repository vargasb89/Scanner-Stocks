import { expressionInstructions, expressionSchema, validateExpression } from "./scanner-expression.js";

const {root:_root,...nodeProperties}=expressionSchema.properties;
const modelSchema={...expressionSchema,properties:nodeProperties,required:expressionSchema.required.filter(k=>k!=="root")};
const finalNodeInstructions=`
La última posición de nodes debe ser siempre la condición final booleana; el servidor calcula root.
Usa índices desde cero. Ejemplo completo: volumen de hoy mayor al máximo de las 9 ruedas anteriores:
{"version":2,"ready":true,"notes":"Volumen mayor a las 9 ruedas previas","nodes":[{"op":"field","args":[],"field":"volume","value":null,"period":null},{"op":"max","args":[0],"field":null,"value":null,"period":9},{"op":"lag","args":[1],"field":null,"value":null,"period":1},{"op":"gt","args":[0,2],"field":null,"value":null,"period":null}]}.
Para dos comparaciones, el último nodo combina ambas con and u or. Para no soportado devuelve ready=false y nodes=[].
`;
export async function translate(prompt) {
  const apiKey = process.env.OPENAI_API_KEY || (process.env.VERCEL_ENV === "preview" ? process.env.scanner : undefined);
  const model = process.env.SCANNER_BUILDER_MODEL || "gpt-5.4-mini";
  if (!apiKey)
    return {status:503, error:"Modelo no configurado. Puedes probar con el ejemplo o editar sus parámetros."};
  const response=await fetch("https://api.openai.com/v1/responses",{
    method:"POST", headers:{Authorization:"Bearer "+apiKey,"Content-Type":"application/json"},
    body:JSON.stringify({model,store:false,max_output_tokens:4800,reasoning:{effort:"low"},
      instructions:expressionInstructions+finalNodeInstructions,input:prompt,
      text:{format:{type:"json_schema",name:"daily_scanner",strict:true,schema:modelSchema}}}),
    signal:AbortSignal.timeout(22000)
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
  try {
    const x=JSON.parse(content);
    x.root=x.ready&&Array.isArray(x.nodes)?x.nodes.length-1:null;
    // Null out attributes not used by an operation. Leave the graph,
    // references, lookback and effective operands untouched for validation.
    if(Array.isArray(x.nodes)) x.nodes=x.nodes.map(n=>n&&typeof n==="object"?{
      ...n,field:n.op==="field"?n.field:null,value:n.op==="constant"?n.value:null,
      period:["lag","sma","max","min","sum","std","every","count"].includes(n.op)?n.period:null
    }:n);
    return {status:200,rule:validateExpression(x)};
  }catch(e){
    const known=["Formato de regla inválido.","Un filtro no compatible no puede ejecutarse.","El filtro requiere una condición y hasta 40 pasos.","Una operación referencia un paso inválido.","Los tipos de la regla no cuadran.","Algún parámetro está fuera del rango permitido.","No hay histórico para la capitalización de mercado.","La regla pide más de 300 ruedas de historial.","La regla debe terminar en una condición verdadera o falsa."];
    const reason=known.includes(e?.message)?e.message:"La respuesta del modelo no tenía el formato esperado.";
    console.warn("scanner_builder_invalid_rule",reason);
    return {status:422,error:reason};
  }
}
