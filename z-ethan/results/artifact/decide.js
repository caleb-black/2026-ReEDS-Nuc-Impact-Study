/* Decisions page: one card per open choice, with the question, the background a new reader needs, what each
   option means, live values at the page's settings, what to weigh, and where the choice is set in the code.
   Uses window.UI (index.html), calc.js and KaTeX. Loaded after explain.js; replaces index.html's P.decisions. */
"use strict";
{
const U = window.UI, S = U.S, P = U.P, esc = U.esc, fS = U.fS, cls = U.cls;
const tex = (s, d) => window.katex ? katex.renderToString(s, { displayMode: d, throwOnError: false, output: "html" }) : `<code>${esc(s)}</code>`;
const m = (s, ...v) => tex(String.raw(s, ...v), false);
const M = (s, ...v) => `<div class="eqx">${tex(String.raw(s, ...v), true)}</div>`;
const num = v => `<td class="num ${cls(v)}">${fS(v)}</td>`;
const grid = (cols, rows) => `<div class="tablewrap"><table><thead><tr><th></th>${cols.map(c => `<th class="num">${c}</th>`).join("")}</tr></thead><tbody>${
  rows.map(([lab, vals]) => `<tr><td>${lab}</td>${vals.map(v => typeof v === "string" ? `<td class="num">${v}</td>` : num(v)).join("")}</tr>`).join("")}</tbody></table></div>`;
const led = o => CNP.ledger(U.stOf(o));
const ROWS = L => [
  ["SMR owner (WECC)", L.regions.WECC["owners: SMR (new)"]],
  ["Electricity consumers, WECC", L.regions.WECC["electricity consumers"]],
  ["Electricity consumers, PacifiCorp", L.regions.PacifiCorp["electricity consumers"]],
  ["Electricity consumers, Utah", L.regions.Utah["electricity consumers"]],
  ["Greenhouse gases (WECC)", L.views.ghg],
  ["Health (WECC)", L.views.health],
  ["Net gain to all of WECC (view 2)", L.views.v2]];
const byCols = (labels, Ls, pick = ROWS) => grid(labels, pick(Ls[0]).map((r, i) => [r[0], Ls.map(L => pick(L)[i][1])]));
const unit = () => `2025 $B, present value to 2026, at ${esc(U.setting())}. Positive is a gain.`;
const rate = () => CNP.M.rates[S.rate];


/* ---------- shared decision record ----------
   One document per decision in the artifact's store: decisions/<id> = {id, choice, note, by, at}, where "by" is
   the opaque user id of the last writer. Without the store (signed out, or a local copy of the page) the record
   stays in this browser (index.html's dget/dset). */
const SH = { state: "local", canWrite: null, user: null, cache: {}, timers: {}, error: "", pending: false };
const onDecPage = () => ["#decisions", "#overview"].includes(location.hash);
const typing = () => { const a = document.activeElement; return a && a.tagName === "TEXTAREA" && a.closest("#page"); };
function rerender() {
  if (!onDecPage()) return;
  if (typing()) { SH.pending = true; return; }
  SH.pending = false; U.render();
}
document.addEventListener("focusout", () => setTimeout(() => { if (SH.pending && !typing()) rerender(); }, 250));
(async () => {
  if (!window.claude || typeof window.claude.use !== "function") return;
  const db = await claude.use("db");
  if (!db) return;
  SH.user = await claude.use("user");
  SH.state = "loading"; rerender();
  const timer = setTimeout(() => { if (SH.state === "loading") { SH.state = "local"; SH.error = "The shared record did not answer within 10 seconds; choices stay in this browser."; window.DECSHARED = null; rerender(); } }, 10000);
  try { SH.canWrite = SH.user ? await SH.user.can("data.write") : null; } catch (e) { SH.canWrite = null; }
  const save = (id, v) => db.doc("decisions/" + id).set(v).then(() => { SH.error = ""; }).catch(e => {
    SH.error = "Your change was not saved" + (SH.canWrite === false ? ": you can read the record but not change it." : ": " + (e && e.message || e)); rerender(); });
  window.DECSHARED = {
    get: id => { const v = SH.cache[id]; return v ? { choice: v.choice || undefined, note: v.note || "", by: v.by, at: v.at } : {}; },
    set: (id, v) => {
      const me = SH.me || "";
      const rec = { id, choice: v.choice || null, note: v.note || "", by: me, at: new Date().toISOString() };
      SH.cache[id] = rec;                                   // show the change at once
      clearTimeout(SH.timers[id]);                          // notes are saved after typing pauses
      SH.timers[id] = setTimeout(() => save(id, rec), v.choice !== (SH.saved?.[id]?.choice) ? 0 : 800);
    }
  };
  try { SH.me = SH.user ? await SH.user.id() : ""; } catch (e) { SH.me = ""; }
  db.collection("decisions").onSnapshot(snap => {
    clearTimeout(timer);
    const c = {};
    for (const d of snap.docs) { const v = d.data(); if (v && v.id) c[v.id] = { ...v }; }
    for (const [id, t] of Object.entries(SH.timers)) if (t && SH.cache[id] && !c[id]) c[id] = SH.cache[id];
    SH.saved = c; SH.cache = { ...c }; SH.state = "shared"; rerender();
  }, err => { clearTimeout(timer); SH.state = "local"; window.DECSHARED = null; SH.error = "The shared record could not be read: " + (err && err.message || err) + ". Choices stay in this browser."; rerender(); });
})();
const when = iso => { try { return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }); } catch (e) { return ""; } };
async function names(root) {
  const els = [...root.querySelectorAll("[data-uid]")], ids = [...new Set(els.map(e => e.dataset.uid).filter(Boolean))];
  if (!ids.length || !SH.user) return;
  let ps = {}; try { ps = await SH.user.profiles(ids); } catch (e) {}
  for (const e of els) e.textContent = (ps[e.dataset.uid] && ps[e.dataset.uid].name) || "Someone";
}

