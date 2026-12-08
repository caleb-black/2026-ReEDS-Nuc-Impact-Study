"""Tail paths after 2050 (paper AG amendment A24), adapted from ``aglib/tails.py``.

Horizon B holds each flow's 2050 value flat to 2080. This module replaces that flat tail with a set of paths and
two tail lengths, and rebuilds a pair's annual ledger (the ``out`` dict of ``ledger.pair``) on each. Every flow
row of every region gets the same rule, so the views and check C3 hold in each tail year. Lumps stay whole in
their solve year, as in horizon B.

Notation: u = t - 2050, v0 = the 2050 value, b = the ordinary-least-squares slope over the solve years 2044, 2047
and 2050.
  flat      v0
  straight  v0 + k*b*u                          k in {+1, +0.5, -0.5, -1}
  damped    v0 + k*b*tau*(1 - exp(-u/tau))      tau = h/ln 2, half-life h in {5, 10, 20} years
  fade      v0*(1 - u/T)                        linear to zero at the end of a tail of T years
No path is capped or floored (AG, Ethan 2026-12-01).

Change from AG: the slope years are 2044-2050, not 2041-2050. Every difference is zero before the SMR enters in
2044, so a slope through 2041 would mix the step at entry into the trend. AG's leakage and VSL sensitivities
are not carried over.

Carbon treatments:
  "dollar"  the GHG row's dollar value follows the path.
  "tonnes"  each gas's change in tonnes follows the path and is valued at the yearly carbon value (flat after
            the last year in the table).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from cnlib import ledger as L

SLOPE_YEARS = (2044, 2047, 2050)
KS = (1.0, 0.5, -0.5, -1.0)
HALF_LIVES = (5, 10, 20)
TAIL_YEARS = (30, 60)
CARBON = ("dollar", "tonnes")
LUMP_ENTRIES = ("support received",)        # derived rows that are lumps (with "SMR support charge [...]")


def paths() -> list[tuple]:
    """The 18 tail paths as (shape, k, h)."""
    out = [("flat", None, None)]
    out += [("straight", k, None) for k in KS]
    out += [("damped", k, h) for h in HALF_LIVES for k in KS]
    out += [("fade", None, None)]
    return out


def path_label(shape, k, h) -> str:
    if shape in ("flat", "fade"):
        return shape
    lab = f"{shape} k={k:+g}"
    return lab + (f" h={h}" if shape == "damped" else "")


def key(tail: int, carbon: str, shape, k, h) -> str:
    return f"T{tail}|{carbon}|{path_label(shape, k, h)}"


def parse_key(s: str) -> dict:
    if s in ("A", "B"):
        return dict(tail=None, carbon=None, path=s)
    t, c, p = s.split("|")
    return dict(tail=int(t[1:]), carbon=c, path=p)


def years(tail: int) -> np.ndarray:
    return np.arange(2026, 2051 + tail)


def tail_values(v0: float, b: float, shape, k, h, tail: int) -> np.ndarray:
    u = np.arange(1, tail + 1, dtype=float)
    if shape == "flat":
        return np.full(tail, v0)
    if shape == "straight":
        return v0 + k * b * u
    if shape == "damped":
        tau = h / np.log(2.0)
        return v0 + k * b * tau * (1.0 - np.exp(-u / tau))
    if shape == "fade":
        return v0 * (1.0 - u / tail)
    raise ValueError(shape)


def ext_from_annual(a: np.ndarray, shape, k, h, tail: int) -> np.ndarray:
    """A horizon-A annual row (2026..2050) extended on one path. Its slope comes from its values at the slope
    years, which are solve years, so they equal the run values."""
    y = a[np.isin(L.Y_A, SLOPE_YEARS)]
    b = float(np.polyfit(np.array(SLOPE_YEARS, dtype=float), y, 1)[0])
    return np.concatenate([a, tail_values(a[-1], b, shape, k, h, tail)])


def ghg_rows(out: dict, ext: dict, shape, k, h, tail: int, carbon: str) -> dict:
    """The WECC GHG gain (2004 $ per year) on 2026..2050+tail for every carbon basis."""
    A = out["A"]
    yrs = years(tail)
    de = {g: A.loc[(L.WECC, "emissions", f"{g} process")].values + A.loc[(L.WECC, "emissions", f"{g} upstream")].values
          for g in L.GHG}
    res = {}
    for basis in L.SCC_PAIRS:
        if carbon == "tonnes":
            res[basis] = sum(-ext_from_annual(de[g], shape, k, h, tail) * L.series_on(yrs, ext["scc"][(basis, g)])
                             for g in L.GHG)
        elif carbon == "dollar":
            a = sum(-de[g] * L.series_on(L.Y_A, ext["scc"][(basis, g)]) for g in L.GHG)
            res[basis] = ext_from_annual(a, shape, k, h, tail)
        else:
            raise ValueError(carbon)
    return res


def _is_lump(row, kinds) -> bool:
    reg, a, e = row
    if e in LUMP_ENTRIES or e.startswith("SMR support charge ["):
        return True
    return kinds.get(row, "flow") == "lump"


def annual_tail(out: dict, ext: dict, shape, k, h, tail: int, carbon: str) -> pd.DataFrame:
    """The pair's annual ledger on one tail path: rows (region, actor, entry), columns 2026..2050+tail."""
    A, B = out["A"], out["B"]
    kinds = out["delta"].groupby(["region", "actor", "entry"])["kind"].first().to_dict()
    yrs = years(tail)
    ghg = ghg_rows(out, ext, shape, k, h, tail, carbon)
    rows = {}
    for r in B.index:
        if r[1] == "environment" and r[2].startswith("GHG: "):
            rows[r] = ghg[r[2][len("GHG: "):]]
        elif _is_lump(r, kinds):
            v = np.zeros(len(yrs))
            v[: len(L.Y_A)] = B.loc[r, L.Y_A].values        # whole in its solve year; no lump after 2050
            rows[r] = v
        else:
            rows[r] = ext_from_annual(A.loc[r].values, shape, k, h, tail)
    t = pd.DataFrame(rows, index=yrs).T
    t.index.names = B.index.names
    return t


def out_for_tail(out: dict, ext: dict, shape, k, h, tail: int, carbon: str):
    """An ``out``-like dict that ``ledger.views`` and ``ledger.entry_pvs`` read, with the tail under its key."""
    kk = key(tail, carbon, shape, k, h)
    return {"years": out["years"], kk: annual_tail(out, ext, shape, k, h, tail, carbon)}, kk


def check_flat(out: dict, ext: dict) -> float:
    """Largest |difference| (2004 $) between horizon B and the flat 30-year tail with the "tonnes" treatment,
    over all rows and years; zero if the tail module rebuilds horizon B."""
    t = annual_tail(out, ext, "flat", None, None, 30, "tonnes")
    return float((t.values - out["B"].loc[t.index].values).__abs__().max())
