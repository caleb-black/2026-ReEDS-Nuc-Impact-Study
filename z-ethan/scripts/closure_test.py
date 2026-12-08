"""AG checks C1 and C2 (protocol section 6) on CSV outputs, plus a first look at the consumer payment change."""
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(sys.argv[1]) / "runs"


def rd(run, k):
    return pd.read_csv(ROOT / run / "outputs" / f"{k}.csv")  # duplicate '*' headers become '*', '*.1', '*.2'


def by_t(df, v="Value"):
    return df.groupby("t")[v].sum()


def reduce(run):
    price, quant = rd(run, "reqt_price"), rd(run, "reqt_quant")
    hours = rd(run, "hours").rename(columns={"Value": "hours"})
    loss = rd(run, "tranloss").rename(columns={"Value": "loss"})
    prod = rd(run, "prod_load")
    rev = rd(run, "revenue_nat")

    def cat(df, c, n):
        return df[df["*"] == c].rename(columns={"*.2": "allh", "Value": n})[["r", "allh", "t", n]]

    pl, ql = cat(price, "load", "p"), cat(quant, "load", "q")
    pr, qr = cat(price, "res_marg", "p"), cat(quant, "res_marg", "q")
    out = {}
    m = pl.merge(ql, on=["r", "allh", "t"]); out["P_E"] = by_t(m.assign(v=m.p * m.q), "v")
    m = pr.merge(qr, on=["r", "allh", "t"]); out["P_C"] = by_t(m.assign(v=m.p * m.q), "v")
    ps = price[price["*"] == "state_rps"].rename(columns={"Value": "p"})
    qs = quant[quant["*"] == "state_rps"].rename(columns={"Value": "q"})
    m = ps.merge(qs, on=["*.1", "r", "t"]); out["P_R"] = by_t(m.assign(v=m.p * m.q), "v")
    pl2 = prod.groupby(["r", "allh", "t"], as_index=False)["Value"].sum()
    m = pl2.merge(pl, on=["r", "allh", "t"]).merge(hours, on="allh"); out["P_H2_E"] = by_t(m.assign(v=m.Value * m.p * m.hours), "v")
    m = pl2.merge(pr, on=["r", "allh", "t"]); out["P_H2_C"] = by_t(m.assign(v=m.Value * m.p), "v")
    for key, p, h, tag in [("tran_flow_all_rep", pl, hours, "E"), ("tran_flow_all_stress", pr, None, "C")]:
        fl = rd(run, key).rename(columns={"Value": "F"})
        m = fl.merge(loss, on=["r", "rr", "trtype"], how="left").fillna({"loss": 0.0})
        m = m.merge(p.rename(columns={"p": "p_from"}), on=["r", "allh", "t"], how="left")
        m = m.merge(p.rename(columns={"r": "rr", "p": "p_to"}), on=["rr", "allh", "t"], how="left").fillna({"p_from": 0, "p_to": 0})
        m["v"] = m.F * (m.p_to * (1 - m.loss) - m.p_from)
        if h is not None:
            m = m.merge(h, on="allh"); m["v"] *= m.hours
        vsc = m.trtype == "VSC"
        out[f"CR_{tag}"] = by_t(m[~vsc], "v"); out[f"CR_{tag}_vsc"] = by_t(m[vsc], "v")
    for c in ["load", "charge", "res_marg", "rps"]:
        out[f"rev_{c}"] = by_t(rev[rev.rev_cat == c])
    d = pd.DataFrame(out).fillna(0.0)
    d["C1_resid"] = d.P_E + d.P_H2_E - d.rev_load - d.rev_charge - d.CR_E - d.CR_E_vsc
    d["C2_resid"] = d.P_C - d.rev_res_marg - d.CR_C - d.CR_C_vsc - d.P_H2_C
    return d


pd.set_option("display.width", 250, "display.max_columns", 30)
base, pol = sys.argv[2], sys.argv[3]
a, b = reduce(base), reduce(pol)
yrs = [2026, 2035, 2044, 2047, 2050]
print("Levels (2004 $B) and residual shares,", pol)
lv = b.loc[yrs, ["P_E", "P_C", "P_R", "rev_load", "rev_res_marg", "CR_E", "CR_E_vsc", "CR_C", "C1_resid", "C2_resid"]] / 1e9
lv["C1_share_%"] = 100 * b.C1_resid / b.P_E
lv["C2_share_%"] = 100 * b.C2_resid / b.P_C.where(b.P_C != 0)
print(lv.round(4).to_string())
print("\nDelta policy - base (2004 $M):", pol, "-", base)
dd = (b - a).loc[[2041, 2044, 2047, 2050], ["P_E", "P_C", "P_R", "rev_load", "rev_res_marg", "CR_E", "C1_resid", "C2_resid"]] / 1e6
print(dd.round(2).to_string())