/* ---------- content of each decision, keyed by the ids of index.html's DEC ---------- */
const INFO = {
hz: {
  q: "ReEDS stops in 2050, but the SMR starts in 2044 and runs for decades. How should the paper count the years after 2050?",
  bg: `<p>Every run ends in 2050, so the model shows only seven years of the SMR's life (2044–2050). The SMR's construction cost is paid once, in 2044, while its effects (lower prices, fewer gas plants, less CO2) continue every year it runs. If the paper stops in 2050, it counts the effects for seven years but must also cut the cost to match. If it continues past 2050, it must assume what the grid looks like after the model ends.</p>
  <p>The study computes three treatments (Methods, section 7):</p>`,
  opts: {
    A: "Stop in 2050. Each one-time cost (a <i>lump</i>) is spread into equal yearly payments over 30 years with ReEDS's capital recovery factor (CRF), and only the payments up to 2050 count. Effects after 2050 are dropped.",
    B: "Hold each yearly change at its 2050 value until 2080 (30 more years). Lumps count in full in the year they are paid.",
    T: "Continue each yearly change after 2050 on one of 18 shapes (flat, straight line, curve that levels off, fade to zero), for 30 or 60 years. Name the shape, length and carbon treatment in the note."},
  live: () => {
    const A = led({ hz: "A" }), B = led({ hz: "B" }), tails = [];
    for (const tail of [30, 60]) for (let path = 0; path < 18; path++) tails.push(led({ hz: "T", tail, path, carbon: "tonnes" }));
    const lo = ROWS(A).map((_, i) => Math.min(...tails.map(L => ROWS(L)[i][1]))), hi = ROWS(A).map((_, i) => Math.max(...tails.map(L => ROWS(L)[i][1])));
    return grid(["A: stop in 2050", "B: 2050 held to 2080", "Tail paths: lowest", "Tail paths: highest"], ROWS(A).map((r, i) => [r[0], [r[1], ROWS(B)[i][1], lo[i], hi[i]]]));
  },
  weigh: [
    "Horizon A counts the SMR's cost and benefits over the same seven years, but it leaves out most of the plant's life. It shows the smallest effects.",
    "Horizon B is simple to explain. It assumes the 2050 grid stays as it is for 30 years, which no one expects.",
    "The tail paths show how far the result can move. They work best as a range around A or B, not as the headline.",
    "If you choose a tail path, also confirm the slope years. Each path's trend is the least-squares slope over 2044, 2047 and 2050, the solve years after the SMR enters. A slope through 2041 would mix the jump at entry into the trend."],
  code: "Notebook <code>02_ledger</code> computes horizons A and B (<code>ledger.entry_pvs</code>) and every tail path (<code>cnlib/tails.py</code>, constant <code>SLOPE_YEARS</code>). The <code>horizon</code> column of <code>results/ledger/entries.parquet</code> holds each one.",
  more: `<a href="#tails">After 2050</a>, Methods section 7`},
support: {
  q: "On most settings the SMR owner ends with a gain, even though the support was meant to make it break even. Should the paper keep ReEDS's support amount and explain the gain, or re-size the support for each reading?",
  bg: () => {
    const L = led({}), own = L.regions.WECC["owners: SMR (new)"];
    return `<p>The market alone would not build the SMR, so someone must pay its owner a <i>support</i> payment. The study sets the support from ReEDS itself. ReEDS reports a <i>shadow price</i> for the rule that forces the SMR in: the cost to the whole system of forcing one more megawatt. The support is that shadow price times the SMR's size, paid once in 2044:</p>
    ${M`S = \lambda_{2044} \times \text{MW}`}
    <p>ReEDS measures the shadow price in its own accounting. It discounts at 5.36% a year and spreads capital over 30 years. The pages read the results at other discount rates and horizons. At those settings the owner's market earnings no longer exactly cancel the support, so the owner keeps a gain (or a loss). At the current setting the owner keeps <b class="${cls(own)}">${fS(own)}</b> 2025 $B of a support worth ${fS(L.Spv)} 2025 $B (${(100 * own / L.Spv).toFixed(0)}%).</p>
    <p>The alternative re-sizes the support so that the owner breaks even exactly at each setting:</p>
    ${M`S' = -\frac{PV(\text{owner, without support})}{u},\qquad u = PV(\text{one dollar paid in 2044})`}
    <p>The support is a transfer from consumers to the owner. Re-sizing it moves money between those two actors and changes nothing else: the greenhouse-gas, health and view 2 values stay the same.</p>`;
  },
  opts: {
    dual: "Keep the ReEDS support (shadow price × MW). Report the owner's gain and explain that it comes from reading the results at a different rate and horizon than ReEDS used.",
    resized: "Re-size the support for each setting so that the owner gains exactly zero. Consumers then pay less (or more), by the same amount."},
  live: () => byCols(["ReEDS support", "Re-sized support"], [led({ support: "dual" }), led({ support: "resized" })],
    L => [["Support paid (present value)", L.Spv], ...ROWS(L).slice(0, 4), ["Net gain to all of WECC (view 2)", L.views.v2]]),
  weigh: [
    "The ReEDS support is the model's own number, so a reader can trace it. But a reader may take the owner's gain as a real windfall.",
    "Re-sizing gives a clean story (the owner breaks even), but the support then changes with every setting, and it is no longer a ReEDS output.",
    "At 5.36% (the ReEDS rate) the owner's gain is small. Set the discount rate to 5.36% on this page to see it."],
  code: "Python uses the ReEDS support only (<code>cnlib/ledger.py</code>, <code>accounts()</code>; the shadow price is the <code>nuc_smr_dual</code> output, see <code>caleb_nuc_smr_dual_script.txt</code>). Re-sizing exists only on this page (<code>calc.js</code>, <code>ledger()</code>). If you choose it, port those three lines to <code>cnlib/ledger.py</code>.",
  more: `<a href="#ledger">Winners and losers</a> (control "Support size"), Methods section 9`},
own: {
  q: "Who owns the SMR in the paper's retail-rate results: PacifiCorp (in its rate base) or an independent owner who sells under a power purchase agreement (PPA)?",
  bg: `<p>The ledger pages price consumers at wholesale. The retail pages show what customers' bills do. A bill pays the utility's <i>revenue requirement</i>: its costs plus a return on the plants it owns. ReEDS's retail module computes that for every state.</p>
  <p>The retail module assumes the utility owns every new plant. So it puts the SMR's capital cost (depreciation, debt interest, equity return, income tax) into Utah's rates. The public record points the other way. PacifiCorp's only nuclear contract, for TerraPower's Natrium plant at Kemmerer, Wyoming, is a 40-year PPA: TerraPower owns the plant and carries the construction risk, and PacifiCorp's customers pay the contract price through net power costs, shared across PacifiCorp's states (Utah PSC Docket 25-035-55, approved June 1, 2026). No Emery County reactor is in PacifiCorp's 2025 integrated resource plan.</p>
  <p>The study computes both cases. Let ${m`C(t)`} be the SMR's own cost of service, ${m`R(t)`} its market revenue, and ${m`S`} the support:</p>
  ${M`\text{rate base: above-market cost } A(t) = C(t) - R(t)\qquad \text{PPA: } A(t) = S \times CRF,\ 2044\text{–}2073`}`,
  opts: {
    both: "Report both cases: the PPA as the case on record, the rate base as the case the retail module assumes.",
    ppa: "Report the PPA only. It matches PacifiCorp's Kemmerer contract and the ledger's support.",
    rate_base: "Report the rate base only. It matches the retail module as ReEDS ran it."},
  live: () => {
    const r = rate(), k = S.rpayer, rule = S.rule;
    const cs = [["module", "-"], ["rate_base", k], ["ppa", k]].map(([o, kk]) => CNP.retailCase(S.scenario, S.size, o, kk, rule));
    return grid(["Module as run", `Rate base, ${esc(k)}`, `PPA, ${esc(k)}`], ["Utah", "PacifiCorp states", "WECC"].map(g => [`Retail customers, ${g}`, cs.map(c => CNP.retailPV(c, g, r))])) +
      `<p class="note">Gain to retail customers (minus the change in revenue requirement), 2025 $B at ${esc(S.rate)}, 2026–2050 only: the retail module stops in 2050. Payer key ${esc(k)}, cost-split rule "${rule === "net" ? "share cost and benefit" : "share cost only"}".</p>`;
  },
  weigh: [
    "The PPA case matches the ledger: the owner receives the same support that consumers pay.",
    "The rate-base case keeps the retail module's own structure, so it needs no rerun of the module to explain.",
    "In the rate-base case customers pay the capital cost early (the rate base is largest when the plant is new); a level PPA spreads it evenly."],
  code: "<code>cnlib/retail.py</code> (constant <code>CASES</code>) and notebook <code>03_retail</code>. The module reruns that separate the SMR's own cost are made by <code>scripts/retail_rerun.py</code>.",
  more: `<a href="#retail">Retail rates</a>, Methods section 13`, retail: true},
payer: {
  q: "Which of PacifiCorp's states pay the SMR's support?",
  bg: `<p>PacifiCorp serves six states: Utah, Wyoming, Idaho, Oregon, Washington and California. It shares the cost of a generating plant among them with an <i>allocation factor</i> agreed in an inter-state protocol. The study uses the 2020 Protocol's System Generation (SG) factor, December 2024 values: UT 45.1%, OR 26.2%, WY 13.9%, WA 7.5%, ID 6.0%, CA 1.3% (Utah PSC Docket 25-035-47).</p>
  <p>The choice of key moves money only between states. The PacifiCorp and WECC regions contain every paying state, so their totals do not change. Only the Utah results change:</p>
  ${M`\text{Utah consumers' charge} = \text{share}_{UT} \times S`}`,
  opts: {
    SG6: "SG over all six states (Utah pays 45.1%). This is the standard factor for a system generating plant.",
    SG4: "SG over UT, WY, ID and CA only (Utah pays 68.0%). Under the 2020 Protocol, Oregon and Washington exit coal plants. The Kemmerer contract follows \"the Naughton allocation\", and Naughton is a coal plant, so this key is possible.",
    UT_only: "Utah alone (100%). This matches the retail module, which charges the SMR to the state where it sits, and a Utah-only policy."},
  live: () => {
    const Ls = ["SG6", "SG4", "UT_only"].map(p => led({ payer: p })), r = rate(), own = S.own === "module" ? "ppa" : S.own;
    const rc = ["SG6", "SG4", "UT_only"].map(k => CNP.retailCase(S.scenario, S.size, own, k, S.rule));
    return grid(["SG6", "SG4", "Utah alone"], [
      ["Ledger: electricity consumers, Utah", Ls.map(L => L.regions.Utah["electricity consumers"])],
      ["Ledger: electricity consumers, PacifiCorp", Ls.map(L => L.regions.PacifiCorp["electricity consumers"])],
      [`Retail (${own === "ppa" ? "PPA" : "rate base"}): Utah`, rc.map(c => CNP.retailPV(c, "Utah", r))],
      [`Retail (${own === "ppa" ? "PPA" : "rate base"}): PacifiCorp states`, rc.map(c => CNP.retailPV(c, "PacifiCorp states", r))]]) +
      `<p class="note">The retail rows cover 2026–2050 only, because the retail module stops in 2050; they use the cost-split rule "${S.rule === "net" ? "share cost and benefit" : "share cost only"}".</p>`;
  },
  weigh: [
    "SG6 is PacifiCorp's normal practice for a new generating plant.",
    "SG4 depends on how the Naughton allocation is read; the public record does not say which states it covers for Kemmerer.",
    "Utah alone fits a plant that Utah's law requires but the other states do not accept into their rates."],
  code: "<code>cnlib/ledger.py</code>: <code>PAYER_KEYS</code> and <code>payer_shares()</code>. The factors are in <code>data/external/pacificorp_allocation_factors.csv</code> with their sources.",
  more: `<a href="#regions">Zones and regions</a> (payer-key bars), Methods sections 9 and 13`},
rule: {
  q: "When the SMR's cost is shared among PacifiCorp's states, is its energy value shared too?",
  bg: () => {
    const q = CNP.RT.pairs[`${S.scenario}|${S.size}`], i = 2047 - 2026;
    const C = Object.values(q.C).reduce((s, a) => s + a[i], 0);
    return `<p>PacifiCorp shares both the cost of a plant and its energy benefits among its states: the benefits through <i>net power costs</i> (the cost of fuel and purchased power, which a cheap plant lowers). The retail module cannot share the benefit. It credits all of the SMR's energy to Utah, because the plant sits in Utah and Utah buys less power from elsewhere. In 2047 at this setting the SMR's cost of service is ${C.toFixed(0)} 2004 $M and its market revenue is ${q.R[i].toFixed(0)} 2004 $M a year.</p>
    <p>So the study needs a rule for moving the SMR to the other states. With ${m`\text{share}_s`} the payer key and ${m`[s=UT]`} equal to 1 for Utah and 0 otherwise:</p>
    ${M`\text{share cost and benefit: } \Delta RR(s,t) = \Delta RR_{net}(s,t) - C(s,t) + [s=UT]\,R(t) + \text{share}_s \, A(t)`}
    ${M`\text{share cost only: } \Delta RR(s,t) = \Delta RR_{net}(s,t) - C(s,t) + \text{share}_s \, G(t),\quad G = C \text{ (rate base) or } R + S\times CRF \text{ (PPA)}`}
    <p>The six states' total is the same under both rules. Only the split among them changes. With the Utah-alone key both rules equal the module as run.</p>`;
  },
  opts: {
    net: "Share cost and benefit. Utah pays for the energy it is credited with (the market value R); only the cost above market is shared. Each state ends with its share of the cost minus its share of the benefit, as PacifiCorp's allocation does.",
    gross: "Share cost only. The whole cost is shared by the payer key, and the energy credit stays in Utah. Utah then pays its share of the cost and keeps all of the benefit."},
  live: () => {
    const r = rate(), own = S.own === "module" ? "ppa" : S.own, k = S.rpayer;
    const a = CNP.retailCase(S.scenario, S.size, own, k, "net"), b = CNP.retailCase(S.scenario, S.size, own, k, "gross");
    const other = rc => CNP.retailPV(rc, "PacifiCorp states", r) - CNP.retailPV(rc, "Utah", r);
    return grid(["Share cost and benefit", "Share cost only"], [
      ["Retail customers, Utah", [CNP.retailPV(a, "Utah", r), CNP.retailPV(b, "Utah", r)]],
      ["Retail customers, the other five PacifiCorp states", [other(a), other(b)]],
      ["Retail customers, all six PacifiCorp states", [CNP.retailPV(a, "PacifiCorp states", r), CNP.retailPV(b, "PacifiCorp states", r)]]]) +
      `<p class="note">${own === "ppa" ? "PPA" : "Rate base"} case, payer key ${esc(k)}, 2025 $B at ${esc(S.rate)}, 2026–2050.${k === "UT_only" ? " With the Utah-alone key the two rules agree; pick SG6 or SG4 on the Retail rates page to see them differ." : ""}</p>`;
  },
  weigh: [
    "Sharing cost and benefit follows how PacifiCorp actually allocates a plant. It is approximate, because Utah's credit in the module is close to, not exactly, the market revenue R.",
    "Sharing cost only is simpler, but it gives Utah the whole energy value while the other states pay most of the cost.",
    "The Python code implements only \"share cost and benefit\". If you choose the other rule, port it from <code>calc.js</code>."],
  code: "<code>cnlib/retail.py</code> (module docstring and the case function); \"share cost only\" exists only in <code>calc.js</code>, <code>retailCase()</code>.",
  more: `<a href="#split">Cost-split rule</a>, Methods section 13`, retail: true},
allow: {
  q: "California has a cap-and-trade program. Who receives the value of its emission allowances?",
  bg: `<p>California's cap-and-trade program sets a price on CO2 in some years of the runs. A generator in California must hold an allowance for each ton it emits. Who gains from that price depends on who gets the allowances. ReEDS reports the price and the quantities, but not who receives the allowances, so the study must assume it.</p>
  <p>The study computes three treatments. The pages use the first one; notebook 02 computes all three.</p>`,
  opts: {
    free: "Free (the default). The allowances are given to the emitters, so the payments cancel and no entry appears.",
    auctioned: "Auctioned. Emitters pay the allowance price for each ton, and taxpayers (the state) receive the revenue.",
    policy: "California's actual policy. Emitters pay as under \"auctioned\", and 42% of the revenue returns to electricity consumers through the utilities (CARB proceeds, fiscal year 2025–26)."},
  live: null,
  weigh: [
    "California's cap applies to a small part of WECC, so the treatment moves only the California-related entries.",
    "\"Free\" is the simplest and adds no entry; \"policy\" is the closest to California's rules."],
  code: "<code>cnlib/ledger.py</code>: <code>STATE_ALLOWANCE</code>, <code>CA_UTILITY_SHARE</code>, and the <code>allowance</code> argument of <code>gains()</code> (default <code>\"free\"</code>).",
  more: "Methods section 5"},
basis: {
  q: "What dollar value per ton should the paper put on greenhouse-gas emissions, and at what discount rate?",
  bg: `<p>The SMR displaces gas generation, so WECC emits less CO2, methane (CH4) and nitrous oxide (N2O). To compare that with money, the study multiplies each ton avoided by a <i>social cost</i>: the damage one more ton does, in dollars.</p>
  ${M`\text{GHG gain}(t) = -\sum_{g \in \{CO_2, CH_4, N_2O\}} \Delta E_g(t) \times SC_g(t)`}
  <p>Two sets of values exist:</p>
  <ul><li><b>Global, EPA 2023.</b> Damages anywhere in the world (EPA, Report on the Social Cost of Greenhouse Gases, November 2023). It comes at three discount rates; 2.0% is EPA's central rate. For 2025 emissions the CO2 value is $212 per ton (2020 $) at 2.0%.</li>
  <li><b>Domestic, EPA 2019.</b> Damages inside the United States only (EPA's interim values in the 2019 Affordable Clean Energy rule analysis). It comes at 3% and 7%, and it values CO2 only. For 2025 emissions it is $7 (3%) and $1 (7%) per ton (2016 $).</li></ul>
  <p>Federal policy in 2026: Executive Order 14154 withdrew the federal global estimates, OMB memorandum M-25-27 limits any greenhouse-gas analysis to domestic effects, and OMB restored the 2003 Circular A-4, which prescribes 3% and 7% discount rates. Sources: <code>data/external/README.md</code>.</p>
  <p>Each carbon value was computed at one discount rate. The study pairs them: the discount rate for all money matches the carbon value's rate. "Use on the page" sets both.</p>`,
  opts: null,   // from DEC
  optNote: {
    "global EPA2023 1.5%": "Discount rate 1.5%. The highest values.",
    "global EPA2023 2.0%": "Discount rate 2.0%, EPA's central value. The page's default.",
    "global EPA2023 2.5%": "Discount rate 2.5%.",
    "domestic EPA2019 3%": "Discount rate 3%. CO2 only. The 2003 A-4 rate.",
    "domestic EPA2019 7%": "Discount rate 7%. CO2 only. The 2003 A-4 rate."},
  live: () => {
    const bs = Object.keys(CNP.M.bases);
    const Ls = bs.map(b => led({ basis: b, rate: CNP.M.bases[b] }));
    const Lh = bs.map(b => led({ basis: b }));
    return grid(bs.map(b => esc(U.BASISL[b])), [
      ["Discount rate used", bs.map(b => CNP.M.bases[b])],
      ["Greenhouse gases, at the paired rate", Ls.map(L => L.views.ghg)],
      ["Net gain to all of WECC (view 2), at the paired rate", Ls.map(L => L.views.v2)],
      ["SMR owner, at the paired rate", Ls.map(L => L.regions.WECC["owners: SMR (new)"])],
      [`Greenhouse gases, at the page's rate (${esc(S.rate)})`, Lh.map(L => L.views.ghg)]]);
  },
  weigh: [
    "The carbon value decides the sign of the paper's bottom line. With the global values the SMR's climate benefit is far larger than every money transfer; with the domestic values it is small, and the net gain to WECC can turn negative.",
    "The discount rate moves every number, not only carbon (the SMR owner's row shows this). Caleb should agree with the rate, because it changes his results too.",
    "A common choice is to report one value as the headline and the others as a sensitivity."],
  code: "<code>cnlib/ledger.py</code>: <code>SCC_PAIRS</code> (value and its rate) and <code>RATES</code>. The values are in <code>data/external/sc_ghg_epa2023.csv</code> and <code>sc_co2_domestic.csv</code>.",
  more: "Methods sections 8 and 10"},
health: {
  q: "Which air-quality model should value the health effects of the SMR, or should the paper report the range?",
  bg: `<p>Burning less gas and coal also cuts NOx and SO2, which form fine particles (PM2.5) that cause early deaths. ReEDS reports these health damages itself, by the zone that emits, in six variants. Each variant combines one of three air-quality models (AP2, EASIUR, InMAP), which turn emissions into particle concentrations, with one of two studies that turn concentrations into deaths: ACS (American Cancer Society cohort) and H6C (Harvard Six Cities cohort, which gives larger effects).</p>`,
  opts: null,
  live: () => {
    const hs = CNP.M.health, Ls = hs.map(h => led({ health: h }));
    return grid(hs.map(esc), [["Health, WECC", Ls.map(L => L.views.health)], ["Health, PacifiCorp", Ls.map(L => L.regions.PacifiCorp["environment: health"])], ["Health, Utah", Ls.map(L => L.regions.Utah["environment: health"])]]);
  },
  weigh: [
    "With the global carbon values, the health values are small next to the greenhouse-gas values, and the choice changes no conclusion. With the domestic carbon values the two are about the same size, so the choice matters more.",
    "Reporting the range (lowest to highest of the six) is the usual practice when no model is clearly best."],
  code: "<code>cnlib/ledger.py</code>: <code>HEALTH</code>; the data are ReEDS's <code>health_damages_caused_r</code> output.",
  more: "Methods section 8"},
};

