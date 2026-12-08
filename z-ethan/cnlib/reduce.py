"""Per-run reducers: products of prices and quantities that must be formed before any aggregation.

Adapted from paper AG's ``aglib/reduce.py`` (``reduce_run``, ``reduce_run_recs``). Two changes:

* The inputs are CSV files (``cnlib.csvio``), and the zone-to-state map is the run's own ``hierarchy.csv``.
* Consumer items stay by zone, so that the ledger can sum them into the three regions (``cnlib.regions``).
  Items without a single zone (congestion rent, the REC trade terms, reserves) carry ``r = "WECC"``, as AG kept
  them national in its census-division readouts (AG amendment A16).

Units: money items are 2004 $ per year; ``Q_E`` is MWh per year, ``Q_oper_res`` MW-h of reserve requirement.

=============  ==============================================================================================
item           definition (AG ``aglib/reduce.py``)
=============  ==============================================================================================
P_E            sum over h of reqt_price(load) x reqt_quant(load), by zone; includes exports to Canada
P_C            sum over stress slices of reqt_price(res_marg) x reqt_quant(res_marg), by zone
P_R            sum over RPS category of reqt_price(state_rps) x reqt_quant(state_rps), by zone
Q_E            sum of reqt_quant(load), by zone
P_H2_E, P_H2_C electricity payments of H2/DAC production load (energy, capacity), by zone
CR_E, CR_C     congestion rent on representative and stress slices, non-VSC routes (r = WECC)
CR_E_vsc, ...  the same on VSC routes (r = WECC)
REC_paid       RECs x the buying state's RPS price (r = WECC)
REC_recv       RECs x the selling state's RPS price (r = WECC)
Q_oper_res     sum of reqt_quant(oper_res); reqt_price has no oper_res rows (r = WECC)
=============  ==============================================================================================

Checks C1 and C2 (AG protocol §6), summed over zones:
    C1  P_E + P_H2_E = revenue(load) + revenue(charge) + CR_E + CR_E_vsc
    C2  P_C          = revenue(res_marg) + CR_C + CR_C_vsc + P_H2_C
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from cnlib import csvio, paths
from cnlib.groups import group

NETWORK = "WECC"        # zone label of items that belong to no single zone


def _by(df, value, keys=("r", "t")):
    return df.groupby(list(keys), as_index=False)[value].sum().rename(columns={value: "Value"})


def _rent(flow, loss, price, hours=None):
    """Congestion rent by year: sum of [hours x] F(r->rr) x (p_rr x (1 - loss) - p_r); (non-VSC, VSC)."""
    m = flow.merge(loss, on=["r", "rr", "trtype"], how="left").fillna({"loss": 0.0})
    m = m.merge(price.rename(columns={"p": "p_from"}), on=["r", "allh", "t"], how="left")
    m = m.merge(price.rename(columns={"r": "rr", "p": "p_to"}), on=["rr", "allh", "t"], how="left")
    m = m.fillna({"p_from": 0.0, "p_to": 0.0})
    m["v"] = m["F"] * (m["p_to"] * (1.0 - m["loss"]) - m["p_from"])
    if hours is not None:
        m = m.merge(hours, on="allh", how="left")
        m["v"] *= m["hours"]
    vsc = m["trtype"] == "VSC"
    by_t = lambda d: d.groupby("t")["v"].sum()
    return by_t(m[~vsc]), by_t(m[vsc])


def _rps_prices(price, zone_state):
    p = price[price["*"] == "state_rps"][["*.1", "r", "t", "Value"]].rename(columns={"Value": "p"})
    ps = p.assign(st=p["r"].map(zone_state)).groupby(["*.1", "st", "t"], as_index=False)["p"].first()
    return ps.rename(columns={"*.1": "pcat"})


def _recs_priced(recs, ps):
    """RECs with the seller-state (p_src) and buyer-state (p_dst) prices of their parent category."""
    recs = recs.assign(pcat=recs["RPSCat"].replace({"RPS_Bundled": "RPS_All", "CES_Bundled": "CES"}))
    m = recs.merge(ps.rename(columns={"p": "p_src"}), on=["pcat", "st", "t"], how="left")
    m = m.merge(ps.rename(columns={"st": "ast", "p": "p_dst"}), on=["pcat", "ast", "t"], how="left")
    return m.fillna({"p_src": 0.0, "p_dst": 0.0})


def reduce_run(case: str) -> pd.DataFrame:
    """The items of one run as a long table ``r, t, item, Value`` (all solve years)."""
    rd = lambda k: csvio.read_key(case, k, required=True)
    price, quant, recs, prod = rd("reqt_price"), rd("reqt_quant"), rd("rec_outputs"), rd("prod_load")
    hours = rd("hours").rename(columns={"Value": "hours"})
    loss = rd("tranloss").rename(columns={"Value": "loss"})
    zone_state = csvio.read_input(case, "hierarchy").set_index("r")["st"]

    def cat(df, c, name):
        d = df[df["*"] == c].rename(columns={"*.2": "allh", "Value": name})
        return d[["r", "allh", "t", name]]

    p_load, q_load = cat(price, "load", "p"), cat(quant, "load", "q")
    p_rm, q_rm = cat(price, "res_marg", "p"), cat(quant, "res_marg", "q")
    p_rps = price[price["*"] == "state_rps"][["*.1", "r", "t", "Value"]].rename(columns={"Value": "p"})
    q_rps = quant[quant["*"] == "state_rps"][["*.1", "r", "t", "Value"]].rename(columns={"Value": "q"})

    parts = []
    add = lambda d, item: parts.append(d.assign(item=item))
    m = p_load.merge(q_load, on=["r", "allh", "t"])
    add(_by(m.assign(v=m.p * m.q), "v"), "P_E")
    m = p_rm.merge(q_rm, on=["r", "allh", "t"])
    add(_by(m.assign(v=m.p * m.q), "v"), "P_C")
    m = p_rps.merge(q_rps, on=["*.1", "r", "t"])
    add(_by(m.assign(v=m.p * m.q), "v"), "P_R")
    add(_by(q_load, "q"), "Q_E")
    if prod is not None:
        pl = prod.groupby(["r", "allh", "t"], as_index=False)["Value"].sum()
        m = pl.merge(p_load, on=["r", "allh", "t"]).merge(hours, on="allh")
        add(_by(m.assign(v=m.Value * m.p * m.hours), "v"), "P_H2_E")
        m = pl.merge(p_rm, on=["r", "allh", "t"])
        add(_by(m.assign(v=m.Value * m.p), "v"), "P_H2_C")

    net = {}
    for key, p, h, tag in [("tran_flow_all_rep", p_load, hours, "E"), ("tran_flow_all_stress", p_rm, None, "C")]:
        fl = rd(key).rename(columns={"Value": "F"})[["r", "rr", "allh", "trtype", "t", "F"]]
        net[f"CR_{tag}"], net[f"CR_{tag}_vsc"] = _rent(fl, loss[["r", "rr", "trtype", "loss"]], p, h)
    if recs is not None:
        m = _recs_priced(recs, _rps_prices(price, zone_state))
        net["REC_paid"] = m.assign(v=m.Value * m.p_dst).groupby("t")["v"].sum()
        net["REC_recv"] = m.assign(v=m.Value * m.p_src).groupby("t")["v"].sum()
    net["Q_oper_res"] = quant[quant["*"] == "oper_res"].groupby("t")["Value"].sum()
    for k, s in net.items():
        if len(s):
            add(pd.DataFrame({"r": NETWORK, "t": s.index, "Value": s.values}), k)

    out = pd.concat(parts, ignore_index=True)
    out["t"] = out["t"].astype("int64")
    return out[["r", "t", "item", "Value"]].sort_values(["item", "r", "t"]).reset_index(drop=True)


WEDGE_ORIGINS = ["seller_unbound", "double_count", "trade_limits", "voluntary"]
PRICE_TOL = 1e-6   # 2004 $/REC: a selling state's price at or below this counts as zero


def reduce_run_recs(case: str) -> pd.DataFrame:
    """The REC trade wedge (``REC_paid - REC_recv``) split by origin, as AG ``reduce_run_recs`` (amendment A23).

    Long table ``t, item, Value``. Items ``wedge|<origin>`` (2004 $ per year); ``wedge_g|<origin>|<group>|<st>``
    split each by the selling technology's owner group and the selling state (AG split by census division;
    states serve the regions here); ``Q|seller_unbound``, ``Q|seller_priced``, ``Q|voluntary`` (RECs);
    ``min_ratio|seller_priced`` (a ratio; never sum it). See AG's docstring for the origins.
    """
    price, recs = csvio.read_key(case, "reqt_price"), csvio.read_key(case, "rec_outputs")
    if recs is None:
        return pd.DataFrame(columns=["t", "item", "Value"])
    zone_state = csvio.read_input(case, "hierarchy").set_index("r")["st"]
    m = _recs_priced(recs, _rps_prices(price, zone_state))
    own = m["st"] == m["ast"]
    assert ((m.loc[own, "p_dst"] - m.loc[own, "p_src"]).abs() < 1e-9).all(), "own-state RECs carry no wedge"
    m = m[~own]
    vol = m["ast"] == "voluntary"
    unb = ~vol & (m["p_src"] <= PRICE_TOL)
    pri = ~vol & ~unb
    gap = m["p_dst"] - m["p_src"]
    dc = gap.where(gap < m["p_src"], m["p_src"])
    parts = {"seller_unbound": (unb, gap), "double_count": (pri, dc), "trade_limits": (pri, gap - dc),
             "voluntary": (vol, gap)}
    out = []
    for k, (sel, w) in parts.items():
        d = m[sel]
        v = (d["Value"] * w[sel]).astype(float)
        out.append(pd.DataFrame({"t": d["t"], "item": f"wedge|{k}", "Value": v}))
        out.append(pd.DataFrame({"t": d["t"], "item": "wedge_g|" + k + "|" + d["i"].map(group) + "|" + d["st"],
                                 "Value": v}))
    for k, sel in (("seller_unbound", unb), ("seller_priced", pri), ("voluntary", vol)):
        out.append(pd.DataFrame({"t": m.loc[sel, "t"], "item": f"Q|{k}", "Value": m.loc[sel, "Value"].astype(float)}))
    out = pd.concat(out, ignore_index=True).groupby(["t", "item"], as_index=False)["Value"].sum()
    d = m[pri]
    ratio = (d["p_dst"] / d["p_src"]).groupby(d["t"]).min()
    out = pd.concat([out, pd.DataFrame({"t": ratio.index, "item": "min_ratio|seller_priced", "Value": ratio.values})])
    out["t"] = out["t"].astype("int64")
    return out[["t", "item", "Value"]].sort_values(["item", "t"]).reset_index(drop=True)


def reduce_cases(cases=None, fn=None, fname: str = "derived_zone.parquet", out: Path | None = None,
                 skip_existing: bool = False, verbose: bool = True) -> Path:
    """Run ``fn`` (default :func:`reduce_run`) over ``cases`` and merge into ``<out>/<fname>``.

    Rows of cases already in the file are replaced. With ``skip_existing``, those cases are not reduced again.
    For the REC wedge pass ``fn=reduce_run_recs, fname="derived_recs.parquet"``.
    """
    paths.require_runs()
    fn = fn or reduce_run
    cases = list(cases or paths.all_cases())
    dst = Path(out or paths.EXTRACTS) / fname
    if skip_existing and dst.exists():
        done = set(pd.read_parquet(dst, columns=["case"])["case"])
        cases = [c for c in cases if c not in done]
        if not cases:
            return dst
    frames = []
    for c in cases:
        frames.append(fn(c).assign(case=c))
        if verbose:
            print(f"{c}: reduced")
    new = pd.concat(frames, ignore_index=True)
    new = new[["case", *[k for k in new.columns if k != "case"]]]
    if dst.exists():
        old = pd.read_parquet(dst)
        new = pd.concat([old[~old["case"].isin(new["case"].unique())], new], ignore_index=True)
    dst.parent.mkdir(parents=True, exist_ok=True)
    keys = ["case", "item", *(["r"] if "r" in new else []), "t"]
    new.sort_values(keys).to_parquet(dst, engine="pyarrow", compression="zstd", index=False)
    return dst


def closure(derived: pd.DataFrame, revenue_nat: pd.DataFrame) -> pd.DataFrame:
    """Checks C1 and C2 per run and year from the WECC sums. Columns: case, t, the terms, both residuals and
    their shares of the gross payment (AG §6 flags shares above 0.5%)."""
    d = derived.groupby(["case", "t", "item"])["Value"].sum().unstack("item").fillna(0.0)
    r = revenue_nat.groupby(["case", "t", "rev_cat"])["Value"].sum().unstack("rev_cat").fillna(0.0)
    m = d.join(r, how="left").fillna(0.0)
    g = lambda k: m[k] if k in m else 0.0
    m["C1_residual"] = g("P_E") + g("P_H2_E") - g("load") - g("charge") - g("CR_E") - g("CR_E_vsc")
    m["C2_residual"] = g("P_C") - g("res_marg") - g("CR_C") - g("CR_C_vsc") - g("P_H2_C")
    m["C1_share"] = m["C1_residual"] / g("P_E")
    m["C2_share"] = m["C2_residual"] / m["P_C"].where(m["P_C"] != 0) if "P_C" in m else 0.0
    return m.reset_index()
