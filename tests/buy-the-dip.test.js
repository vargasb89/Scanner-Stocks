import test from "node:test";
import assert from "node:assert/strict";
import { evaluateDip } from "../lib/strategies/buy-the-dip.js";
import { parseDipParams, sessionCeiling } from "../lib/strategies/buy-the-dip-data.js";

function fixture() {
  const bars = Array.from({length:220}, (_, i) => ({
    date: new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10),
    open: 70 + i/7, close: 70.1 + i/7, low: 69.9 + i/7
  }));
  bars[210].low = 99;
  bars.slice(-3).forEach((_, i) => Object.assign(bars[217+i],{open:102-i/2,close:100.5-i/2,low:99.1-i/10}));
  return { bars, session:bars.at(-1).date, marketCap:1e9, recent:bars.slice(-3).map(b=>b.date) };
}

test("identifica candidato y reporta el mínimo previo", () => {
  const r = evaluateDip(fixture());
  assert.equal(r.status,"candidate");
  assert.equal(r.support,99);
  assert.ok(r.close > r.sma200);
  assert.ok(r.distancePct > .5 && r.distancePct < .6);
});
test("excluye un doji, cap exactamente 500 M y un soporte roto por cierre", () => {
  const a = fixture(); a.bars.at(-1).open = a.bars.at(-1).close;
  assert.match(evaluateDip(a).reason,/rojas/);
  assert.match(evaluateDip({...fixture(),marketCap:5e8}).reason,/Capitalización/);
  const b = fixture(); b.bars.at(-2).close = 98.9;
  assert.match(evaluateDip(b).reason,/vigente/);
});
test("no usa un pivot que solo se confirma durante la racha", () => {
  const a = fixture(); a.bars[210].low = 99.9; a.bars[216].low = 98;
  assert.equal(evaluateDip(a).status,"excluded");
});
test("no convierte falta de datos en candidato", () => {
  const a = fixture(); a.bars.splice(-2,1);
  assert.match(evaluateDip(a).reason,/tres ruedas/);
  assert.equal(evaluateDip({...fixture(),marketCap:null}).status,"missing");
  const b=fixture(); b.bars=b.bars.slice(-199);
  assert.equal(evaluateDip(b).status,"missing");
});
test("hace cumplir el límite de distancia", () => {
  assert.equal(evaluateDip({...fixture(), nearPct:.5}).status,"excluded");
});
test("valida solicitud y trata la hora de corte en Nueva York", () => {
  assert.deepEqual(parseDipParams(new URLSearchParams({tickers:"nvda, NVDA  AMD"})).tickers,["NVDA","AMD"]);
  assert.ok(parseDipParams(new URLSearchParams({tickers:"../../AAPL"})).error);
  assert.ok(parseDipParams(new URLSearchParams({nearPct:"0"})).error);
  assert.equal(sessionCeiling(new Date("2026-06-12T20:59:00Z")),"2026-06-11");
  assert.equal(sessionCeiling(new Date("2026-06-12T21:00:00Z")),"2026-06-12");
});
