"""Build the ledger tables of every pair: entry PVs, views and checks on horizons A, B and every tail path."""
from __future__ import annotations

import numpy as np
import pandas as pd

from cnlib import ledger as L, paths, tails as T

PV_COLS = [f"PV_{k}" for k in L.RATES]


def pairs() -> list[str]:
    return [c for c in paths.all_cases() if paths.size_gw(c) > 0]


def build_pair(run: str, ext: dict) -> dict[str, pd.DataFrame]:
    out = L.pair(run, ext)
    tag = dict(case=run, scenario=paths.scenario(run), size_GW=paths.size_gw(run))
    ent = [L.entry_pvs(out)]
    vw = [L.views(out)]
    for tail in T.TAIL_YEARS:
        for carbon in T.CARBON:
            for p in T.paths():
                o, kk = T.out_for_tail(out, ext, *p, tail, carbon)
                ent.append(L.entry_pvs(o, horizons=[kk]))
                vw.append(L.views(o, horizons=[kk], mcpf=[1.0], phi=[(0.0, 0.0)], allowances=("free",)))
    chk = []
    for h in ("A", "B"):
        terms = {k: L.pv(v, L.RATES["2.0%"]) for k, v in L.c3_terms(out[h]).items()}
        smr = out[h].xs((L.WECC, "owners: SMR (new)"), level=("region", "actor")).sum().values
        chk.append(dict(horizon=h, **{f"C3_{k}_PV2%": v for k, v in terms.items()},
                        SMR_owner_net_PV_5p36=L.pv(smr, L.DEV_RATE),
                        support_PV_5p36=L.pv(out[h].loc[(L.WECC, "support", "lump")].values, L.DEV_RATE)))
    m = out["memo_run"]
    chk = pd.DataFrame(chk).assign(flat_tail_vs_B=T.check_flat(out, ext), support_2004B=m["support"] / 1e9,
                                   crf=out["crf"])
    return {k: v.assign(**tag) for k, v in
            dict(entries=pd.concat(ent, ignore_index=True), views=pd.concat(vw, ignore_index=True),
                 checks=chk).items()}


def actor_totals(entries: pd.DataFrame, payer: str) -> pd.DataFrame:
    """Entry PVs summed to actors under one payer key. Each environment row (one carbon basis or one health
    model) stays a separate line, because the bases and models are alternatives, not parts."""
    e = entries[entries["payer"].isin(["any", payer])].copy()
    env = e["actor"] == "environment"
    e.loc[env, "actor"] = "environment: " + e.loc[env, "entry"]
    keys = ["case", "scenario", "size_GW", "region", "horizon", "actor"]
    return e.groupby(keys, sort=False)[PV_COLS].sum().reset_index().assign(payer=payer)
