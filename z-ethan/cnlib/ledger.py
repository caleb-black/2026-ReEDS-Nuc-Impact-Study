"""The winners-and-losers ledger: paper AG's ledger (``aglib/ledger.py``) adapted to Caleb's runs.

Each pair is a run with an SMR minus the 0 GW run of the same scenario. A positive entry is a gain to the actor
it names. The definitions follow paper AG's protocol (``ReEDS-paper-AG/z-ethan/docs/protocol.md``) except where
``docs/analysis_map.md`` says otherwise. The changes:

* **Regions.** Entries with a zone are summed into Utah, PacifiCorp and WECC (``cnlib.regions``). Entries
  without one (federal credits, gas producers, the network, the REC trade wedge, allowances, greenhouse gases,
  resource cost) exist for WECC only. The REC wedge also has a Utah row (RECs sold by Utah generators).
* **Support.** The SMR's support is Caleb's shadow price of its prescription (``nuc_smr_dual``, 2004 $/MW) x MW,
  a lump in 2044. Ratepayers pay it (Ethan, 2026-12-03). The payer key splits the charge among states:
  ``SG6`` = PacifiCorp's six states by the 2020 Protocol SG factor; ``SG4`` = the same without WA and OR;
  ``UT_only`` = Utah alone (the retail module's structure). The PacifiCorp and WECC regions pay all of it under
  every key; the Utah region pays its share. The SMR owner receives it in every region (the SMR is in Utah).
* **Gas.** Gas prices are static (``GSw_GasCurve = 2``), so non-power gas consumers have no entry; gas producers
  keep their sales and supply-cost entries (Ethan, 2026-12-03).
* **Health.** ReEDS's own damages (``health_damages_caused_r``, 2004 $, by emitting zone; six model variants)
  replace AG's CACES computation. A region's health entry is the damage caused by emissions in that region.
* **No funding key, no national cap.** Ratepayers fund the SMR, and no run has a national CO2 cap. The state
  allowance key (CA cap) keeps AG's three values.
* **Tails.** AG amendment A24's paths, with the slope taken over the solve years after the SMR enters
  (2044, 2047, 2050) instead of AG's 2041-2050 (Claude's choice, 2026-12-07; open: Caleb decides, see README "Open choices").

Money stays in 2004 $ until :func:`pv`, which converts to 2025 $ with the deflator of ReEDS commit ``0c0ea27``.
"""

from __future__ import annotations

import re
from functools import lru_cache

import numpy as np
import pandas as pd

from cnlib import csvio, paths
from cnlib import groups as G
from cnlib import regions as R

EXTERNAL = paths.DATA / "external"
Y_A = np.arange(2026, 2051)
Y_B = np.arange(2026, 2081)
ANNUITY_YEARS = 30
DEV_RATE = 0.053585                     # ReEDS real system rate after 2026 (1/CRF = pvf_onm = 14.7645)
RATES = {"1.5%": 0.015, "2.0%": 0.02, "2.5%": 0.025, "3%": 0.03, "7%": 0.07, "5.36%": DEV_RATE}
SCC_PAIRS = {"global EPA2023 1.5%": "1.5%", "global EPA2023 2.0%": "2.0%", "global EPA2023 2.5%": "2.5%",
             "domestic EPA2019 3%": "3%", "domestic EPA2019 7%": "7%"}
MCPF = [1.0, 1.25, 1.4]
PHI = [(0.0, 0.0), (0.067, 0.067), (0.42, 0.42), (0.16, 0.237)]
HEALTH = [f"{m} {c}" for m in ("AP2", "EASIUR", "InMAP") for c in ("ACS", "H6C")]
GHG = ["CO2", "CH4", "N2O"]
QUAD_MMBTU = 1e9
SMR_YEAR = 2044
SMR_ZONE = "p25"
PAYER_KEYS = ["SG6", "SG4", "UT_only"]
STATE_ALLOWANCE = ("free", "auctioned", "policy")
STATE_POLICY = {"CA": "auctioned_split"}   # AG amendment A20: CA auctioned, a share returned to consumers
CA_UTILITY_SHARE = 0.42                    # AG review item 15 (CARB proceeds, FY2025-26); carried over
ALLOW_ENTRY = "allowances: state programmes"
WECC = "WECC"