/* facts for Caleb to confirm: not choices, but the page states them */
const CONFIRM = [
  ["ReEDS source", "The runs used ReEDS commit <code>0c0ea27</code> with Caleb's changes (source head <code>ba40ec23</code>). That source commit is not available to the other authors, so no one else can rerun the model. Push it, or record every change in the study README."],
  ["Changes to ReEDS", "The study README lists two changes (Huntington build year 2009; Emery County coal retires in 2044) and the nuclear line in the generator database. Confirm that no other change affects the difference between a run and its 0 GW baseline."],
  ["The shadow price", "Methods section 9 reads <code>nuc_smr_dual</code> as 2004 $ per MW in the objective of the 2044 solve (from <code>caleb_nuc_smr_dual_script.txt</code>). Confirm the units, the sign and that the objective's 2044 dollars need no further discounting."]];

/* ---------- page ---------- */
P.decisions = el => {
  const DEC = U.DEC, dget = U.dget, dset = U.dset;
  const who = w => DEC.filter(d => d.who === w);
  el.innerHTML = `<h1>Decisions the authors still need to make</h1>
  <p class="lead">Each card below states one open choice, the background needed to make it, what each option means, and how much it moves the results. Caleb makes the choices about how the SMR is modeled and paid for; Adam makes the choices about valuing the environment. Ethan advises.</p>
  <div class="prose"><p><b>How to record a choice.</b> Pick an option and write the reason in the note. ${SH.state === "shared"
    ? "The choice and the note are saved for everyone who opens this page, with your name and the date. Any author can change them later."
    : "This copy of the page keeps choices in your browser only. Open the page on claude.ai, signed in, to share them; or press \"Copy the record\" at the bottom and send it to the other authors."}
  "Use on the page" applies a choice to every figure, for you only. When a choice is final, also enter it in the table "Open choices" in <code>z-ethan/README.md</code> and change the code where the card says, so the paper and the code agree.</p>
  <p id="dec-sync" class="note"></p></div>`;
  const sync = el.querySelector("#dec-sync");
  sync.textContent = SH.state === "shared" ? (SH.canWrite === false ? "Shared record: you can read it but not change it. Ask the page's owner (Ethan) for edit access." : "Shared record: connected.")
    : SH.state === "loading" ? "Connecting to the shared record…" : "Record kept in this browser.";
  if (SH.error) { const b = document.createElement("div"); b.className = "banner"; b.textContent = SH.error; el.append(b); }
  const tbl = document.createElement("div"); tbl.className = "panel";
  tbl.innerHTML = `<h3>Summary</h3><div class="tablewrap"><table><thead><tr><th>Decision</th><th>Decides</th><th>Recorded choice</th></tr></thead><tbody>${
    DEC.map(d => { const v = dget(d.id); return `<tr><td><a href="#decisions" data-go="${d.id}">${esc(d.title)}</a></td><td>${esc(d.who)}</td><td><span class="pill ${v.choice ? "done" : "open"}">${v.choice ? esc(d.opts.find(o => o[0] === v.choice)?.[1] || v.choice) : "open"}</span>${v.choice && v.by ? ` <span class="note"><span data-uid="${esc(v.by)}">…</span>, ${esc(when(v.at))}</span>` : ""}</td></tr>`; }).join("")}</tbody></table></div>`;
  tbl.addEventListener("click", e => { const g = e.target.dataset?.go; if (g) { e.preventDefault(); document.getElementById("dc-" + g)?.scrollIntoView({ behavior: "smooth" }); } });
  el.append(tbl);
  const ctl = U.controls(["scenario", "size", "hz", "tail", "path", "carbon", "rate", "payer", "own", "rpayer", "rule"]);
  const cap = document.createElement("p"); cap.className = "note"; cap.textContent = "The live tables on each card use these settings. Change them to see how a choice plays out in other scenarios and sizes.";
  el.append(ctl, cap);
  for (const w of ["Caleb", "Adam"]) {
    const h = document.createElement("h2"); h.textContent = `Decisions for ${w}`; h.style.marginTop = "14px"; el.append(h);
    for (const d of who(w)) el.append(card(d, dget, dset));
  }
  const cf = document.createElement("div"); cf.className = "panel";
  cf.innerHTML = `<h2>Facts for Caleb to confirm</h2><p class="note">These are not choices. The pages state them, and only Caleb can confirm them.</p><ol>${CONFIRM.map(([t, b]) => `<li><b>${t}.</b> ${b}</li>`).join("")}</ol>`;
  el.append(cf);
  const b = document.createElement("button"); b.className = "primary"; b.textContent = "Copy the record";
  const msg = document.createElement("span"); msg.className = "note";
  b.addEventListener("click", async () => {
    const txt = DEC.map(d => { const v = dget(d.id); const l = d.opts.find(o => o[0] === v.choice)?.[1]; return `${d.title} (${d.who}): ${l || "open"}${v.note ? " — " + v.note : ""}`; }).join("\n");
    try { await navigator.clipboard.writeText(txt); msg.textContent = "Copied."; } catch (e) { msg.textContent = "Copy was blocked; select the text below."; const pre = document.createElement("pre"); pre.className = "eq"; pre.textContent = txt; el.append(pre); }
  });
  const row = document.createElement("div"); row.style.cssText = "display:flex;gap:10px;align-items:center"; row.append(b, msg); el.append(row);
  names(el);
};

