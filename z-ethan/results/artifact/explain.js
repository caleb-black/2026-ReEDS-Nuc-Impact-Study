/* Explanatory pages of the review page: Start here, Who pays whom, Zones and regions, Methods.
   Uses the helpers that index.html puts on window.UI, the arithmetic in calc.js, and KaTeX for equations. */
"use strict";
{
const U = window.UI, S = U.S, P = U.P, esc = U.esc, fS = U.fS, f2 = U.f2, cls = U.cls;
const tex = (s, d) => window.katex ? katex.renderToString(s, { displayMode: d, throwOnError: false, output: "html" }) : `<code>${esc(s)}</code>`;
const m = (s, ...v) => tex(String.raw(s, ...v), false);           // inline equation
const M = (s, ...v) => `<div class="eqx">${tex(String.raw(s, ...v), true)}</div>`;   // display equation
const tbl = (head, rows) => `<div class="tablewrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const sec = (id, title, body) => `<section class="prose" id="${id}"><h2>${title}</h2>${body}</section>`;
const WECC_ONLY = new Set(["gas producers", "network", "taxpayers"]);

/* ======================================================================================= Start here */
P.start = el => {
  const M0 = CNP.M, nS = U.SC.length, nZ = M0.sizes.length, r = M0.rates[S.rate];
  const d40 = 1 / Math.pow(1 + r, 2040 - 2026);
  el.innerHTML = `<h1>Start here: what the study measures and how each number is made</h1>
  <p class="lead">This page explains the study from the beginning. It assumes you know what a power plant and an electricity bill are, and nothing else. Each later page links back to the ideas here.</p>
  ${sec("q", "1. The question", `<p>A state can require a utility to build a power plant that the market would not build on its own. This study looks at such a requirement for a small modular reactor (SMR), a new type of nuclear plant, in Utah. Such a requirement helps some groups and hurts others. Consumers may pay a subsidy but see lower wholesale prices. Owners of competing gas plants sell less power. Emissions fall, which helps people breathing the air and the climate.</p>
  <p>The study asks one question: <b>if an SMR is required in Utah, who gains, who loses, and by how much?</b> It answers in dollars, for each group of people (an <i>actor</i>), and for three areas: Utah, PacifiCorp's service area, and the whole Western grid (WECC).</p>`)}
  ${sec("exp", "2. The experiment", `<p>The numbers come from ReEDS, the Regional Energy Deployment System. ReEDS is a capacity expansion model from the National Renewable Energy Laboratory. A capacity expansion model chooses which power plants and transmission lines to build and how to run them, so that demand is met at the lowest total cost. ReEDS makes these choices for every few years ("solve years") from today to 2050.</p>
  <p>Caleb ran ReEDS ${nS * nZ + nS} times. He used ${nS} scenarios (reference, low load, high load, low gas price, conservative SMR cost, advanced solar) and ${nZ + 1} SMR sizes (0, ${M0.sizes.join(", ")} GW). In each run with an SMR, the model must build that many gigawatts of SMR in zone p25 (central Utah) in 2044. A gigawatt (GW) is 1,000 megawatts (MW).</p>
  <p>Each run is compared with the 0 GW run of the same scenario, its <i>baseline</i>. The two runs are identical before 2044, because every run of a scenario starts from one shared run, the <i>trunk</i>. The trunk is the 0.5 GW run; Caleb solved it through 2041 and kept the model's saved state. Every other size, including 0 GW, is a copy of the trunk with the SMR size changed, and it resumes in 2044 (<code>branch_from_trunk.py</code> in the study repo). So any difference between a run and its baseline is caused by the SMR. One run and its baseline form a <i>pair</i>; there are ${nS * nZ} pairs.</p>`)}
  <figure class="fig"><div class="fig-head"><span class="fig-no">Figure S1</span><h3>A pair: one run with an SMR against its 0 GW baseline</h3></div>${pairSVG()}
  <figcaption>Both runs share every result before 2044. From 2044 the run must hold the SMR, and ReEDS re-optimizes everything else around it. The study reads the difference (run minus baseline) in every solve year. Dots mark the solve years 2026–2050.</figcaption></figure>
  ${sec("steps", "3. How one number is made", `<p>Every number on these pages goes through the same seven steps. The Methods page gives the equations for each.</p>
  <ol class="steps">${[
    ["Read the runs", "Read ReEDS's output tables (prices, quantities, revenues, costs, emissions) for both runs of a pair.", "notebook 01"],
    ["Build the accounts", "For each run, compute what each actor pays and receives in each zone and solve year. A gain is money received minus money paid.", "cnlib/ledger.py: accounts()"],
    ["Take the difference", "Subtract the baseline's accounts from the run's. What remains is the effect of the SMR.", "ledger.pair()"],
    ["Fill in the years", "ReEDS solves every third year. Fill the years between with straight lines; spread or keep one-time costs (lumps).", "ledger.flow(), ledger.lump()"],
    ["Choose a horizon", "Stop in 2050, or extend the 2050 values to later years, because the SMR keeps running after the model ends.", "horizons A, B, tails"],
    ["Discount", "Convert each future year to its value today (2026), in 2025 dollars, and add them up: the present value.", "ledger.pv()"],
    ["Sum by region", "Add the zones of each region: Utah, PacifiCorp, WECC.", "cnlib/regions.py"]].map(([t, d, c]) => `<li><b>${t}.</b> ${d} <span class="muted">(${c})</span></li>`).join("")}</ol>`)}
  ${sec("ideas", "4. Six ideas to keep in mind", `<ol>
  <li><b>Sign.</b> A positive number is a gain to the actor; a negative number is a loss. Consumers' "gain" is minus the change in their bills.</li>
  <li><b>Transfers cancel.</b> When consumers pay generators one more dollar, consumers lose a dollar and generators gain a dollar. The sum over everyone does not change. Only two things change the sum: real resources used up (fuel burned, plants built) and harm to the environment. The <a href="#flows">Who pays whom</a> page shows this.</li>
  <li><b>Flows and lumps.</b> A flow is paid every year (fuel, wages, electricity bills). A lump is paid once (building a plant). The study treats them differently after 2050.</li>
  <li><b>Present value.</b> A dollar in the future is worth less than a dollar today, because today's dollar could be invested. At a discount rate ${m`r`}, a dollar in year ${m`y`} is worth ${m`1/(1+r)^{y-2026}`} today. At ${S.rate}, a dollar in 2040 is worth ${d40.toFixed(2)} dollars in 2026. Change the discount rate on any page to see its effect.</li>
  <li><b>Regions nest.</b> Utah is inside PacifiCorp's area, which is inside WECC. Never add the three regions' numbers together. See <a href="#regions">Zones and regions</a>.</li>
  <li><b>Dollars.</b> ReEDS reports in 2004 dollars. The pages convert to 2025 dollars by multiplying by ${M0.to2025.toFixed(4)} (ReEDS's own inflation table). Totals are in billions of 2025 dollars (2025 $B).</li></ol>`)}
  ${sec("work", "5. Worked example: one actor, year by year", `<p>Pick an actor and a region. The table lists every year's change and its present value. The total at the bottom equals the number on the <a href="#ledger">Winners and losers</a> page for the same settings. Use it to check any figure by hand.</p>`)}
  <div id="wk"></div>
  ${sec("gloss", "6. Glossary", `<dl class="gloss">${GLOSS.map(([t, d]) => `<dt>${t}</dt><dd>${d}</dd>`).join("")}</dl>`)}`;
  worked(el.querySelector("#wk"));
};
function pairSVG() {
  const x = y => 60 + (y - 2010) * 17.5, yrs = [2026, 2029, 2032, 2035, 2038, 2041, 2044, 2047, 2050];
  return `<svg viewBox="0 0 860 210" role="img" aria-label="Two runs share history until 2041 and differ from 2044" class="dia">
  <line x1="${x(2010)}" y1="105" x2="${x(2041)}" y2="105" stroke="currentColor" stroke-width="3"/>
  <path d="M${x(2041)},105 C${x(2042.5)},105 ${x(2042.5)},60 ${x(2044)},60 H${x(2050)}" fill="none" stroke="var(--loss)" stroke-width="3"/>
  <path d="M${x(2041)},105 C${x(2042.5)},105 ${x(2042.5)},150 ${x(2044)},150 H${x(2050)}" fill="none" stroke="var(--gain)" stroke-width="3"/>
  ${yrs.map(y => `<circle cx="${x(y)}" cy="${y < 2044 ? 105 : 60}" r="4" fill="${y < 2044 ? "currentColor" : "var(--loss)"}"/>${y >= 2044 ? `<circle cx="${x(y)}" cy="150" r="4" fill="var(--gain)"/>` : ""}<text x="${x(y)}" y="196" text-anchor="middle" class="tick">${y}</text>`).join("")}
  <text x="${x(2010)}" y="92">shared history (the trunk), identical in both runs</text>
  <text x="${x(2044) + 8}" y="48" fill="var(--loss)" style="fill:var(--loss)">run: SMR of X GW in zone p25</text>
  <text x="${x(2044) + 8}" y="172" fill="var(--gain)" style="fill:var(--gain)">baseline: 0 GW</text>
  <line x1="${x(2050) + 22}" y1="62" x2="${x(2050) + 22}" y2="148" stroke="currentColor" stroke-width="1.5"/><line x1="${x(2050) + 16}" y1="62" x2="${x(2050) + 28}" y2="62" stroke="currentColor"/><line x1="${x(2050) + 16}" y1="148" x2="${x(2050) + 28}" y2="148" stroke="currentColor"/>
  <text x="${x(2050) + 32}" y="102">difference</text><text x="${x(2050) + 32}" y="118">= effect of the SMR</text></svg>`;
}
function worked(box) {
  box.innerHTML = "";
  box.append(U.controls(["scenario", "size", "region", "hz", "tail", "path", "carbon", "rate", "basis", "health", "payer", "support"]));
  const L = CNP.ledger(U.stOf()), keys = U.ORDER.filter(k => k in L.regions[S.region]);
  if (!keys.includes(S.wa)) S.wa = "owners: SMR (new)";
  const w = document.createElement("div"); w.className = "controls";
  w.innerHTML = `<div class="ctrl"><label for="c-wa">Actor</label><select id="c-wa">${keys.map(k => `<option value="${esc(k)}">${esc(U.LBL(k))}</option>`).join("")}</select></div>`;
  w.querySelector("select").value = S.wa; w.querySelector("select").addEventListener("change", e => { S.wa = e.target.value; U.save(); U.render(); });
  box.append(w);
  const st = U.stOf(), r = st.rate, q = CNP.parts(st, S.region, S.wa), k25 = CNP.M.to2025;
  let tot = 0;
  const rows = q.years.map((y, i) => { const v = q.flow[i] + q.lump[i] + q.sup[i], df = 1 / Math.pow(1 + r, y - 2026), c = v * k25 * df; tot += c; return [y, q.flow[i], q.lump[i], q.sup[i], v, df, c]; })
    .filter(x => Math.abs(x[4]) > 1e-9 || x[0] === 2026);
  const n = x => `<td class="num ${cls(x)}">${Math.abs(x) < 1e-9 ? "0" : d3.format(",.1f")(x)}</td>`;
  const page = L.regions[S.region][S.wa];
  const d = document.createElement("div"); d.className = "prose";
  d.innerHTML = `<div class="tablewrap" style="max-height:440px;overflow:auto"><table><thead><tr><th class="num">Year</th><th class="num">Flow, 2004 $M</th><th class="num">Lump, 2004 $M</th><th class="num">Support, 2004 $M</th><th class="num">Total, 2004 $M</th><th class="num">Discount factor</th><th class="num">Present value, 2025 $M</th></tr></thead>
  <tbody>${rows.map(x => `<tr><td class="num">${x[0]}</td>${n(x[1])}${n(x[2])}${n(x[3])}${n(x[4])}<td class="num">${x[5].toFixed(4)}</td>${n(x[6])}</tr>`).join("")}</tbody></table></div>
  <p class="note">Rows with no change are hidden; years before 2044 are zero because both runs are identical then. Present value of a row = total × ${k25.toFixed(4)} × discount factor, where the discount factor is ${m`1/(1+r)^{y-2026}`} with ${m`r=`}${S.rate}. ${S.hz === "A" ? "On horizon A each lump is spread over 30 yearly payments of lump × CRF from the next year, cut at 2050, so the lump column holds those payments." : "On this horizon each lump is counted whole in its year."}</p>
  <p><b>Sum: ${fS(tot / 1000)} 2025 $B.</b> Winners and losers page, same settings: ${fS(page)} 2025 $B.</p>`;
  box.append(d);
}
const GLOSS = [
  ["Actor", "A group of people whose gain the study counts: consumers, owners of each type of plant, gas producers, taxpayers, the network owner, foreigners, and the environment."],
  ["Baseline", "The 0 GW run of the same scenario. Each run is compared with it."],
  ["Balancing area, zone", "ReEDS's geographic unit (p1, p2, …). The Western grid has 34 zones in these runs. Each zone has its own electricity prices."],
  ["Capacity expansion model", "A model that chooses what to build and how to run it, at least total cost, over decades."],
  ["Capacity payment", "Money paid so that enough power plants exist to cover the highest demand, even if they rarely run."],
  ["Congestion rent", "When a transmission line is full, power is cheaper at one end than the other. The price difference times the flow is the congestion rent."],
  ["CRF (capital recovery factor)", "The share of a loan repaid each year, with interest, so the loan is paid off over its life. Here 0.0677 per year: 30 years at 5.36%."],
  ["Discount rate", "The rate that converts future dollars to today's. Higher rates make the future count less."],
  ["Flow, lump", "A flow is paid every year; a lump is paid once."],
  ["Horizon", "The years counted: A stops in 2050; B holds 2050's values to 2080; tails try other paths after 2050."],
  ["Hurdle region", "A group of zones that ReEDS treats as one utility's area. ReEDS charges a small fee on power traded between hurdle regions."],
  ["ITC, PTC", "Federal tax credits: the investment tax credit pays a share of a plant's cost; the production tax credit pays per MWh generated."],
  ["MW, MWh", "A megawatt is a rate of power; a megawatt-hour is energy (1 MW for one hour)."],
  ["Pair", "One run with an SMR and its 0 GW baseline."],
  ["PPA", "Power purchase agreement: a contract in which a buyer pays a plant owner for its output. In the PPA case, the SMR's owner sells at market price plus a fixed support payment."],
  ["Present value (PV)", "The sum of all future amounts, each discounted back to 2026."],
  ["Rate base", "The utility owns the plant and recovers its full cost (capital, return, operation) from its customers through regulated rates."],
  ["Retail rate", "The price per kWh on a customer's bill. It covers generation, transmission, distribution and administration."],
  ["Revenue requirement", "The total money a utility must collect from customers in a year to cover its costs and allowed return."],
  ["RPS, REC", "A renewable portfolio standard requires a share of a state's sales to come from renewables. A renewable energy credit (REC) certifies one MWh of renewable output; retailers buy RECs to comply."],
  ["Scenario", "A set of assumptions about the future (load growth, gas prices, technology costs)."],
  ["SG factor", "PacifiCorp's System Generation factor: each state's share of the cost of a plant that serves all of PacifiCorp's customers."],
  ["Shadow price (dual)", "How much the total system cost rises when a constraint is tightened by one unit. Here: the cost of forcing one more MW of SMR."],
  ["Social cost of carbon (SCC)", "The dollar value of the damage from emitting one more tonne of CO2 (or another greenhouse gas) in a given year."],
  ["Solve year", "A year that ReEDS optimizes: every third year from 2026 to 2050 in these runs."],
  ["Support", "The subsidy the SMR needs to break even: shadow price × MW, paid in 2044."],
  ["WECC", "The Western Electricity Coordinating Council. Here it names the Western grid: every zone in Caleb's runs."],
];

/* =================================================================================== Who pays whom */
const OWN_ROWS = ["owners: SMR (new)", "owners: gas", "owners: wind + solar", "owners: hydro", "owners: coal", "owners: existing nuclear", "owners: storage", "owners: other"];
const ROWY = i => 102 + i * 44;
const NODES = {
  cons: { x: 20, y: 60, t: "Electricity consumers", s: "pay load-zone prices", key: "electricity consumers", e: ["cm", "sup"] },
  h2: { x: 20, y: 160, t: "H2 and DAC producers", s: "buy electricity", key: "owners: H2 and DAC production", e: ["hm"] },
  fb: { x: 20, y: 251, t: "Foreign buyers", s: "US exports to Canada", key: "foreign buyers", e: ["fbm"] },
  fs: { x: 20, y: 320, t: "Foreign sellers", s: "Canadian imports", key: "foreign sellers: Canadian imports", e: ["mfs"] },
  tax: { x: 20, y: 420, t: "Taxpayers", s: "tax credits, state ACP", key: "taxpayers", e: ["to"] },
  mkt: { x: 290, y: 130, h: 120, t: "Wholesale market", s: "one price per zone and hour", place: 1, e: ["cm", "hm", "fbm", "mo", "mn", "mfs"] },
  net: { x: 290, y: 290, t: "Network", s: "transmission owners", key: "network", e: ["mn", "nr"] },
  gp: { x: 850, y: 330, t: "Gas producers", s: "fuel sales − supply cost", key: "gas producers", e: ["og", "gr"] },
  env: { x: 850, y: 60, t: "Environment", s: "climate and health", key: "env", e: ["oe"] },
  res: { x: 290, y: 510, w: 740, h: 50, t: "Real resources used up", s: "capital, operating and fuel supply costs: not a transfer to anyone", place: 1, key: "res", e: ["nr", "or", "gr"] },
};
const EDGES = {
  cm: ["M200,89 H380 V130", "energy, capacity, RPS", 290, 82], sup: ["M110,60 V22 H740 V80", "support S in 2044 (shadow price × MW), split by payer key", 425, 16, "sup"],
  hm: ["M200,189 H290", "electricity", 245, 182], fbm: ["M200,280 H232 V215 H290", "exports", 261, 208],
  mfs: ["M290,240 H262 V349 H200", "imports", 231, 342], mo: ["M470,170 H560", "revenue", 515, 162],
  mn: ["M380,250 V290", "congestion rent", 388, 274], to: ["M200,449 H560", "ITC, PTC credits", 470, 441],
  og: ["M770,146 H805 V359 H850", "fuel purchases", 812, 250], gr: ["M940,388 V510", "supply cost", 948, 455],
  or: ["M665,460 V510", "capital, O&M", 673, 490], nr: ["M380,348 V510", "line costs", 388, 490],
  oe: ["M770,89 H850", "emissions", 810, 82, "em"],
};
const OWN_EDGES = ["mo", "to", "or", "oe"];
const box = (id, n, val, sel) => {
  const w = n.w || 180, h = n.h || 58, ph = n.place;
  return `<g class="node${sel ? " sel" : ""}" data-n="${id}" tabindex="0" role="button" aria-label="${esc(n.t)}">
  <rect x="${n.x}" y="${n.y}" width="${w}" height="${h}" rx="5" class="${ph ? "place" : "actor"}"/>
  <text x="${n.x + 10}" y="${n.y + 21}" class="nt">${esc(n.t)}</text><text x="${n.x + 10}" y="${n.y + 41}" class="ns">${esc(n.s)}</text>
  ${val ? `<text x="${n.x + w - 10}" y="${n.y + (n.h ? 21 : 41)}" text-anchor="end" class="nv ${val.c}">${val.v}</text>` : ""}</g>`;
};
function flowsVals(L, region) {
  const a = L.regions[region], p = CNP.P[`${S.scenario}|${S.size}`];
  const v = k => {
    if (k === "env") { const x = (a["environment: GHG"] || 0) + a["environment: health"]; return { v: fS(x), c: cls(x) }; }
    if (k === "res") { if (region !== "WECC") return { v: "WECC only", c: "muted" }; const x = CNP.pv(CNP.row(p.sc, U.stOf().hz), U.stOf().rate); return { v: fS(x), c: cls(x) }; }
    if (!(k in a)) return { v: WECC_ONLY.has(k) && region !== "WECC" ? "WECC only" : "0", c: "muted" };
    return { v: fS(a[k]), c: cls(a[k]) };
  };
  return v;
}
P.flows = el => {
  el.innerHTML = `<h1>Who pays whom: the money behind each actor's gain</h1>
  <p class="lead">Each box is an actor, and each arrow is a payment ReEDS reports. The number in a box is that actor's gain for the settings below, in 2025 $B. Click a box or a generator row to light up its payments and read how its gain is computed.</p>`;
  el.append(U.controls(["scenario", "size", "region", "hz", "tail", "path", "carbon", "rate", "basis", "health", "payer", "support"]));
  const L = CNP.ledger(U.stOf()), V = flowsVals(L, S.region);
  const sel = S.fnode || "cons";
  const selE = new Set(sel.startsWith("own:") ? OWN_EDGES.concat(sel === "own:owners: gas" ? ["og"] : sel === "own:owners: SMR (new)" ? ["sup"] : []) : NODES[sel]?.e || []);
  const edge = (id, [d, lab, lx, ly, kind]) => `<g class="edge ${kind || ""} ${selE.has(id) ? "on" : "off"}"><path d="${d}" class="halo"/><path d="${d}" class="ln" marker-end="url(#ah-${kind === "sup" ? "s" : kind === "em" ? "e" : "m"})"/><text x="${lx}" y="${ly}" text-anchor="${(lx > 800 && id !== "oe") || id === "mn" || id === "or" || id === "nr" ? "start" : "middle"}" class="el">${esc(lab)}</text></g>`;
  const own = `<g><rect x="560" y="40" width="210" height="420" rx="5" class="actor"/><text x="572" y="62" class="nt">Generator owners</text><text x="572" y="76" class="ns">one actor per plant type</text>
   ${OWN_ROWS.map((k, i) => { const val = V(k), y = ROWY(i), id = "own:" + k; return `<g class="node row${sel === id ? " sel" : ""}" data-n="${esc(id)}" tabindex="0" role="button" aria-label="${esc(U.LBL(k))}"><rect x="566" y="${y - 19}" width="198" height="38" rx="3" class="rowbg"/><text x="576" y="${y + 4}" class="nr">${esc(U.LBL(k).replace("Owners: ", ""))}</text><text x="758" y="${y + 4}" text-anchor="end" class="nv ${val.c}">${val.v}</text></g>`; }).join("")}</g>`;
  const [f, b] = U.fig("F1", `Payments between actors, ${esc(S.region)}`, `Solid arrows are payments; each is a loss to the payer and an equal gain to the receiver. The red arrow is the SMR's support, paid by consumers. The dotted arrow is emissions, which are not paid for: the environment's gain is the damage avoided. The wholesale market and real resources are places, not actors. ${esc(U.setting())}.`);
  b.innerHTML = `<div class="diawrap"><svg viewBox="0 0 1040 570" class="dia flows" role="img" aria-label="Money flows between consumers, the market, generator owners, the network, gas producers, taxpayers, foreigners and the environment">
  <defs>${[["m", "currentColor"], ["s", "var(--loss)"], ["e", "var(--ok)"]].map(([k, c]) => `<marker id="ah-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${c}" style="fill:${c}"/></marker>`).join("")}</defs>
  ${Object.entries(EDGES).map(([k, e]) => edge(k, e)).join("")}
  ${Object.entries(NODES).map(([k, n]) => box(k, n, n.key ? V(n.key) : null, sel === k)).join("")}${own}</svg></div>`;
  el.append(f);
  b.querySelectorAll(".node").forEach(g => {
    const go = () => { S.fnode = g.dataset.n; U.save(); U.render(); setTimeout(() => document.getElementById("acard")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 30); };
    g.addEventListener("click", go); g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  });
  const key = sel.startsWith("own:") ? sel.slice(4) : sel;
  const D = ADESC[key] || ADESC[sel.startsWith("own:") ? "owners" : sel];
  const card = document.createElement("div"); card.className = "panel"; card.id = "acard";
  const vals = ["Utah", "PacifiCorp", "WECC"].map(r => { const v = flowsVals(L, r)(NODES[sel]?.key || key); return `<span class="pill2">${r}: <b class="${v.c}">${v.v}</b></span>`; }).join(" ");
  card.innerHTML = `<h3>${esc(D === ADESC.owners ? U.LBL(key) : D.t)}</h3><div class="chips">${D.place ? "" : vals}</div><div class="prose">${D.h}</div>`;
  el.append(card);
  const w = L.views, money = w.v1 - w.env + w.pi, rhs = w.v2 - w.env;
  const add = document.createElement("div"); add.className = "prose";
  add.innerHTML = `<h2>Why the gains add up (WECC only)</h2>
  <p>Every payment between two actors on the diagram is a loss to one and a gain to the other, so payments cancel when all actors are added. Two things do not cancel. Real resources used up (fuel burned, steel and labour for plants and lines) are a cost to the economy. Payments to foreigners leave the US. So the sum of all domestic money gains must equal minus the change in real resource cost, minus the foreigners' gain:</p>
  ${M`\underbrace{G^{\text{cons}} + G^{\text{tax}} + \textstyle\sum_g G^{g} + G^{\text{gas}} + G^{\text{net}}}_{\text{domestic money gains}} \;=\; -\Delta RC \;-\; G^{\text{foreign}}`}
  ${U.table([{ h: "Quantity, WECC", k: x => x[0] }, { h: "2025 $B", num: 1, k: x => x[1] }], [["Domestic money gains (left side)", money], ["−Δ real resource cost − foreign gain (right side)", rhs], ["Difference (check C3)", money - rhs]])}
  <p class="note">The check only holds for WECC. Inside Utah or PacifiCorp, some payments cross the region's border: a Utah plant's revenue may come from Nevada's consumers, and federal tax credits are paid by taxpayers counted only at WECC. The small difference comes from REC trades that no actor is assigned (see Methods, check C3).</p>`;
  el.append(add);
};
const ADESC = {
  cons: { t: "Electricity consumers", h: `<p><b>Who.</b> Everyone who buys power from the grid: homes, businesses and industry, in each load zone.</p>
   <p><b>What they pay.</b> Three wholesale charges, each a price times a quantity in their zone: energy (the zone's hourly price × their hourly load), capacity (the price of firm capacity × the capacity they must have available at peak), and RPS compliance (the state's REC price × the RECs their state requires). In the region that pays it, they also pay the SMR's support.</p>
   ${M`G^{\text{cons}}_{z,t} = -\big(P^E_{z,t} - X_{z,t}\big) - P^C_{z,t} - P^R_{z,t} \;-\; s_R\,S\,\mathbb{1}[t=2044]`}
   <p>${m`X_{z,t}`} is the value of exports to Canada, which ReEDS counts as load in the exporting zone; it is moved to foreign buyers. ${m`s_R`} is the region's share of the support (payer key). <b>Counted in:</b> every region, by load zone. The retail page shows the same people through their retail bills instead of wholesale charges.</p>` },
  h2: { t: "H2 and DAC producers", h: `<p><b>Who.</b> Electrolysers that make hydrogen and direct-air-capture plants. They buy electricity at zone prices like consumers, but they are businesses, so the study counts them with the owners (domestic profit).</p>
   ${M`G^{H2}_{z,t} = -\big(P^{H2,E}_{z,t} + P^{H2,C}_{z,t}\big) + \text{their own revenue, credits and costs}`}<p><b>Counted in:</b> every region, by zone (none sit in Utah or PacifiCorp's zones in these runs).</p>` },
  fb: { t: "Foreign buyers", h: `<p><b>Who.</b> Canadian buyers of US power. Their payment for US exports leaves the US ledger.</p>${M`G^{fb}_{z,t} = -X_{z,t}, \qquad X_{z,t} = \mathrm{Rev}^{\text{load}}_{\text{can-imports},z,t} - F^{\text{int}}_{z,t}`}<p><b>Counted in:</b> WECC (no exporting zone is in Utah or PacifiCorp).</p>` },
  fs: { t: "Foreign sellers: Canadian imports", h: `<p><b>Who.</b> Canadian generators that sell power into the US. ReEDS treats imports as a technology ("can-imports"); their revenue minus cost goes abroad, so it is not a domestic gain. View 2 subtracts it.</p><p><b>Gain:</b> the owner formula (see generator owners) for the technology group "Canadian imports". <b>Counted in:</b> WECC.</p>` },
  tax: { t: "Taxpayers", h: `<p><b>Who.</b> Federal taxpayers, who fund tax credits, and states, which receive alternative compliance payments (ACP).</p>
   <p><b>Gain.</b> Federal credits paid are a loss: the investment tax credit (ITC, a share of capital cost, a lump at build), the production tax credit (PTC, per MWh), the 45Q carbon-capture credit and the hydrogen PTC. ACP is money a retailer pays a state when it meets its RPS by payment instead of RECs; it is a gain to the state.</p>
   ${M`G^{\text{tax}}_t = \sum_{k\in\text{credit rows}} c_{k,t} \;+\; \sum_z \mathrm{ACP}_{z,t}`}
   <p>${m`c_{k,t}`} are ReEDS's credit cost rows, which are negative numbers (a credit lowers the system cost). <b>Counted in:</b> federal credits at WECC only; ACP by zone.</p>` },
  mkt: { t: "Wholesale market", place: 1, h: `<p>Not an actor. The market is where ReEDS's prices are set. ReEDS gives each zone an energy price for each time slice (a representative hour), a capacity price for each stress period, and a REC price for each state's RPS. The market holds no money: every dollar paid by load goes to a generator, to the network as congestion rent, or abroad. Checks C1 and C2 test this in every run and solve year:</p>
   ${M`\textstyle\sum_z \big(P^E_{z,t} + P^{H2,E}_{z,t}\big) = \sum_z \big(\mathrm{Rev}^{\text{load}}_{z,t} + \mathrm{Rev}^{\text{charge}}_{z,t}\big) + CR^E_t \qquad\text{(C1)}`}
   ${M`\textstyle\sum_z P^C_{z,t} = \sum_z \mathrm{Rev}^{\text{res\_marg}}_{z,t} + CR^C_t + \sum_z P^{H2,C}_{z,t} \qquad\text{(C2)}`}` },
  net: { t: "Network (transmission owners)", h: `<p><b>Who.</b> The owners of transmission lines between zones.</p>
   <p><b>Gain.</b> When a line is full, the price at its two ends differs. Power bought at the cheap end and delivered to the dear end earns the difference: the congestion rent. The network receives it and pays the cost of building and running lines.</p>
   ${M`CR^E_t = \sum_{z\to z'}\sum_h H_h\,F_{zz',h,t}\big[(1-\lambda_{zz'})\,p^E_{z',h,t} - p^E_{z,h,t}\big]`}
   ${M`G^{\text{net}}_t = CR^E_t + CR^C_t - K^{\text{lines}}_t - O^{\text{lines}}_t`}
   <p>${m`F`} is the flow from ${m`z`} to ${m`z'`} (MW), ${m`H_h`} the hours in time slice ${m`h`}, and ${m`\lambda`} the line's loss rate. ${m`CR^C`} is the same sum with capacity prices and stress-period flows, without hours. <b>Counted in:</b> WECC only, because a line joins two zones.</p>` },
  owners: { t: "Generator owners", h: `<p><b>Who.</b> The owners of power plants, grouped by type: SMR (new), existing nuclear, gas, coal, wind and solar, hydro, storage, and other (biomass, geothermal, hydrogen turbines). Each group is one actor.</p>
   <p><b>Gain.</b> Market revenue at the plant's own zone prices, plus tax credits received, minus operating costs (fuel, operation and maintenance), minus capital costs (a lump in the year the plant is built).</p>
   ${M`G^g_{z,t} = \sum_{c} \mathrm{Rev}^{c}_{g,z,t} + \mathrm{Cr}_{g,z,t} - O_{g,z,t} - K_{g,z,t}, \qquad c\in\{\text{load, res\_marg, rps, charge}\}`}
   <p>"charge" is storage's payment for the power it stores (a negative revenue). When the SMR displaces gas generation, gas owners lose revenue but also save fuel; their gain is the net. <b>Counted in:</b> every region, by plant zone.</p>` },
  "owners: SMR (new)": { t: "SMR owner", h: `<p><b>Who.</b> The owner of the required SMR in zone p25.</p>
   <p><b>Gain.</b> The owner formula, plus the support. ReEDS would not build the SMR on its own: over its 30-year cost-recovery window at 5.36%, its market revenue does not cover its capital cost. The model reports how much the forced build raises total cost: the shadow price ${m`\mu`} (2004 $ per MW) of the requirement. The study pays the owner that gap as a one-time support ${m`S`} in 2044, so the owner roughly breaks even, and charges it to consumers.</p>
   ${M`S = \mu \times \text{MW}, \qquad G^{\text{SMR}}_{t} = \mathrm{Rev}_{t} - O_{t} - K_{t} + S\,\mathbb{1}[t=2044]`}
   <p>The owner keeps a small surplus on horizons that count more than 30 years or use a rate below 5.36%. Choose "Support size: re-sized" to remove it. <b>Counted in:</b> every region, since p25 is in all three.</p>` },
  gp: { t: "Gas producers", h: `<p><b>Who.</b> The firms that produce and deliver natural gas to power plants.</p>${M`G^{\text{gas}}_t = p_t\,Q_t - G_t`}
   <p>${m`p_t`} is the national gas price (2004 $/MMBtu), ${m`Q_t`} the power sector's gas use (MMBtu), and ${m`G_t`} ReEDS's gas cost. Gas prices are fixed in these runs (they do not rise with demand), so sales and cost move together and the gain is about zero. Gas plant owners' fuel savings therefore show up as a loss of sales to producers that is offset by producers' lower supply cost. <b>Counted in:</b> WECC only.</p>` },
  env: { t: "Environment", h: `<p>Not paid in money. Two harms are valued in dollars, and less harm is a gain.</p>
   <p><b>Climate.</b> The change in CO2, methane and nitrous oxide emissions (from plants and from fuel supply), times the social cost of each gas in the year emitted:</p>${M`\mathrm{GHG}_y = -\sum_{\text{gas}} \Delta E_{\text{gas},y}\; SC_{\text{gas},y}`}
   <p>Greenhouse gases mix worldwide, so this is counted at WECC only.</p>
   <p><b>Health.</b> Fine particles from NOx and SO2 cause early deaths. ReEDS estimates the damage caused by each zone's emissions with three air-quality models (AP2, EASIUR, InMAP) and two dose-response functions (ACS, H6C). The study uses minus the change in damage, by the zone where the emissions occur.</p>` },
  res: { t: "Real resources", place: 1, h: `<p>Not an actor. These are the things the economy uses up: equipment, construction, labour, and the cost of producing fuel. Their change is the true cost of the requirement to society. It is ReEDS's system cost without tax credits and ACP, which are transfers:</p>${M`RC_t = \sum_{k\,\notin\,\text{credits, ACP}} \text{systemcost}_{k,t}`}<p>The box shows ${m`-\Delta RC`} at WECC. A negative number means the requirement costs more real resources than the plan it replaces.</p>` },
};

/* ================================================================================= Zones and regions */
P.regions = el => {
  const MP = U.DATA.map, Z = MP.zones.features;
  el.innerHTML = `<h1>Where: the zones, the three regions, and how a regional total is formed</h1>
  <p class="lead">ReEDS divides the Western grid into ${Z.length} zones. Each region of the study is a set of zones. A regional result is the sum of its zones, for every entry that has a zone.</p>`;
  el.append(U.controls(["region"]));
  const t = document.createElement("div"); t.className = "controls";
  t.innerHTML = `<label class="chk"><input type="checkbox" id="c-links" ${S.links !== false ? "checked" : ""}> Show transmission links (existing capacity)</label>`;
  t.querySelector("input").addEventListener("change", e => { S.links = e.target.checked; U.save(); U.render(); });
  el.append(t);
  const [f, b] = U.fig("R1", `${esc(S.region)}: zones in the ledger, states in the retail results`, `Left: ReEDS zones, shaded by the smallest region that contains them; the selected region's zones have a dark outline. Lines join zones with existing transmission (width grows with MW). Right: the states that the retail module sums for the same region; the retail module works by state, so its regions differ from the ledger's. Click a zone for its details.`);
  b.innerHTML = `<div class="maps"><div><div class="chart mapz"></div><div class="legend">${[["var(--z3)", "Utah (also in PacifiCorp and WECC)"], ["var(--z2)", "PacifiCorp (also in WECC)"], ["var(--z1)", "WECC only"]].map(([c, l]) => `<span><i class="sw" style="background:${c}"></i>${l}</span>`).join("")}<span><i class="sw" style="background:var(--loss);border-radius:50%"></i>SMR (zone p25)</span></div></div>
   <div><div class="chart maps2"></div><p class="note">Retail region: ${esc(retailStates(S.region).join(", "))}.</p></div></div><p class="note" id="zinfo">Click a zone.</p>`;
  el.append(f);
  drawZones(b.querySelector(".mapz"), b.querySelector("#zinfo"));
  drawStates(b.querySelector(".maps2"));
  const pz = Z.filter(z => z.properties.regions.includes("PacifiCorp")).map(z => z.properties);
  const L = CNP.ledger(U.stOf());
  const g = (r, k) => L.regions[r][k] ?? 0;
  const s2 = document.createElement("div"); s2.className = "prose";
  s2.innerHTML = `<h2>What a zone is</h2>
  <p>A zone (a balancing area, labelled p1, p2, …) is ReEDS's smallest area. Inside a zone, ReEDS treats the grid as one point: one energy price per hour, one load, one set of plants. Between zones, power moves on transmission lines with limited capacity. Each zone belongs to one state and one hurdle region (a utility's area, used to charge a small fee on trade between utilities).</p>
  <h2>The three regions</h2>
  ${M`Z_{\text{Utah}} = \{z : \text{state}(z) = \text{UT}\} = \{\text{p25, p26}\}`}
  ${M`Z_{\text{PacifiCorp}} = \{z : \text{hurdle}(z) \in \{\text{PacifiCorp\_East, PacifiCorp\_West}\}\} = \{${pz.map(p => String.raw`\text{${p.r}}`).join(", ")}\}`}
  ${M`Z_{\text{WECC}} = \text{all ${Z.length} zones of the runs}`}
  ${tbl(["Zone", "State", "Hurdle region", "In regions"], pz.map(p => [p.r, p.st, p.hurdlereg.replace(/_/g, " "), p.regions.join(", ")]))}
  <p>PacifiCorp serves parts of Idaho and Washington, but no zone in those states belongs to PacifiCorp's hurdle regions, so the ledger's PacifiCorp region misses them. A zone also holds every customer and plant in it, whichever utility serves them. These are stated limits.</p>
  <h2>How a regional total is formed</h2>
  <p>For an entry that ReEDS reports by zone, the region's value is the sum over its zones, year by year, before any discounting:</p>
  ${M`G^{a}_{R,t} = \sum_{z \in Z_R} G^{a}_{z,t}`}
  <p>Some entries have no zone. ReEDS reports them for the whole system, so they exist for WECC only:</p>
  ${tbl(["Entry", "Zone used", "Utah", "PacifiCorp", "WECC"], [
    ["Consumers: energy, capacity, RPS payments", "load zone", "✓", "✓", "✓"], ["Owners: revenue, credits received, costs", "plant zone", "✓", "✓", "✓"],
    ["H2 and DAC producers; foreign buyers and sellers", "zone", "✓", "✓", "✓"], ["Taxpayers: state ACP receipts", "zone", "✓", "✓", "✓"],
    ["Health damage", "emitting zone", "✓", "✓", "✓"], ["SMR support received", "p25", "✓", "✓", "✓"],
    ["Consumers: SMR support charge", "payer key", "UT share", "all", "all"], ["REC trade wedge to sellers", "seller's state", "Utah sellers", "—", "✓"],
    ["Taxpayers: federal credits paid", "none", "—", "—", "✓"], ["Gas producers", "none (national price)", "—", "—", "✓"],
    ["Network: congestion rent, line costs", "none (between zones)", "—", "—", "✓"], ["Greenhouse gases", "none (global)", "—", "—", "✓"], ["Real resource cost", "none", "—", "—", "✓"]])}
  <p>Because some payments cross a region's border, or are counted only at WECC, a region's gains need not add up the way WECC's do. For example, Utah plant owners receive federal tax credits, but the taxpayers who pay them appear only at WECC.</p>
  <h2>Regions nest: subtract, never add</h2>
  <p>Utah is inside PacifiCorp, which is inside WECC. Adding the three would count Utah three times. To see the area outside a region, subtract:</p>
  ${U.table([{ h: "Gain, 2025 $B", k: x => x[0] }, { h: "Utah", num: 1, k: x => x[1] }, { h: "PacifiCorp outside Utah", num: 1, k: x => x[2] }, { h: "WECC outside PacifiCorp", num: 1, k: x => x[3] }],
    ["electricity consumers", "owners: gas", "owners: SMR (new)"].map(k => [U.LBL(k), g("Utah", k), g("PacifiCorp", k) - g("Utah", k), g("WECC", k) - g("PacifiCorp", k)]))}
  <p class="note">${esc(U.setting())}. The SMR owner's gain sits entirely in Utah, because the plant is in p25.</p>
  <h2>Who pays the support: the payer key</h2>
  <p>PacifiCorp shares the cost of a plant that serves its whole system among its six states by the System Generation (SG) factor. The study uses the 2020 Protocol SG factors from PacifiCorp's December 2024 Utah results of operations. SG4 drops Washington and Oregon and rescales, as PacifiCorp does for some coal plants; "Utah alone" puts the whole charge on Utah. The consumers of a region pay its share ${m`s_R`} of the support:</p>
  ${M`s_{\text{Utah}} = \text{share}_{\text{UT}}(\text{key}), \qquad s_{\text{PacifiCorp}} = s_{\text{WECC}} = 1`}
  <div class="bars">${["SG6", "SG4", "UT_only"].map(k => `<div class="barset"><b>${k === "UT_only" ? "Utah alone" : k}</b>${CNP.PAC.map(st => { const v = CNP.M.payers[k][st] || 0; return `<div class="brow"><span>${st}</span><span class="btrack"><i style="width:${(v * 100).toFixed(1)}%"></i></span><span class="num">${(v * 100).toFixed(1)}%</span></div>`; }).join("")}</div>`).join("")}</div>
  <p class="note">PacifiCorp and WECC pay the whole support under every key, because every payer state is inside them. (The ledger's PacifiCorp region lacks Idaho's and Washington's zones but still carries their share: a stated limit.)</p>`;
  el.append(s2);
  const s3 = document.createElement("details"); s3.innerHTML = `<summary>All ${Z.length} zones</summary>${tbl(["Zone", "State", "Hurdle region", "Regions"], Z.map(z => z.properties).sort((a, b) => +a.r.slice(1) - +b.r.slice(1)).map(p => [p.r, p.st, p.hurdlereg.replace(/_/g, " "), p.regions.join(", ")]))}<p class="note">The runs use ReEDS's 132-zone set (switch <code>GSw_ZoneSet = z132</code>). Most zones keep their original p number. Zone z28 merges the 13 Arizona counties of the original Arizona Public Service zone (<code>inputs_case/county2zone.csv</code>). Zone p59 is El Paso County, Texas, which El Paso Electric serves from the Western grid.</p>`;
  el.append(s3);
};
const retailStates = reg => reg === "Utah" ? ["UT"] : reg === "PacifiCorp" ? CNP.PAC : CNP.RT.states;
function proj(fc, W, H) { return d3.geoConicEqualArea().parallels([33, 45]).rotate([112, 0]).fitExtent([[6, 6], [W - 6, H - 6]], fc); }
function drawZones(el, info) {
  const MP = U.DATA.map, Z = MP.zones, byR = Object.fromEntries(Z.features.map(f => [f.properties.r, f.properties]));
  const lvl = p => p.regions.includes("Utah") ? "var(--z3)" : p.regions.includes("PacifiCorp") ? "var(--z2)" : "var(--z1)";
  const show = p => { info.innerHTML = `<b>${esc(p.r)}</b> · state ${esc(p.st)} · hurdle region ${esc(p.hurdlereg.replace(/_/g, " "))} · in ${esc(p.regions.join(", "))}`; };
  const draw = () => {
    el.innerHTML = "";
    const W = el.clientWidth || 600, H = Math.min(760, W * 1.12), pr = proj(Z, W, H), path = d3.geoPath(pr);
    const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("height", H).attr("role", "img").attr("aria-label", "Map of the zones in the Western grid and the three study regions");
    const zs = svg.append("g").selectAll("path").data(Z.features).join("path").attr("d", path).attr("fill", d => lvl(d.properties)).attr("stroke", "var(--surface)").attr("stroke-width", .8).style("cursor", "pointer");
    zs.append("title").text(d => `${d.properties.r} (${d.properties.st})`);
    zs.on("click", (e, d) => { show(d.properties); zs.attr("stroke", "var(--surface)").attr("stroke-width", .8); d3.select(e.currentTarget).raise().attr("stroke", "var(--loss)").attr("stroke-width", 2.5); });
    svg.append("g").selectAll("path").data(MP.states.features).join("path").attr("d", path).attr("fill", "none").attr("stroke", "var(--ink-2)").attr("stroke-width", .7).attr("stroke-dasharray", "3 2").attr("pointer-events", "none");
    svg.append("g").selectAll("path").data(Z.features.filter(f => f.properties.regions.includes(S.region) && S.region !== "WECC")).join("path").attr("d", path).attr("fill", "none").attr("stroke", "var(--ink)").attr("stroke-width", 2).attr("pointer-events", "none");
    if (S.links !== false) {
      const mx = d3.max(MP.links, l => l.MW), wd = d3.scaleSqrt().domain([0, mx]).range([0.4, 5]);
      svg.append("g").selectAll("line").data(MP.links).join("line").each(function (l) { const a = pr([byR[l.r].lon, byR[l.r].lat]), b = pr([byR[l.rr].lon, byR[l.rr].lat]); d3.select(this).attr("x1", a[0]).attr("y1", a[1]).attr("x2", b[0]).attr("y2", b[1]); })
        .attr("stroke", "var(--ink)").attr("stroke-opacity", .45).attr("stroke-width", l => wd(l.MW)).attr("stroke-linecap", "round").append("title").text(l => `${l.r}–${l.rr}: ${d3.format(",")(l.MW)} MW`);
    }
    const small = W < 520;
    svg.append("g").selectAll("text").data(Z.features.filter(f => !small || f.properties.regions.includes("PacifiCorp"))).join("text").attr("class", "zl")
      .attr("x", d => path.centroid(d)[0]).attr("y", d => path.centroid(d)[1] + 4).attr("text-anchor", "middle").text(d => d.properties.r).attr("pointer-events", "none");
    const s = pr([byR.p25.lon, byR.p25.lat]);
    svg.append("path").attr("d", d3.symbol(d3.symbolStar, 170)()).attr("transform", `translate(${s[0] + 12},${s[1] + 14})`).attr("fill", "var(--loss)").attr("stroke", "var(--surface)").attr("stroke-width", 1.2).append("title").text("SMR, zone p25 (central Utah)");
  };
  draw(); new ResizeObserver(() => draw()).observe(el);
}
function drawStates(el) {
  const MP = U.DATA.map, on = new Set(retailStates(S.region));
  const draw = () => {
    el.innerHTML = "";
    const W = el.clientWidth || 300, H = Math.min(520, W * 1.12), pr = proj(MP.states, W, H), path = d3.geoPath(pr);
    const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("height", H).attr("role", "img").attr("aria-label", "Map of the states in the retail region");
    svg.append("g").selectAll("path").data(MP.states.features).join("path").attr("d", path).attr("fill", d => on.has(d.properties.st) ? (S.region === "Utah" ? "var(--z3)" : "var(--z2)") : "var(--z1)").attr("stroke", "var(--surface)").attr("stroke-width", 1)
      .append("title").text(d => d.properties.st);
    svg.append("g").selectAll("text").data(MP.states.features).join("text").attr("class", "zl").attr("x", d => path.centroid(d)[0]).attr("y", d => path.centroid(d)[1] + 4).attr("text-anchor", "middle").text(d => d.properties.st);
  };
  draw(); new ResizeObserver(() => draw()).observe(el);
}

/* ========================================================================================== Methods */
P.methods = el => {
  const c = CNP.M, ck = U.DATA.core.checks, rk = U.DATA.retail.checks, Z = U.DATA.map.zones.features.length;
  const toc = [["m-over", "Overview"], ["m-runs", "Runs and pairs"], ["m-not", "Notation"], ["m-in", "Input files"], ["m-acc", "Accounts of one run"], ["m-diff", "Differences"],
    ["m-time", "Annual series and horizons"], ["m-env", "Environment"], ["m-sup", "Support and payer keys"], ["m-pv", "Present value"], ["m-reg", "Regions"],
    ["m-view", "Views and check C3"], ["m-ret", "Retail rates"], ["m-chk", "Checks"], ["m-lim", "Limits"], ["m-rep", "Replicating the work"]];
  el.innerHTML = `<h1>Methods: every step, with its equation and its code</h1>
  <p class="lead">This section is written so that a reader can rebuild every number from Caleb's ReEDS runs. Each step names the ReEDS file it reads, the equation it applies, and the function that does it in <code>z-ethan/cnlib/</code>.</p>
  <div class="toc">${toc.map(([id, t]) => `<button data-go="${id}">${t}</button>`).join("")}</div>
  ${sec("m-over", "1. Overview", `<p>The study is a <i>ledger</i>: a table of gains and losses by actor. For each pair of ReEDS runs (an SMR run and its 0 GW baseline), it (1) builds each run's accounts by actor, zone and solve year; (2) subtracts the baseline's; (3) turns the solve-year differences into annual series and a horizon; (4) values emissions; (5) adds the SMR's support; (6) discounts to a present value; and (7) sums zones into regions. A second, separate calculation re-uses ReEDS's retail-rate module to show the change in retail rates by state (section 13).</p>`)}
  ${sec("m-runs", "2. Runs and pairs", `<p>Caleb's runs are in folders named <code>UON_20261022_&lt;size&gt;_&lt;scenario&gt;</code>, with sizes <code>0G, 0p25G, …, 3G</code> (0 to 3 GW in steps of 0.25) and scenarios <code>ref, loadlow, loadhigh, gaslow, smrcons, pvadv</code>: ${U.SC.length * (c.sizes.length + 1)} runs. Each run models the Western Interconnection only (${Z} zones). The SMR is prescribed (forced) in zone p25 in 2044 with the run's size in MW. In each scenario the 0.5 GW run is the trunk: it was solved through 2041 with the model's saved state kept. Every other size, including 0 GW, copies the trunk, changes the SMR size and resumes in 2044 (<code>branch_from_trunk.py</code> in the study repo). Solve years are 2010, 2015, 2020, 2023, then every third year from 2026 to 2050.</p>
  <p>A pair is a run with an SMR and the 0 GW run of the same scenario: ${U.SC.length * c.sizes.length} pairs (<code>cnlib.build.pairs()</code>). Only solve years ${m`t \ge 2026`} are used.</p>`)}
  ${sec("m-not", "3. Notation and units", tbl(["Symbol", "Meaning"], [
    [m`t`, "solve year: 2026, 2029, …, 2050"], [m`y`, "calendar year"], [m`z,\,z'`, "zones"], [m`h`, "time slice (a representative hour) or stress period"], [m`i,\;g`, "technology; owner group of a technology (cnlib/groups.py)"],
    [m`R`, "region; " + m`Z_R` + " its set of zones"], [m`G^a_{z,t}`, "gain of actor " + m`a` + " in zone " + m`z` + ", solve year " + m`t` + " (2004 $)"], [m`\Delta x`, "run minus baseline"], [m`r`, "discount rate"],
    [m`\mathbb{1}[\cdot]`, "1 if the condition holds, else 0"]]) + `<p>Money is in 2004 dollars, as ReEDS reports it, until the present value (section 10). A gain is positive when the actor is better off.</p>`)}
  ${sec("m-in", "4. Input files", `<p>All files are CSV in each run's <code>outputs/</code> folder unless marked <code>inputs_case/</code>. Notebook 01 gathers them into parquet files (<code>results/extracts/</code>, list in <code>data/extract_spec.csv</code>) and forms the price × quantity products by zone (<code>cnlib/reduce.py</code>).</p>` + tbl(["File", "Columns used", "Used for"], [
    ["reqt_price, reqt_quant", "category (load, res_marg, state_rps), zone, time slice, year", "prices and requirements: consumers' payments"], ["revenue", "rev_cat, technology, zone, year", "owners' market revenue"],
    ["systemcost, systemcost_techba, systemcost_ba", "cost category, (technology, zone), year", "owners' costs and credits; taxpayers; network costs; resource cost"],
    ["tran_flow_all_rep, tran_flow_all_stress, tranloss, hours", "route, time slice, type", "congestion rent"], ["prod_load", "zone, time slice", "H2 and DAC electricity use"],
    ["expenditure_flow_int", "zone, year", "payments for international flows"], ["rec_outputs", "REC category, seller and buyer state", "REC trade wedge"],
    ["repgasprice_nat, repgasquant_nat, gascost_cendiv", "year", "gas producers"], ["emit_nat", "emission type, gas, year", "greenhouse gases (tonnes)"],
    ["health_damages_caused_r", "zone, model, dose-response, damage_$", "health"], ["nuc_smr_dual", "zone, year, MW, dual_usd2004_per_MW", "support (Caleb's added output)"],
    ["pvf_onm", "year", "capital recovery factor"], ["state_cap_and_trade_price, _quant, emit_irt", "state, year", "California allowances (not used by default)"],
    ["retail/retail_rate_components", "state, year, component", "retail rates (section 13)"], ["inputs_case/hierarchy.csv, maps.gpkg", "zone → state, hurdle region; shapes", "regions and maps"]]) +
    `<p>External values (<code>z-ethan/data/external/</code>): EPA (2023) social cost of CO2, CH4 and N2O by emission year (Table A.5.1, 2020 $, near-term rates 1.5, 2.0, 2.5%); EPA (2019) interim domestic social cost of CO2 (2016 $, 3% and 7%); PacifiCorp's SG factors (Exhibit JKL-1, Utah PSC docket 25-035-47). Dollar years are converted with ReEDS's deflator (<code>data/reeds_inputs/deflator.csv</code>, ReEDS commit 0c0ea27).</p>`)}
  ${sec("m-acc", "5. Accounts of one run", `<p><code>ledger.accounts(case)</code> builds a long table: region, actor, entry, kind (flow or lump), solve year, value. Products of prices and quantities are formed per zone and time slice before any sum. The Who pays whom page explains each actor in words.</p>
  <h3>5.1 Consumer payments (cnlib/reduce.py)</h3>
  ${M`P^E_{z,t} = \sum_h p^E_{z,h,t}\,q^E_{z,h,t}, \qquad P^C_{z,t} = \sum_{h\in\text{stress}} p^C_{z,h,t}\,q^C_{z,h,t}, \qquad P^R_{z,t} = \sum_{c} p^R_{c,z,t}\,q^R_{c,z,t}`}
  <p>${m`p^E, q^E`}: reqt_price and reqt_quant rows "load" (${m`q^E`} is the year's MWh in slice ${m`h`}). ${m`p^C, q^C`}: rows "res_marg". ${m`p^R, q^R`}: rows "state_rps" by RPS category ${m`c`}. Exports to Canada and the consumers' gain:</p>
  ${M`X_{z,t} = \mathrm{Rev}^{\text{load}}_{\text{can-imports},z,t} - F^{\text{int}}_{z,t}, \qquad G^{\text{cons}}_{z,t} = -(P^E_{z,t} - X_{z,t}) - P^C_{z,t} - P^R_{z,t}, \qquad G^{fb}_{z,t} = -X_{z,t}`}
  <p>${m`F^{\text{int}}`} is expenditure_flow_int. H2 and DAC electricity use ${m`L`} (prod_load, MW) is priced the same way: ${m`P^{H2,E}_{z,t} = \sum_h L_{z,h,t}\,p^E_{z,h,t}\,H_h`} and ${m`P^{H2,C}_{z,t} = \sum_h L_{z,h,t}\,p^C_{z,h,t}`}, a loss to the "H2 and DAC production" owner group.</p>
  <h3>5.2 Owners</h3>
  <p>Each technology ${m`i`} maps to a group ${m`g(i)`}: SMR (new) = nuclear-smr; existing nuclear; gas (gas-cc*, gas-ct*, o-g-s); coal; wind + solar; hydro; storage (battery*, pumped*); Canadian imports (can-imports, owned abroad); H2 and DAC production; other.</p>
  ${M`G^g_{z,t} = \underbrace{\sum_{c}\sum_{i\in g}\mathrm{Rev}^c_{i,z,t}}_{\text{revenue}} \; \underbrace{- \sum_{k\in\text{credit}} \text{tb}_{k,g,z,t}}_{\text{credits received}} \; - \underbrace{\sum_{k\in\text{op}} \text{tb}_{k,g,z,t}}_{O:\ \text{flow}} \; - \underbrace{\sum_{k\in\text{inv}} \text{tb}_{k,g,z,t}}_{K:\ \text{lump}}`}
  <p>${m`c \in`} {load, res_marg, rps, charge}; tb is systemcost_techba. Credit rows are the categories containing "payments_negative" or "incentive_negative" (stored as negative costs); ITC rows (inv_itc_payments_negative*) are lumps, the others flows. "op" rows are operating categories (op_*), "inv" rows capital categories (inv_*). Gas plants' fuel rows are scaled by ${m`p_tQ_t/G_t`} so that they equal the gas producers' sales; the factor is exactly 1 in these runs.</p>
  <p><b>REC trade wedge.</b> When a state's retailers buy RECs from another state, the buyer pays its state's REC price ${m`p_{\text{dst}}`} and the seller's state price is ${m`p_{\text{src}}`}. The difference times the RECs traded is assigned to the selling technology's owner group when the seller's own RPS does not bind (${m`p_{\text{src}} \approx 0`}) or the gap comes from trade limits (WECC, and Utah for Utah sellers). Double-counted and voluntary RECs are not assigned; they appear in the RPS term of check C3.</p>
  <h3>5.3 SMR owner and support</h3>
  ${M`S = \sum \text{MW} \times \mu, \qquad \mu = \texttt{dual\_usd2004\_per\_MW} \text{ (nuc\_smr\_dual, zone p25, 2044)}`}
  <p>The owner's gain is the owner formula for group SMR (new) plus ${m`S`} as a lump in 2044 (section 9).</p>
  <h3>5.4 Gas producers, taxpayers, network</h3>
  ${M`G^{\text{gas}}_t = p_t Q_t - G_t, \qquad Q_t = 10^9 \times \text{repgasquant\_nat}_t \;\text{(MMBtu)}, \qquad G_t = \sum \text{gascost\_cendiv}_t`}
  ${M`G^{\text{tax}}_t = \sum_{k \in \text{credit}} \text{systemcost}_{k,t} + \sum_z \text{systemcost\_ba}_{\text{op\_acp\_compliance\_costs},z,t}`}
  ${M`CR^E_t = \sum_{(z,z',\text{type})}\sum_h H_h F_{zz'h t}\big[(1-\lambda_{zz'})p^E_{z'ht} - p^E_{zht}\big], \qquad CR^C_t = \sum\sum_h F^{\text{stress}}_{zz'ht}\big[(1-\lambda_{zz'})p^C_{z'ht} - p^C_{zht}\big]`}
  ${M`G^{\text{net}}_t = CR^E_t + CR^C_t - \sum_{k\in\text{inv}} \text{gap}_{k,t} - \sum_{k\in\text{op}} \text{gap}_{k,t}, \qquad \text{gap}_{k,t} = \text{systemcost}_{k,t} - \sum_{i,z}\text{tb}_{k,i,z,t}`}
  <p>The gap rows are costs that ReEDS reports only for the whole system (transmission, spur lines, and similar), excluding credits and ACP. Flows on AC and VSC routes are both included.</p>
  <h3>5.5 Resource cost, emissions, health</h3>
  ${M`RC_t = \sum_{k \notin \text{credit, ACP}} \text{systemcost}_{k,t} \;(\text{inv rows lump, op rows flow}), \qquad E_{\text{gas},t} = \sum_{e\in\{\text{process, upstream}\}} \text{emit\_nat}_{e,\text{gas},t}`}
  ${M`G^{\text{health}}_{z,t} = -\,\text{damage}^{m,c}_{z,t} \quad(\text{health\_damages\_caused\_r, by emitting zone; } m \in\{\text{AP2, EASIUR, InMAP}\},\ c\in\{\text{ACS, H6C}\})`}
  <p><b>California allowances.</b> California's cap-and-trade price applies in some years. By default the allowances are free (no entry). Notebook 02 also computes "auctioned" and "policy" variants; this page does not use them.</p>`)}
  ${sec("m-diff", "6. Differences", `${M`\Delta G^a_{R,t} = G^{a,\text{run}}_{R,t} - G^{a,\text{base}}_{R,t}`}<p>for every region, actor, entry and solve year (<code>ledger.pair()</code>). All differences are zero before 2044, because both runs share the trunk.</p>`)}
  ${sec("m-time", "7. Annual series and horizons", `<p><b>Flows.</b> A flow difference known at solve years is filled in linearly, and set to zero before 2044 so that nothing starts before the plant exists:</p>
  ${M`f_y = \begin{cases} 0 & y < 2044 \\ f_{t_1} + \dfrac{y - t_1}{t_2 - t_1}\,(f_{t_2} - f_{t_1}) & t_1 \le y \le t_2 \end{cases}`}
  <p><b>Horizon A</b> (2026–2050). Each lump ${m`L_t`} is spread as a loan repayment: ${m`L_t \cdot \text{CRF}`} in each year ${m`y = t+1, \dots, \min(t+30,\,2050)`}. Payments after 2050 are dropped, so only the part of a plant's cost that falls before 2050 is counted, matching the revenue counted.</p>
  ${M`\text{CRF} = \frac{1}{\text{pvf\_onm}} = \frac{1}{14.7645} = ${c.crf.toFixed(5)} = \frac{i}{1-(1+i)^{-30}},\quad i = 5.3585\%`}
  <p><b>Horizon B</b> (2026–2080). Flows hold their 2050 value to 2080: ${m`f_y = f_{2050}`} for ${m`2050 < y \le 2080`}. Lumps count whole in their solve year. This lets the SMR run about as long as its cost-recovery period.</p>
  <p><b>Tails</b> (<code>cnlib/tails.py</code>). Each flow continues from its 2050 value ${m`v_0`} for ${m`T`} = 30 or 60 years, ${m`u = y - 2050`}, with ${m`b`} the least-squares slope over 2044, 2047 and 2050, ${m`b = (f_{2050} - f_{2044})/6`}:</p>
  ${tbl(["Path", "Value in tail year " + m`u`], [["flat", m`v_0`], ["straight, " + m`k \in \{\pm1, \pm0.5\}`, m`v_0 + k\,b\,u`], ["damped, half-life " + m`h \in \{5,10,20\}`, m`v_0 + k\,b\,\tau\,(1 - e^{-u/\tau}),\ \tau = h/\ln 2`], ["fade", m`v_0\,(1 - u/T)`]])}
  <p>Lumps count whole, as in B. For greenhouse gases, "tonnes" extends each gas's emission change on the path and values it at each year's social cost; "dollar" extends the dollar series itself. The flat 30-year tail with tonnes equals horizon B exactly.</p>`)}
  ${sec("m-env", "8. Environment", `${M`\mathrm{GHG}_y = -\sum_{\text{gas}\in\{\text{CO}_2,\text{CH}_4,\text{N}_2\text{O}\}} \Delta E_{\text{gas},y}\; SC^{b}_{\text{gas},y}\; \frac{D_{2004}}{D_{\text{dollar year}}}`}
  <p>${m`SC^b`} is the social cost for basis ${m`b`}, linear between table years and flat beyond the table. The global EPA 2023 bases use 1.5, 2.0 or 2.5% near-term rates; the domestic EPA 2019 bases (3%, 7%) cover CO2 only (CH4 and N2O are valued at 0). ${m`D`} is ReEDS's deflator. Health uses one model variant at a time (section 5.5).</p>`)}
  ${sec("m-sup", "9. Support and payer keys", `${M`\Delta G^{\text{SMR}}_{R,2044} \mathrel{+}= S, \qquad \Delta G^{\text{cons}}_{R,2044} \mathrel{-}= s_R\,S, \qquad s_{\text{Utah}} = \text{share}_{\text{UT}}(\text{key}),\ s_{\text{PacifiCorp}} = s_{\text{WECC}} = 1`}
  <p>Keys: SG6 = CA 1.3%, OR 26.2%, WA 7.5%, UT 45.1%, ID 6.0%, WY 13.9%; SG4 = the same without WA and OR, rescaled (UT 68.0%); Utah alone = 100% UT. Both entries are lumps in 2044 and follow the horizon's lump rule.</p>
  <p><b>Re-sized support</b> (an option on the pages). The support that leaves the owner exactly at zero for a chosen horizon and rate:</p>
  ${M`S' = -\frac{\mathrm{PV}_r\big(G^{\text{SMR}} \text{ without support}\big)}{u}, \qquad u = \mathrm{PV}_r\big(\text{a lump of 1 in 2044}\big)`}`)}
  ${sec("m-pv", "10. Present value", `${M`\mathrm{PV}_r = \frac{D_{2004}}{D_{2025}} \cdot 10^{-9} \sum_{y=2026}^{Y} \frac{v_y}{(1+r)^{y-2026}} \quad [\text{2025 \$B}], \qquad \frac{D_{2004}}{D_{2025}} = ${c.to2025.toFixed(4)}`}
  <p>${m`Y`} is 2050 (A), 2080 (B) or 2050 + ${m`T`} (tails). Rates: 1.5, 2, 2.5, 3, 7% and ReEDS's 5.36%.</p>`)}
  ${sec("m-reg", "11. Regions", `${M`G^a_{R} = \sum_{z\in Z_R} G^a_{z}, \quad Z_{\text{Utah}} = \{\text{p25, p26}\},\ Z_{\text{PacifiCorp}} = \{\text{p6, p8, p21, p22, p25, p26}\},\ Z_{\text{WECC}} = \text{all}`}<p>Entries without a zone exist at WECC only (see <a href="#regions">Zones and regions</a>). Regions nest; never add them.</p>`)}
  ${sec("m-view", "12. Resident views and check C3", `<p>Two ways to total the gains to US residents, at WECC:</p>
  ${M`V_1 = G^{\text{cons}} + G^{\text{tax}} + \text{Env}, \qquad \Pi = \sum_g G^g + G^{\text{gas}} + G^{\text{net}}, \qquad V_2 = -\Delta RC + \text{Env} - G^{\text{foreign}}`}
  <p>${m`V_1`} counts consumers, taxpayers and the environment. ${m`V_2`} counts all residents: owners included. Because every payment has a payer and a receiver inside the ledger except real resources and foreign payments, ${m`V_2 = V_1 + \Pi`}. The residual</p>
  ${M`C3 = V_2 - V_1 - \Pi`}
  <p>should be near zero. It splits into an energy term (check C1, section "Wholesale market" on Who pays whom), a capacity term (C2), an RPS term (REC trades not assigned to anyone) and "other". Notebook 02 also offers a marginal cost of public funds above 1 and a foreign ownership share above 0; this page uses 1 and 0.</p>`)}
  ${sec("m-ret", "13. Retail rates", `<p>ReEDS's retail-rate module (run by ReEDS after each run) turns system costs into each state's revenue requirement: the money utilities must collect. It works by state and stops in 2050. From <code>retail/retail_rate_components</code>:</p>
  ${M`RR_{s,y} = \sum_{k \notin\{\text{busbar\_load, end\_use\_load, distpv\_gen, retail\_load}\}} \text{component}_{k,s,y}, \qquad \text{rate}_{s,y} = \frac{RR_{s,y}}{10\cdot\text{retail\_load}_{s,y}}\ [\text{¢/kWh}]`}
  ${M`\Delta RR^{\text{net}}_{s,y} = RR^{\text{run}}_{s,y} - RR^{\text{base}}_{s,y}`}
  <p>This net change is the simulation's retail result: it includes the SMR and everything the SMR displaced. To see the SMR's own part, the module (ReEDS commit 0c0ea27) was rerun on two copies of each run (<code>scripts/retail_rerun.py</code>): "as_is" (unchanged) and "no_smr" (the nuclear-smr rows removed from cap_new_ivrt, capex_ivrt and systemcost_techba, and subtracted from systemcost_ba_retailrate). Generation, flows and prices are left as solved. The SMR's cost of service in state ${m`s`} is</p>
  ${M`C_{s,y} = RR^{\text{as\_is}}_{s,y} - RR^{\text{no\_smr}}_{s,y} \qquad (\text{nonzero only in UT})`}
  <p>Let ${m`R_y`} be the SMR's market revenue (its energy, capacity and RPS revenue from section 5.2, filled in from 2044), and ${m`S^{\text{ann}}_y = S\cdot\text{CRF}`} for ${m`2044 \le y < 2074`}. Two ownership cases replace ${m`C`} with a different charge. Under the default rule ("share cost and benefit"):</p>
  ${M`\Delta RR_{s,y} = \Delta RR^{\text{net}}_{s,y} - C_{s,y} + \mathbb{1}[s=\text{UT}]\,R_y + \text{share}_s\,A_y, \qquad A_y = \begin{cases}\sum_s C_{s,y} - R_y & \text{rate base}\\ S^{\text{ann}}_y & \text{PPA}\end{cases}`}
  <p>Under the alternative rule ("share cost; benefit stays in Utah"):</p>
  ${M`\Delta RR_{s,y} = \Delta RR^{\text{net}}_{s,y} - C_{s,y} + \text{share}_s\,B_y, \qquad B_y = \begin{cases}\sum_s C_{s,y} & \text{rate base}\\ R_y + S^{\text{ann}}_y & \text{PPA}\end{cases}`}
  <p>The <a href="#split">Cost-split rule</a> page explains the choice. The gain to customers is ${m`-\Delta RR`}, discounted from 2026 to 2050 (section 10); the rate change is ${m`\Delta RR_{s,y} / (10\cdot \text{retail\_load}_{s,y}) \times ${c.to2025.toFixed(4)}`} in 2025 ¢/kWh. Retail regions are sets of states: Utah = UT; PacifiCorp states = UT, WY, ID, OR, WA, CA (all utilities in them); WECC = every state with a zone in the runs.</p>`)}
  ${sec("m-chk", "14. Checks", `<ul>
  <li>Energy and capacity closure (C1, C2): every run and solve year within 0.06% (notebook 01).</li>
  <li>Each run's SMR capacity equals its size; no dropped load (notebook 01).</li>
  <li>The support equals the SMR's 2044 capital minus 14.76 × its 2044 operating margin, within 4% (notebook 02).</li>
  <li>The flat 30-year tail rebuilds horizon B: largest difference ${ck.flat_tail_vs_B_max_2004usd} $.</li>
  <li>C3: the "other" part is at most ${ck.C3_other_max_2025B.toExponential(1)} 2025 $B; C3 in total is at most ${ck.C3_total_max_A.toFixed(3)} (A) and ${ck.C3_total_max_B.toFixed(3)} (B) 2025 $B at 2%.</li>
  <li>Retail reruns reproduce each pair's net change from ReEDS's own module output, except California's distribution and administration rows in 2048–2050 (largest gap ${rk.rerun_delta_gap_max_2004M.toFixed(1)} 2004 $M). ${m`C`} outside Utah: ${rk.C_outside_UT_max}. The Utah-alone rate-base case equals the module as run within ${rk.utonly_vs_net_max.toExponential(0)} $.</li>
  <li>This page's own arithmetic (<code>calc.js</code>) matches the notebooks: 6,528 ledger values within 0.0011 and 84 retail values within 0.0001 2025 $B.</li></ul>`)}
  ${sec("m-lim", "15. Limits", `<ul><li>Caleb's ReEDS version (ba40ec23) is not available; his runs differ from public ReEDS in at least the Huntington plant's start year and a 2044 coal closure. The differences are common to all runs of a pair.</li>
  <li>No Idaho or Washington zone belongs to PacifiCorp's hurdle regions; the ledger's PacifiCorp region misses those customers, yet carries their share of the support.</li>
  <li>The retail module stops in 2050 and averages all utilities in a state.</li>
  <li>Gas prices are fixed, so gas producers' gains are about zero by construction.</li>
  <li>The SMR owner's surplus depends on the horizon (see Decisions).</li></ul>`)}
  ${sec("m-rep", "16. Replicating the work", `<ol>
  <li>Get the runs and set the environment variable <code>CNP_RUNS</code> to the folder holding the <code>UON_*</code> run folders.</li>
  <li>In a Python environment with pandas, numpy and pyarrow, run <code>z-ethan/notebooks/01_extract.ipynb</code>: extracts, products by zone (<code>reduce.py</code>), checks C1 and C2.</li>
  <li>Run <code>02_ledger.ipynb</code>: accounts, pairs, horizons, tails, views and checks (<code>results/ledger/</code>, <code>results/exports/02/</code>).</li>
  <li>In the ReEDS environment (with gdxpds), run <code>python scripts/retail_rerun.py &lt;cases&gt; --variant as_is</code> for all runs and <code>--variant no_smr</code> for the SMR runs. The module code is ReEDS commit 0c0ea27 (<code>git archive 0c0ea27</code> of <code>reeds/</code>, <code>postprocessing/</code>, <code>inputs/financials</code>).</li>
  <li>Run <code>03_retail.ipynb</code> (<code>results/exports/03/</code>).</li>
  <li>For this page: <code>python scripts/export_artifact.py</code> (ledger and retail series) and, in the ReEDS environment, <code>python scripts/export_map.py</code> (zone map). The page recomputes every present value in <code>calc.js</code> from those series.</li></ol>`)}`;
  el.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => document.getElementById(b.dataset.go).scrollIntoView({ behavior: "smooth" })));
};
}