# ---------------------------------------------------------------------------
# Dollars, external values, payers
# ---------------------------------------------------------------------------
@lru_cache(maxsize=None)
def _deflator() -> pd.Series:
    d = pd.read_csv(paths.DATA / "reeds_inputs" / "deflator.csv")
    d.columns = ["year", "deflator"]
    return d.set_index("year")["deflator"]


def deflate_to_2004(dollar_year: int) -> float:
    """Multiplier from ``dollar_year`` dollars to 2004 dollars (ReEDS deflator)."""
    d = _deflator()
    return float(d.loc[int(dollar_year)] / d.loc[2004])


TO2025_FROM_2004 = float(_deflator().loc[2004] / _deflator().loc[2025])


def load_external() -> dict:
    """Carbon values in 2004 $ per tonne, by (basis, gas), as Series over emission year (AG ``load_external``)."""
    sc = pd.read_csv(EXTERNAL / "sc_ghg_epa2023.csv")
    scc = {}
    for rate in ("1.5%", "2.0%", "2.5%"):
        for g in GHG:
            d = sc[(sc["gas"] == g) & (sc["discount_rate"] == rate)]
            scc[(f"global EPA2023 {rate}", g)] = (d.set_index("emission_year")["value"]
                                                   * deflate_to_2004(int(d["dollar_year"].iloc[0])))
    dom = pd.read_csv(EXTERNAL / "sc_co2_domestic.csv")
    dom = dom[dom["estimate"].str.contains("EPA 2019 interim domestic", na=False)
              & dom["estimate"].str.contains("average", na=False)]
    for rate in ("3%", "7%"):
        d = dom[dom["discount_rate"].str.startswith(rate)]
        s = d.set_index("emission_year")["value"] * deflate_to_2004(int(d["dollar_year"].iloc[0]))
        scc[(f"domestic EPA2019 {rate}", "CO2")] = s
        for g in ("CH4", "N2O"):                       # the domestic values cover CO2 only
            scc[(f"domestic EPA2019 {rate}", g)] = s * 0.0
    return {"scc": scc, "payers": payer_shares()}


def payer_shares() -> dict[str, dict[str, float]]:
    """State shares of the SMR support charge under each payer key."""
    f = pd.read_csv(EXTERNAL / "pacificorp_allocation_factors.csv")
    six = f[f["variant"] == "six_state"].set_index("state")["share"].to_dict()
    four = f[f["variant"] == "no_WA_OR"].set_index("state")["share"].to_dict()
    return {"SG6": six, "SG4": four, "UT_only": {"UT": 1.0}}


def region_share(payer: dict[str, float], region: str) -> float:
    """Share of the support charge that consumers in ``region`` pay. Every payer key charges only PacifiCorp
    states, so PacifiCorp and WECC pay all of it."""
    return float(payer.get("UT", 0.0)) if region == "Utah" else 1.0


def series_on(years, s: pd.Series) -> np.ndarray:
    """A by-year series on ``years``: linear inside its range, flat outside."""
    s = s.sort_index()
    return np.interp(years, s.index.values.astype(float), s.values.astype(float))


# ---------------------------------------------------------------------------
# Extract access (all runs are loaded once and split by case)
# ---------------------------------------------------------------------------
_X: dict = {}


def _load(key: str, fname: str | None = None) -> dict:
    if key not in _X:
        f = paths.EXTRACTS / (fname or f"{key.replace('/', '__')}.parquet")
        d = pd.read_parquet(f) if f.exists() else pd.DataFrame(columns=["case"])
        if "t" in d:
            d["t"] = d["t"].astype("int64")
        _X[key] = {c: g.drop(columns="case").reset_index(drop=True) for c, g in d.groupby("case")}
    return _X[key]


def sel(key: str, case: str) -> pd.DataFrame:
    return _load(key).get(case, pd.DataFrame(columns=["t", "Value"]))


def derived(case: str) -> pd.DataFrame:
    return _load("derived_zone", "derived_zone.parquet").get(case)


def recs(case: str) -> pd.DataFrame:
    return _load("derived_recs", "derived_recs.parquet").get(case, pd.DataFrame(columns=["t", "item", "Value"]))


