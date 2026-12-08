/* Ledger and retail arithmetic for the review page. Mirrors cnlib/ledger.py, cnlib/tails.py and cnlib/retail.py.
   Inputs are annual differences in 2004 $M (data/core.json, data/retail.json); present values are 2025 $B to 2026. */
"use strict";
const CNP = (() => {
  let M = null, P = null, RT = null;
  const Y0 = 2026, NA = 25;                       // horizon A: 2026-2050
  const init = (core, retail) => { M = core.meta; P = core.pairs; RT = retail; };

  /* ---- horizons ---- */
  // hz = {kind:"A"} | {kind:"B"} | {kind:"T", tail, shape, k, h, carbon}
  const len = hz => hz.kind === "A" ? NA : hz.kind === "B" ? 55 : NA + hz.tail;
  const slope = f => (f[24] - f[18]) / 6;        // OLS slope over 2044, 2047, 2050
  function tailVals(v0, b, hz) {
    const out = [];
    for (let u = 1; u <= hz.tail; u++) {
      if (hz.shape === "flat") out.push(v0);
      else if (hz.shape === "straight") out.push(v0 + hz.k * b * u);
      else if (hz.shape === "damped") { const tau = hz.h / Math.log(2); out.push(v0 + hz.k * b * tau * (1 - Math.exp(-u / tau))); }
      else if (hz.shape === "fade") out.push(v0 * (1 - u / hz.tail));
    }
    return out;
  }
  function extend(f, hz) {
    if (hz.kind === "A") return f.slice();
    if (hz.kind === "B") return f.concat(Array(30).fill(f[NA - 1]));
    return f.concat(tailVals(f[NA - 1], slope(f), hz));
  }
  function lumps(l, hz) {
    const out = Array(len(hz)).fill(0);
    if (!l) return out;
    for (const [ts, v] of Object.entries(l)) {
      const t = +ts;
      if (hz.kind === "A") { for (let y = t + 1; y <= Math.min(t + 30, 2050); y++) out[y - Y0] += v * M.crf; }
      else out[t - Y0] += v;
    }
    return out;
  }
  const add = (a, b) => a.map((v, i) => v + (b[i] || 0));
  const scale = (a, s) => a.map(v => v * s);
  const row = (r, hz) => r ? add(extend(r.f, hz), lumps(r.l, hz)) : Array(len(hz)).fill(0);
  const pv = (a, rate) => a.reduce((s, v, i) => s + v / Math.pow(1 + rate, i), 0) * M.to2025 / 1000;
  const unitLump = (hz, rate) => pv(lumps({ [M.smr_year]: 1 }, hz), rate);

  /* ---- greenhouse gases (WECC) ---- */
  function ghg(p, hz, basis) {
    const scc = g => M.scc[basis][g];
    const n = len(hz);
    if (hz.kind === "T" && hz.carbon === "dollar") {
      const a = Array(NA).fill(0);
      for (const g of ["CO2", "CH4", "N2O"]) p.em[g].forEach((v, i) => { a[i] -= v * scc(g)[i]; });
      return extend(a, hz);
    }
    const out = Array(n).fill(0);
    for (const g of ["CO2", "CH4", "N2O"]) extend(p.em[g], hz).forEach((v, i) => { out[i] -= v * scc(g)[i]; });
    return out;
  }

  /* ---- ledger of one pair ---- */
  const REGION_SHARE = (payer, region) => region === "Utah" ? (M.payers[payer].UT || 0) : 1;
  // st: {scenario, size, hz, rate, basis, health, payer, support: "dual"|"resized"}
  function ledger(st) {
    const p = P[`${st.scenario}|${st.size}`];
    const r = st.rate, hz = st.hz;
    const ownerEx = pv(row(p.WECC["owners: SMR (new)"], hz), r);
    const u = unitLump(hz, r);
    const S = st.support === "resized" ? -ownerEx / u : p.S;
    const res = { S, Spv: S * u, regions: {} };
    for (const reg of ["Utah", "PacifiCorp", "WECC"]) {
      const a = {};
      for (const [k, v] of Object.entries(p[reg])) if (!k.startsWith("health: ")) a[k] = pv(row(v, hz), r);
      a["owners: SMR (new)"] = (a["owners: SMR (new)"] || 0) + S * u;
      a["electricity consumers"] = (a["electricity consumers"] || 0) - REGION_SHARE(st.payer, reg) * S * u;
      a["environment: health"] = pv(row(p[reg]["health: " + st.health], hz), r);
      if (reg === "WECC") a["environment: GHG"] = pv(ghg(p, hz, st.basis), r);
      res.regions[reg] = a;
    }
    const w = res.regions.WECC, sum = f => Object.entries(w).filter(([k]) => f(k)).reduce((s, [, v]) => s + v, 0);
    const env = w["environment: GHG"] + w["environment: health"];
    const v1 = sum(k => k === "electricity consumers" || k === "taxpayers") + env;
    const foreign = sum(k => k.startsWith("foreign"));
    const v2 = pv(row(p.sc, hz), r) + env - foreign;
    const pi = sum(k => k.startsWith("owners: ") || k === "gas producers" || k === "network");
    res.views = { v1, v2, pi, env, ghg: w["environment: GHG"], health: w["environment: health"], C3: v2 - v1 - pi, foreign };
    return res;
  }

  /* ---- one actor's annual series, for the worked example ---- */
  // Returns the flow, lump and support series (2004 $M per year) on the horizon's years; their sum discounted is
  // the actor's present value in ledger().
  function parts(st, region, actor) {
    const p = P[`${st.scenario}|${st.size}`], hz = st.hz, n = len(hz), z = Array(n).fill(0);
    const S = ledger(st).S;
    let flow = z.slice(), lump = z.slice(), sup = z.slice();
    if (actor === "environment: GHG") flow = ghg(p, hz, st.basis);
    else if (actor === "environment: health") flow = extend(p[region]["health: " + st.health].f, hz);
    else if (p[region][actor]) { flow = extend(p[region][actor].f, hz); lump = lumps(p[region][actor].l, hz); }
    if (actor === "owners: SMR (new)") sup = lumps({ [M.smr_year]: S }, hz);
    if (actor === "electricity consumers") sup = lumps({ [M.smr_year]: -REGION_SHARE(st.payer, region) * S }, hz);
    return { years: Array.from({ length: n }, (_, i) => Y0 + i), flow, lump, sup, S };
  }

  /* ---- retail ---- */
  const YR = Array.from({ length: NA }, (_, i) => Y0 + i);
  // own: "module" | "rate_base" | "ppa"; rule: "net" (share cost and benefit) | "gross" (share cost, benefit stays in UT)
  function retailCase(scenario, size, own, payer, rule) {
    const q = RT.pairs[`${scenario}|${size}`];
    const C = Array(NA).fill(0);
    Object.values(q.C).forEach(a => a.forEach((v, i) => { C[i] += v; }));
    const out = {};
    for (const s of RT.states) {
      let d = q.net[s].slice();
      if (own !== "module") {
        const share = M.payers[payer][s] || 0;
        if (s === "UT") d = d.map((v, i) => v - C[i]);
        let A;
        if (rule === "net") {
          A = own === "rate_base" ? C.map((v, i) => v - q.R[i]) : q.Sann;
          if (s === "UT") d = d.map((v, i) => v + q.R[i]);
        } else A = own === "rate_base" ? C : q.R.map((v, i) => v + q.Sann[i]);
        d = d.map((v, i) => v + share * A[i]);
      }
      out[s] = d;
    }
    return { states: out, C, R: q.R, Sann: q.Sann, comp: q.C };
  }
  const PAC = ["UT", "WY", "ID", "OR", "WA", "CA"];
  const regionStates = reg => reg === "Utah" ? ["UT"] : reg === "PacifiCorp states" ? PAC : RT.states;
  function retailPV(rc, reg, rate) {
    const a = Array(NA).fill(0);
    for (const s of regionStates(reg)) rc.states[s].forEach((v, i) => { a[i] -= v; });
    return pv(a, rate);
  }
  const rateChange = (rc, scenario, s, year) => rc.states[s][year - Y0] / RT.load[scenario][s][year - Y0] * M.to2025 / 10;

  return { init, ledger, parts, lumps, retailCase, retailPV, rateChange, pv, row, extend, ghg, len, unitLump, YR, PAC,
    get M() { return M; }, get P() { return P; }, get RT() { return RT; } };
})();
if (typeof module !== "undefined") module.exports = CNP;
