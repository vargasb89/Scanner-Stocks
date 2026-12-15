import test from "node:test";
import assert from "node:assert/strict";
import { breakoutPreset, dipPreset, evaluate, validateRule } from "../lib/scanner-builder.js";
import { evaluateDip } from "../lib/strategies/buy-the-dip.js";

const dates=Array.from({length:210},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10));
const bars=dates.map((date,i)=>({date,open:100,close:100,low:i<200?97:100.5}));
for(const i of [200,201,202,203,204,205,206,207,208,209])
  bars[i]={date:dates[i],open:i>=207?102:100,close:i>=207?101:101.4,low:i===204?100.5:100.8};
const run=(overrides={})=>evaluate(dipPreset,{bars,dates,marketCap:900_000_000,...overrides});
test("preset matches the original candidate and support",()=>{
  const original=evaluateDip({bars,marketCap:900_000_000,session:dates.at(-1),recent:dates.slice(-3)});
  const actual=run();
  assert.equal(actual.status,"candidate");
  assert.equal(actual.status,original.status);
  assert.equal(actual.support,original.support);
});
test("strict market cap and missing bars",()=>{
  assert.equal(run({marketCap:500_000_000}).status,"excluded");
  assert.equal(run({bars:bars.filter((_,i)=>i!==208)}).status,"missing");
});
test("rejects unknown rules and invalid inputs",()=>{
  for(const change of [{minMarketCap:1},{nearPct:null},{smaDays:251},{sql:"SELECT 1"}])
    assert.throws(()=>validateRule({...dipPreset,...change}));
  assert.deepEqual(validateRule(dipPreset),dipPreset);
});
test("custom parameter changes eligibility and unready rules cannot run",()=>{
  const noMatch=evaluate({...dipPreset,nearPct:.2},{bars,dates,marketCap:900_000_000});
  assert.equal(noMatch.status,"excluded");
  assert.throws(()=>evaluate({...dipPreset,ready:false},{bars,dates,marketCap:900_000_000}));
});

test("breakout excludes the current candle from the high and rejects a volume tie",()=>{
  const ds=Array.from({length:253},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10));
  const bs=ds.map((date,i)=>({date,high:i===252?120:100,close:i===252?110:99,volume:i===252?101:100}));
  const check=()=>evaluate(breakoutPreset,{bars:bs,dates:ds,marketCap:800e6}).status;
  assert.equal(check(),"candidate");
  bs[252].volume=100;
  assert.equal(check(),"excluded");
  bs[252].volume=101;
  bs[0].high=undefined;
  assert.equal(check(),"missing");
});