@lru_cache(maxsize=None)
def _zmap() -> pd.DataFrame:
    return R.zone_map()


@lru_cache(maxsize=None)
def _zone_state() -> pd.Series:
    return R.hierarchy().set_index("r")["st"]


# ---------------------------------------------------------------------------
# Accounts of one run: gain levels by region at solve years >= 2026 (2004 $)
# ---------------------------------------------------------------------------
def _by_t(d: pd.DataFrame, years, value="Value") -> pd.Series:
    s = d.groupby("t")[value].sum() if d is not None and len(d) else pd.Series(dtype=float)
    return s.reindex(years).fillna(0.0).astype(float)


def _regional(d: pd.DataFrame, years, zcol="r", value="Value") -> pd.DataFrame:
    """Zone-level rows -> a years x regions table (missing = 0)."""
    if d is None or not len(d):
        return pd.DataFrame(0.0, index=years, columns=R.REGIONS)
    m = d[[zcol, "t", value]].merge(_zmap(), left_on=zcol, right_on="r", how="inner", suffixes=("", "_m"))
    p = m.groupby(["t", "region"])[value].sum().unstack("region")
    return p.reindex(index=years, columns=R.REGIONS).fillna(0.0)


def accounts(case: str) -> tuple[pd.DataFrame, dict]:
    """Long table ``region, actor, entry, kind, t, Value`` plus memo series for the checks."""
    years = np.array(sorted(sel("pvf_onm", case)["t"]))
    years = years[years >= 2026]
    rows = []

    def add(region, actor, entry, kind, s):
        s = pd.Series(s, index=years) if not isinstance(s, pd.Series) else s.reindex(years).fillna(0.0)
        rows.append(pd.DataFrame({"region": region, "actor": actor, "entry": entry, "kind": kind,
                                  "t": years, "Value": s.values.astype(float)}))

    def add_zonal(actor, entry, kind, d, zcol="r", value="Value"):
        tab = _regional(d, years, zcol, value)
        for reg in R.REGIONS:
            add(reg, actor, entry, kind, tab[reg])

    der = derived(case)
    der = der[der["t"] >= 2026]
    item = lambda k: der[der["item"] == k][["r", "t", "Value"]]
    wecc = lambda k: _by_t(der[(der["item"] == k) & (der["r"] == "WECC")], years)
    neg = lambda d: d.assign(Value=-d["Value"])

    # 4.1 electricity consumers, by load zone. P_E includes exports to Canada; their energy payment
    # X = value of Canadian imports - expenditure_flow_int leaves the US ledger (AG amendment A10).
    rev = sel("revenue", case)
    rev = rev[rev["t"] >= 2026].assign(g=lambda d: d["i"].map(G.group))
    imp = rev[(rev["rev_cat"] == "load") & (rev["i"].str.lower() == "can-imports")][["r", "t", "Value"]]
    xint = sel("expenditure_flow_int", case)
    x_can = pd.concat([imp, neg(xint[["r", "t", "Value"]])]) if len(xint) else imp
    add_zonal("electricity consumers", "energy payments", "flow", neg(pd.concat([item("P_E"), neg(x_can)])))
    add_zonal("foreign buyers", "electricity: exports to Canada (energy)", "flow", neg(x_can))
    add_zonal("electricity consumers", "capacity payments", "flow", neg(item("P_C")))
    add_zonal("electricity consumers", "RPS payments", "flow", neg(item("P_R")))
    add_zonal("owners: H2 and DAC production", "electricity payments", "flow",
              neg(pd.concat([item("P_H2_E"), item("P_H2_C")])))

    # 4.6 gas producers (WECC). Static prices: the objective gas cost equals p x Q (checked in notebook 02)
    p = _by_t(sel("repgasprice_nat", case), years)                     # 2004 $/MMBtu
    q_pow = _by_t(sel("repgasquant_nat", case), years) * QUAD_MMBTU
    g_obj = _by_t(sel("gascost_cendiv", case), years)
    add(WECC, "gas producers", "sales: power sector", "flow", p * q_pow)
    add(WECC, "gas producers", "supply cost (ReEDS objective)", "flow", -g_obj)

    # 4.3 taxpayers: federal credit rows of systemcost (negative = credit paid) and state ACP receipts by zone
    sc = sel("systemcost", case)
    sc = sc[sc["t"] >= 2026]
    cr = sc[sc["sys_costs"].str.contains(G.CREDIT)]
    add(WECC, "taxpayers", "credits: ITC", "lump", _by_t(cr[cr["sys_costs"].str.contains(G.ITC)], years))
    add(WECC, "taxpayers", "credits: PTC and 45Q", "flow",
        _by_t(cr[cr["sys_costs"].isin(["op_ptc_payments_negative", "op_co2_incentive_negative"])], years))
    add(WECC, "taxpayers", "credits: H2 PTC", "flow", _by_t(cr[cr["sys_costs"] == "op_h2_ptc_payments_negative"], years))
    sba = sel("systemcost_ba", case)
    add_zonal("taxpayers", "state ACP receipts", "flow", sba[(sba["sys_costs"] == G.ACP) & (sba["t"] >= 2026)])

    # 4.4-4.5 owners by technology group, by zone
    tb = sel("systemcost_techba", case)
    tb = tb[(tb["t"] >= 2026) & tb["sys_costs"].isin(set(sc["sys_costs"]))].copy()
    tb["Value"] = tb["Value"].astype(float)
    tb_raw = tb.copy()
    tb["g"] = tb["i"].map(G.group)
    fuel = (tb["sys_costs"] == "op_fuelcosts_objfn") & tb["i"].map(G.on_gas_curve)
    scale = (p * q_pow / g_obj.where(g_obj != 0)).fillna(1.0)
    tb.loc[fuel, "Value"] = tb.loc[fuel, "Value"] * tb.loc[fuel, "t"].map(scale).values
    for g in G.GROUPS:
        a = G.owner_actor(g)
        rg = rev[rev["g"] == g]
        for cat in ("load", "res_marg", "rps", "charge"):
            add_zonal(a, f"revenue: {cat}", "flow", rg[rg["rev_cat"] == cat])
        tg = tb[tb["g"] == g]
        credit = tg["sys_costs"].str.contains(G.CREDIT)
        itc = tg["sys_costs"].str.contains(G.ITC)
        add_zonal(a, "credits received: ITC", "lump", neg(tg[credit & itc]))
        add_zonal(a, "credits received: PTC, 45Q, H2 PTC", "flow", neg(tg[credit & ~itc]))
        add_zonal(a, "operating costs", "flow", neg(tg[~credit & tg["sys_costs"].str.startswith("op_")]))
        add_zonal(a, "capital costs", "lump", neg(tg[~credit & tg["sys_costs"].str.startswith("inv_")]))

    # 4.4b REC trade wedge to the selling generators (AG amendment A23): WECC, and Utah for Utah sellers
    rc = recs(case)
    rps_assigned = pd.Series(0.0, index=years)
    for g in G.GROUPS:
        for origin, label in {"seller_unbound": "RPS trade wedge: seller's rule not binding",
                              "trade_limits": "RPS trade wedge: trade limits"}.items():
            d = rc[rc["item"].str.startswith(f"wedge_g|{origin}|{g}|", na=False)]
            s = _by_t(d, years)
            add(WECC, G.owner_actor(g), label, "flow", s)
            add("Utah", G.owner_actor(g), label, "flow", _by_t(d[d["item"].str.endswith("|UT")], years))
            rps_assigned = rps_assigned + s

    # 4.7 network (WECC): congestion rent and the systemcost rows that techba does not hold
    add(WECC, "network", "congestion rent: energy", "flow", wecc("CR_E") + wecc("CR_E_vsc"))
    add(WECC, "network", "congestion rent: capacity", "flow", wecc("CR_C") + wecc("CR_C_vsc"))
    sc_nc = sc[~sc["sys_costs"].str.contains(G.CREDIT) & (sc["sys_costs"] != G.ACP)]
    tbn = tb_raw[tb_raw["sys_costs"].isin(set(sc_nc["sys_costs"]))]
    gap = sc_nc.groupby(["sys_costs", "t"])["Value"].sum().sub(
        tbn.groupby(["sys_costs", "t"])["Value"].sum(), fill_value=0.0).rename("Value").reset_index()
    add(WECC, "network", "capital costs (system-level rows)", "lump", -_by_t(gap[gap["sys_costs"].str.startswith("inv_")], years))
    add(WECC, "network", "operating costs (system-level rows)", "flow", -_by_t(gap[gap["sys_costs"].str.startswith("op_")], years))

    # support: shadow price of the prescription x MW, a lump in the SMR's year, at the SMR's zone
    dual = sel("nuc_smr_dual", case)
    lump = 0.0
    if len(dual) and dual["MW"].sum() > 0:
        lump = float((dual["MW"] * dual["dual_usd2004_per_MW"].fillna(0.0)).sum())
        zones = set(dual["r"])
        if zones != {SMR_ZONE} or set(dual["t"]) != {SMR_YEAR}:
            raise ValueError(f"{case}: unexpected SMR prescription {dual.to_dict('records')}")
    s = pd.Series(0.0, index=years)
    if SMR_YEAR in s.index:
        s[SMR_YEAR] = lump
    for reg in R.REGIONS:                       # p25 is in all three regions
        add(reg, "support", "lump", "lump", s)

    # resource cost (view 2, WECC): systemcost without credits and ACP
    add(WECC, "system", "resource cost: capital", "lump", -_by_t(sc_nc[sc_nc["sys_costs"].str.startswith("inv_")], years))
    add(WECC, "system", "resource cost: operating", "flow", -_by_t(sc_nc[sc_nc["sys_costs"].str.startswith("op_")], years))

    # state allowances (AG A14, A20), WECC: the "auctioned" and "policy" rows; "free" = rows not applied
    eirt = sel("emit_irt", case)
    eirt = eirt[(eirt["etype"] == "process") & (eirt["eall"] == "CO2") & (eirt["t"] >= 2026)]
    eirt = eirt.assign(g=eirt["i"].map(G.group), st=eirt["r"].map(_zone_state()))
    spr, sq = sel("state_cap_and_trade_price", case), sel("state_cap_and_trade_quant", case)
    zero = lambda: pd.Series(0.0, index=years)
    pay = {g: zero() for g in G.GROUPS}
    st_imp, st_rec, pol_cons = zero(), zero(), zero()
    for st in (spr["st"].unique() if len(spr) else []):
        pr = _by_t(spr[spr["st"] == st], years)
        if not pr.abs().sum():
            continue
        if STATE_POLICY.get(st) != "auctioned_split":
            raise ValueError(f"{case}: state cap {st} has no allowance rule")
        es = eirt[eirt["st"] == st]
        cap_st = _by_t(sq[sq["st"] == st], years)
        for g in G.GROUPS:
            pay[g] = pay[g] + pr * _by_t(es[es["g"] == g], years)
        st_imp = st_imp + pr * (cap_st - _by_t(es, years))
        st_rec = st_rec + pr * cap_st
    for g in G.GROUPS:
        add(WECC, "allowance", f"state|{G.owner_actor(g)}", "flow", -pay[g])
    add(WECC, "allowance", "state|network", "flow", -st_imp)
    add(WECC, "allowance", "state|taxpayers", "flow", st_rec)
    add(WECC, "allowance", "statepol|taxpayers", "flow", (1 - CA_UTILITY_SHARE) * st_rec)
    add(WECC, "allowance", "statepol|electricity consumers", "flow", CA_UTILITY_SHARE * st_rec)

    # emissions (WECC, tonnes) and health damages (by emitting zone, 2004 $; stored as gains)
    em = sel("emit_nat", case)
    for gname in GHG:
        for et in ("process", "upstream"):
            add(WECC, "emissions", f"{gname} {et}", "flow", _by_t(em[(em["eall"] == gname) & (em["etype"] == et)], years))
    hd = sel("health_damages_caused_r", case).rename(columns={"year": "t", "damage_$": "damage"})
    hd = hd[hd["t"] >= 2026]
    for v in HEALTH:
        m, c = v.split()
        add_zonal("environment", f"health: {v}", "flow", hd[(hd["model"] == m) & (hd["cr"] == c)].assign(damage=lambda d: -d["damage"]),
                  zcol="ba", value="damage")

    memo = dict(years=years, p=p, q_pow=q_pow, g_obj=g_obj, support=lump, rps_assigned=rps_assigned,
                acp_nat=_by_t(sc[sc["sys_costs"] == G.ACP], years),
                credit_sys=_by_t(cr, years), credit_tb=_by_t(tb_raw[tb_raw["sys_costs"].str.contains(G.CREDIT)], years),
                st_rec=st_rec)
    return pd.concat(rows, ignore_index=True), memo


