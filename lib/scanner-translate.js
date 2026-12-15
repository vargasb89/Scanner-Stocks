import { expressionInstructions, expressionSchema, validateExpression } from "./scanner-expression.js";

export async function translate(prompt) {
  const apiKey = process.env.OPENAI_API_KEY || (process.env.VERCEL_ENV === "preview" ? process.env.scanner : undefined);
  const model = process.env.SCANNER_BUILDER_MODEL || "gpt-5.4-mini";
  if (!apiKey)
    return {status:503, error:"Modelo no configurado. Puedes probar con el ejemplo o editar sus parámetros."};
  const response=await fetch("https://api.openai.com/v1/responses",{
    method:"POST", headers:{Authorization:"Bearer "+apiKey,"Content-Type":"application/json"},
    body:JSON.stringify({model,store:false,max_output_tokens:4800,reasoning:{effort:"low"},
      instructions:expressionInstructions,input:prompt,
      text:{format:{type:"json_schema",name:"daily_scanner",strict:true,schema:expressionSchema}}}),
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
  return {status:200,rule:validateExpression(JSON.parse(content))};
}
