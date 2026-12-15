import test from "node:test";
import assert from "node:assert/strict";
import { validateExpression, evaluateExpression } from "../lib/scanner-expression.js";
const n=(op,args=[],field=null,value=null,period=null)=>({op,args,field,value,period});
const rule=(nodes)=>({version:2,ready:true,notes:"Prueba",nodes,root:nodes.length-1});
const dates=Array.from({length:253},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10));
const bars=dates.map((date,i)=>({date,open:111,high:i===252?115:100,low:94,close:i===252?110:99,volume:i===252?201:100}));
const evalRule=(r,b=bars)=>evaluateExpression(validateExpression(r),{bars:b,dates,marketCap:8e8}).status;
test("combines breakout with relative volume without look-ahead",()=>{
  const r=rule([n("field",[],"close"),n("field",[],"high"),n("max",[1],null,null,252),n("lag",[2],null,null,1),n("gt",[0,3]),n("field",[],"volume"),n("sma",[5],null,null,20),n("lag",[6],null,null,1),n("constant",[],null,2),n("mul",[7,8]),n("gt",[5,9]),n("and",[4,10])]);
  assert.equal(evalRule(r),"candidate");
  assert.equal(evalRule(r,bars.map((b,i)=>i===252?{...b,volume:200}:b)),"excluded");
});
test("rejects forward references, excessive lookback and historical cap",()=>{
  for(const bad of [rule([n("gt",[1,1])]),rule([n("field",[],"marketCap"),n("sma",[0],null,null,5),n("gt",[0,1])]),rule([n("field",[],"close"),n("sma",[0],null,null,200),n("lag",[1],null,null,200),n("gt",[0,2])])])
    assert.throws(()=>validateExpression(bad));
});
test("handles absent bars and nonnumeric comparisons without false signals",()=>{
  const r=rule([n("field",[],"volume"),n("max",[0],null,null,9),n("lag",[1],null,null,1),n("gt",[0,2])]);
  assert.equal(evalRule(r,bars.filter((b,i)=>i!==249)),"missing");
  assert.throws(()=>validateExpression(rule([n("field",[],"close")])));
});