_ACC: dict = {}


def accounts_cached(case: str):
    if case not in _ACC:
        _ACC[case] = accounts(case)
    return _ACC[case]


# ---------------------------------------------------------------------------
# Time handling
# ---------------------------------------------------------------------------
def flow(s: pd.Series, horizon: str, start: int | None = SMR_YEAR) -> np.ndarray:
    """A by-solve-year flow difference on horizon A (2026-2050) or B (2050 value held to 2080). Linear between
    solve years, and zero before ``start``: every run equals its baseline before the SMR enters in 2044, so a
    line from 2041 would start the SMR's revenue, the consumers' savings and the emission changes in 2042-2043,
    before the plant exists (Claude, 2026-12-08)."""
    a = np.interp(Y_A, s.index.values.astype(float), s.values.astype(float))
    if start is not None:
        a[Y_A < start] = 0.0
    return a if horizon == "A" else np.concatenate([a, np.full(len(Y_B) - len(Y_A), a[-1])])


def lump(s: pd.Series, horizon: str, crf: float) -> np.ndarray:
    """Horizon A: each lump as 30 payments of lump x CRF from the year after its solve year, kept to 2050.
    Horizon B: whole in its solve year."""
    yrs = Y_A if horizon == "A" else Y_B
    out = np.zeros(len(yrs))
    for t, v in s.items():
        if horizon == "B":
            out[yrs == t] += v
        else:
            out[(yrs > t) & (yrs <= t + ANNUITY_YEARS)] += v * crf
    return out


