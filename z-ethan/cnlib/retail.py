"""Retail-rate results by state and region, in two SMR ownership cases and three payer keys.

Sources (all in the module's dollars, 2004 $):
* ``orig``: the retail module as ReEDS ran it at the end of each run (extract ``retail/retail_rate_components``).
  The net change of a pair (run minus its 0 GW baseline) is the simulation's retail result: it nets the SMR
  against the builds it avoids (Ethan, 2026-12-07: "the offset is kind of the point of doing a simulation").
* ``as_is`` and ``no_smr``: reruns of the module (commit ``0c0ea27``, ``scripts/retail_rerun.py``) on the same
  run, unchanged and with the SMR's capital and operating rows removed. Their difference is the SMR's own cost of
  service C(s, t): depreciation, debt interest, equity return, income tax, capitalized FOM and operating costs.
  The rerun's levels differ from ReEDS's own before 2035 (historical capital and FERC data of Caleb's ReEDS
  version), but run-to-run differences agree to within 0.04 2004 $M (notebook 03 checks every pair).

Cases. R(t) is the SMR's market revenue (energy, capacity, RPS; ledger accounts at zone p25), S the support lump
(shadow price x MW, 2044), CRF the ReEDS capital recovery factor (30 years). The above-market cost A(t) is
  rate_base:  A = sum_s C(s, t) - R(t)        the utility owns the SMR and recovers its cost of service
  ppa:        A = S x CRF for 2044-2073        the owner sells at market plus a level support payment
State s's change in revenue requirement:
  dRR_case(s, t) = dRR_net(s, t) - C(s, t) + [s = UT] R(t) + share_s A(t)
Utah keeps the SMR's market value because the module already credits Utah with the SMR's energy through its
interstate flows; only the cost above market moves between states (Claude's choice, 2026-12-07; open: Caleb decides,
see README "Open choices"). With the ``UT_only`` key the rate-base case equals the module's own result.
"""
from __future__ import annotations

from functools import lru_cache

import numpy as np
import pandas as pd

from cnlib import ledger as L, paths

RERUN = paths.RESULTS / "retail_rerun"
NOT_COST = ["busbar_load", "end_use_load", "distpv_gen", "retail_load"]
YEARS = np.arange(2026, 2051)
CASES = [("rate_base", k) for k in L.PAYER_KEYS] + [("ppa", k) for k in L.PAYER_KEYS]
PACIFICORP_STATES = ["UT", "WY", "ID", "OR", "WA", "CA"]


@lru_cache(maxsize=None)
def _orig() -> pd.DataFrame:
    d = pd.read_parquet(paths.EXTRACTS / "retail__retail_rate_components.parquet")
    return d[d["t"] >= 2026]


@lru_cache(maxsize=None)
def components(case: str, source: str = "orig") -> pd.DataFrame:
    """Module components by (state, t) for t >= 2026, numeric columns only, NaN as 0."""
    if source == "orig":
        d = _orig()
        d = d[d["case"] == case].drop(columns="case")
    else:
        d = pd.read_csv(RERUN / source / f"{case}__retail_rate_components.csv", index_col=0)
        d = d[d["t"] >= 2026]
    d = d.set_index(["state", "t"]).sort_index()
    return d.select_dtypes("number").fillna(0.0)


def revenue_requirement(c: pd.DataFrame) -> pd.Series:
    return c.drop(columns=[x for x in NOT_COST if x in c]).sum(axis=1)


def smr_charge(case: str) -> pd.DataFrame:
    """C(s, t) by component: the as_is rerun minus the no_smr rerun."""
    a, b = components(case, "as_is"), components(case, "no_smr")
    return a.sub(b, fill_value=0.0).drop(columns=[x for x in NOT_COST if x in a])


def _annual(s: pd.Series, start: int = L.SMR_YEAR) -> np.ndarray:
    """A solve-year series on 2026..2050: linear between solve years from ``start``, zero before."""
    s = s[s.index >= start].sort_index()
    out = np.interp(YEARS, s.index.values.astype(float), s.values.astype(float))
    out[YEARS < start] = 0.0
    return out


def smr_market_revenue(case: str) -> np.ndarray:
    acc, _ = L.accounts_cached(case)
    m = (acc["region"] == L.WECC) & (acc["actor"] == "owners: SMR (new)") & acc["entry"].str.startswith("revenue: ")
    return _annual(acc[m].groupby("t")["Value"].sum())


def support_annuity(case: str) -> np.ndarray:
    _, memo = L.accounts_cached(case)
    crf = L.crf_of(case)
    a = np.zeros(len(YEARS))
    a[(YEARS >= L.SMR_YEAR) & (YEARS < L.SMR_YEAR + L.ANNUITY_YEARS)] = memo["support"] * crf
    return a


def pair(run: str, ext: dict) -> dict:
    """Changes in revenue requirement (2004 $) by state and year for every case, plus the parts."""
    base = paths.baseline(run)
    net = revenue_requirement(components(run)).sub(revenue_requirement(components(base)), fill_value=0.0)
    net = net.unstack("state").reindex(YEARS).fillna(0.0)
    C = smr_charge(run)
    Cs = C.sum(axis=1).unstack("state").reindex(index=YEARS, columns=net.columns).fillna(0.0)
    R = smr_market_revenue(run)
    A = {"rate_base": Cs.sum(axis=1).values - R, "ppa": support_annuity(run)}
    load = components(run)["retail_load"].unstack("state").reindex(index=YEARS, columns=net.columns)
    out = {}
    for own, key in CASES:
        share = pd.Series(ext["payers"][key]).reindex(net.columns).fillna(0.0)
        d = net - Cs + np.outer(A[own], share.values)
        d["UT"] = d["UT"] + R
        out[(own, key)] = d
    return dict(run=run, net=net, C=C, Cs=Cs, R=R, A=A, load=load, cases=out)


def check_rerun_deltas(run: str) -> float:
    """Largest |difference| (2004 $) between the pair's net change from ReEDS's module output and from the
    as_is reruns, over states and years 2026-2050."""
    base = paths.baseline(run)
    o = revenue_requirement(components(run)) - revenue_requirement(components(base))
    r = revenue_requirement(components(run, "as_is")) - revenue_requirement(components(base, "as_is"))
    return float(o.sub(r, fill_value=0.0).abs().max())


def region_sum(d: pd.DataFrame, region: str) -> pd.Series:
    cols = {"Utah": ["UT"], "PacifiCorp states": PACIFICORP_STATES, "WECC": list(d.columns)}[region]
    return d[[c for c in cols if c in d.columns]].sum(axis=1)


REGIONS = ["Utah", "PacifiCorp states", "WECC"]