function card(d, dget, dset) {
  const I = INFO[d.id] || {}, v = dget(d.id), c = document.createElement("div");
  c.className = "dcard" + (v.choice ? " done" : ""); c.id = "dc-" + d.id;
  const bg = typeof I.bg === "function" ? I.bg() : (I.bg || "");
  const od = k => (I.opts && I.opts[k]) || (I.optNote && I.optNote[k]) || "";
  let live = "";
  if (I.live) { try { live = `<h4>What it changes</h4>${I.live()}${I.retail ? "" : `<p class="note">${unit()}</p>`}`; } catch (e) { live = `<div class="banner">The live table failed: ${esc(e.message)}</div>`; } }
  c.innerHTML = `<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:baseline"><h3>${esc(d.title)}</h3><span class="pill2">Decides: ${esc(d.who)} · Ethan advises</span></div>
    <div class="prose"><p><b>The question.</b> ${esc(I.q || "")}</p>${bg}</div>
    <h4>Options</h4>
    <div>${d.opts.map(([k, l]) => `<label class="opt"><input type="radio" name="d-${d.id}" value="${esc(k)}" ${v.choice === k ? "checked" : ""}><span><b>${esc(l)}</b>${od(k) ? `<br><span class="od">${od(k)}</span>` : ""}</span></label>`).join("")}</div>
    ${live}
    ${I.weigh ? `<h4>What to weigh</h4><div class="prose"><ul>${I.weigh.map(w => `<li>${w}</li>`).join("")}</ul></div>` : ""}
    <p class="note"><b>Where it is set in the code:</b> ${I.code || "–"}<br><b>Read more:</b> ${I.more || "–"}</p>
    ${v.at && v.by ? `<p class="note">Last recorded by <span data-uid="${esc(v.by)}">…</span> on ${esc(when(v.at))}.</p>` : ""}
    <textarea placeholder="Your choice and the reason (optional)">${esc(v.note || "")}</textarea>
    <div style="display:flex;gap:8px;flex-wrap:wrap">${d.apply ? `<button data-a="apply">Use on the page</button>` : ""}<button data-a="clear">Clear</button></div>`;
  if (SH.state === "shared" && SH.canWrite === false) c.querySelectorAll("input[type=radio], textarea").forEach(x => { x.disabled = true; });
  c.addEventListener("change", e => { if (e.target.name === "d-" + d.id) { dset(d.id, { ...dget(d.id), choice: e.target.value }); c.classList.add("done"); } });
  c.querySelector("textarea").addEventListener("input", e => dset(d.id, { ...dget(d.id), note: e.target.value }));
  c.addEventListener("click", e => {
    const a = e.target.dataset?.a; if (!a) return;
    if (a === "clear") { dset(d.id, {}); U.render(); }
    if (a === "apply") { const ch = dget(d.id).choice; if (ch) { Object.assign(S, d.apply(ch)); U.save(); U.render(); } }
  });
  return c;
}
}