def pv(arr, rate: float) -> float:
    """Present value to 2026 in 2025 $B of an annual 2004 $ array that starts in 2026."""
    a = np.asarray(arr, dtype=float)
    yrs = 2026 + np.arange(len(a))
    return float((a / (1.0 + rate) ** (yrs - 2026)).sum()) * TO2025_FROM_2004 / 1e9


def crf_of(case: str) -> float:
    """CRF after 2026 = 1 / pvf_onm (14.7645 in these runs); checked constant in notebook 02."""
    pv_onm = sel("pvf_onm", case)
    v = pv_onm.loc[pv_onm["t"] >= 2026, "Value"].unique()
    if len(v) != 1:
        raise ValueError(f"{case}: pvf_onm varies after 2026: {v}")
    return 1.0 / float(v[0])


# ---------------------------------------------------------------------------
# One pair: differences, environment, support charge
# ---------------------------------------------------------------------------
KEY = ["region", "actor", "entry", "kind", "t"]


def pair(run: str, ext: dict, base: str | None = None) -> dict:
    """Ledger of ``run`` against its 0 GW baseline: annual gains by region on horizons A and B."""
    base = base or paths.baseline(run)
    A, ma = accounts_cached(run)
    B, mb = accounts_cached(base)
    if not np.array_equal(ma["years"], mb["years"]):
        raise ValueError(f"solve years differ: {run} vs {base}")
    D = A.merge(B, on=KEY, how="outer", suffixes=("_run", "_base")).fillna({"Value_run": 0.0, "Value_base": 0.0})
    D["Value"] = D["Value_run"] - D["Value_base"]
    crf = crf_of(run)
    out = {"run": run, "base": base, "years": ma["years"], "memo_run": ma, "memo_base": mb, "delta": D, "crf": crf}
    for h in ("A", "B"):
        out[h] = annual(D, h, crf, ext)
    return out


def annual(D: pd.DataFrame, h: str, crf: float, ext: dict) -> pd.DataFrame:
    """Rows (region, actor, entry) x years on horizon ``h``: the differences, the GHG lines and the support
    charge. Every row is a gain to its actor."""
    yrs = Y_A if h == "A" else Y_B
    out = {}
    for (reg, a, e, k), d in D.groupby(["region", "actor", "entry", "kind"], sort=False):
        s = d.set_index("t")["Value"]
        out[(reg, a, e)] = flow(s, h) if k == "flow" else lump(s, h, crf)
    ann = pd.DataFrame(out, index=yrs).T
    ann.index.names = ["region", "actor", "entry"]
    return add_derived(ann, yrs, ext)


def ghg_gain(ann: pd.DataFrame, yrs, ext: dict, basis: str) -> np.ndarray:
    tot = np.zeros(len(yrs))
    for g in GHG:
        de = ann.loc[(WECC, "emissions", f"{g} process")].values + ann.loc[(WECC, "emissions", f"{g} upstream")].values
        tot += -de * series_on(yrs, ext["scc"][(basis, g)])
    return tot


def add_derived(ann: pd.DataFrame, yrs, ext: dict, ghg: dict | None = None) -> pd.DataFrame:
    """Append the GHG gains (WECC) and, per region, the SMR support received and its charge to consumers under
    each payer key. ``ghg`` overrides the GHG lines (the tail module's tonnes treatment)."""
    rows = {}
    for basis in SCC_PAIRS:
        rows[(WECC, "environment", f"GHG: {basis}")] = (ghg or {}).get(basis, ghg_gain(ann, yrs, ext, basis))
    for reg in R.REGIONS:
        s = ann.loc[(reg, "support", "lump")].values
        rows[(reg, "owners: SMR (new)", "support received")] = s
        for key, shares in ext["payers"].items():
            rows[(reg, "electricity consumers", f"SMR support charge [{key}]")] = -region_share(shares, reg) * s
    extra = pd.DataFrame(rows, index=yrs).T
    extra.index.names = ann.index.names
    return pd.concat([ann, extra])


# ---------------------------------------------------------------------------
# Readouts
# ---------------------------------------------------------------------------
NOT_ACTORS = ("support", "system", "emissions", "allowance")


def gains(ann: pd.DataFrame, payer: str, allowance: str = "free") -> pd.DataFrame:
    """The actor entries of one horizon under one payer key and one state-allowance key: rows (region, actor,
    entry). The support charges of the other payer keys and the bookkeeping rows are dropped."""
    keep = [k for k in ann.index if k[1] not in NOT_ACTORS
            and not (k[2].startswith("SMR support charge [") and k[2] != f"SMR support charge [{payer}]")]
    t = ann.loc[keep].copy()
    if allowance in ("auctioned", "policy"):
        pre = "state|" if allowance == "auctioned" else "statepol|"
        al = ann.loc[[k for k in ann.index if k[1] == "allowance" and k[2].startswith(pre)]]
        if allowance == "policy":     # CA: emitters and the network pay as under "auctioned"
            al = pd.concat([ann.loc[[k for k in ann.index if k[1] == "allowance" and k[2].startswith("state|")
                                     and not k[2].endswith("|taxpayers")]], al])
        al = al.copy()
        al.index = pd.MultiIndex.from_tuples([(reg, e.split("|", 1)[1], ALLOW_ENTRY) for reg, _, e in al.index],
                                             names=t.index.names)
        t = pd.concat([t, al]).groupby(level=[0, 1, 2], sort=False).sum()
    return t


def entry_pvs(out: dict, horizons=("A", "B")) -> pd.DataFrame:
    """Every actor entry as a PV (2025 $B) at every rate, per region, horizon and payer key (free allowances).
    Entries that do not depend on the payer carry payer = "any"."""
    rows = []
    for h in horizons:
        ann = out[h]
        for (reg, a, e), v in ann.iterrows():
            if a in NOT_ACTORS:
                continue
            payer = e[len("SMR support charge ["):-1] if e.startswith("SMR support charge [") else "any"
            rows.append(dict(region=reg, actor=a, entry=e, horizon=h, payer=payer,
                             **{f"PV_{k}": pv(v.values, r) for k, r in RATES.items()}))
    return pd.DataFrame(rows)


VIEW1_ACTORS = ("electricity consumers", "taxpayers")


def views(out: dict, horizons=("A", "B"), bases=None, health=None, mcpf=None, phi=None,
          allowances=STATE_ALLOWANCE) -> pd.DataFrame:
    """Both resident views and check C3 at WECC, as PVs in 2025 $B (AG ``views``). The payer key does not
    matter at WECC: every key charges the whole support to WECC consumers, so SG6 is used."""
    bases = SCC_PAIRS if bases is None else {b: SCC_PAIRS[b] for b in bases}
    health = HEALTH if health is None else health
    mcpf = MCPF if mcpf is None else mcpf
    phi = PHI if phi is None else phi
    res = []
    for h in horizons:
        ann = out[h]
        sc_res = ann.loc[(WECC, "system", "resource cost: capital")].values + ann.loc[(WECC, "system", "resource cost: operating")].values
        for al in allowances:
            tab = gains(ann, "SG6", al).xs(WECC, level="region")
            actor = tab.index.get_level_values(0)
            ent = tab.index.get_level_values(1)
            state_rec = ent.isin(["state ACP receipts", ALLOW_ENTRY])
            tax_gain = tab[(actor == "taxpayers") & ~state_rec].sum().values
            v1_money = tab[actor.isin(VIEW1_ACTORS)].sum().values
            is_pi = actor.str.startswith("owners: ") | actor.isin(["gas producers", "network"])
            pi = tab[is_pi].sum().values
            pi_gas = tab[actor == "gas producers"].sum().values
            pi_power = pi - pi_gas
            foreign = tab[actor.str.startswith("foreign")].sum().values
            for basis, rk in bases.items():
                r = RATES[rk]
                ghg = ann.loc[(WECC, "environment", f"GHG: {basis}")].values
                for hv in health:
                    env = ghg + ann.loc[(WECC, "environment", f"health: {hv}")].values
                    for m in mcpf:
                        dw = (m - 1.0) * tax_gain
                        v1 = v1_money + dw + env
                        for phi_p, phi_g in phi:
                            phipi = phi_p * pi_power + phi_g * pi_gas
                            v2 = sc_res + dw + env - foreign - phipi
                            c3 = v2 - v1 - (pi - phipi)
                            res.append(dict(horizon=h, allowance_state=al, scc_basis=basis, rate=rk, health_model=hv,
                                            mcpf=m, phi=phi_p, phi_gas=phi_g, view1=pv(v1, r), view2=pv(v2, r),
                                            profits_domestic=pv(pi - phipi, r), deadweight=pv(dw, r),
                                            env_ghg=pv(ghg, r), env_health=pv(env - ghg, r),
                                            minus_d_resource_cost=pv(sc_res, r), foreign_gain=pv(foreign, r),
                                            C3_residual=pv(c3, r)))
    return pd.DataFrame(res)



def c3_terms(ann: pd.DataFrame) -> dict[str, np.ndarray]:
    """C3's residual split into named market terms at WECC (annual, 2004 $). The resource-cost identity makes
    the cost, credit and support terms zero; the energy, capacity and RPS terms are checks C1, C2 and AG's RPS
    residual (consumers' RPS payments against RPS revenue, the REC wedge and ACP receipts). Their sum equals
    -C3 in every year."""
    g = gains(ann, "SG6").xs(WECC, level="region")
    g = g[g.index.get_level_values(0) != "environment"]
    a, e = g.index.get_level_values(0), g.index.get_level_values(1)
    s = lambda m: g[m].sum().values
    sc = (ann.loc[(WECC, "system", "resource cost: capital")].values
          + ann.loc[(WECC, "system", "resource cost: operating")].values)
    E = s(e.isin(["energy payments", "electricity: exports to Canada (energy)", "revenue: load", "revenue: charge",
                  "congestion rent: energy"]) | ((a == "owners: H2 and DAC production") & (e == "electricity payments")))
    C = s(e.isin(["capacity payments", "revenue: res_marg", "congestion rent: capacity"]))
    Rr = s(e.isin(["RPS payments", "revenue: rps", "state ACP receipts"]) | e.str.startswith("RPS trade wedge"))
    total = g.sum().values - sc
    return {"energy": E, "capacity": C, "RPS": Rr, "other": total - E - C - Rr, "total": total}
