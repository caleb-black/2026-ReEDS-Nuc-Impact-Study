"""Export the ledger and retail results as annual series for the review page (results/artifact/data/).

The page computes every present value itself, so each setting (horizon, tail path, discount rate, carbon value,
health model, payer key, support sizing, retail case and cost-split rule) can change freely. The series here are
the inputs of ``cnlib.ledger`` and ``cnlib.retail`` before discounting:

* ledger, per pair, region and actor: the annual flow on 2026-2050 (horizon A's interpolation between solve years)
  and the lumps by solve year, all differences against the 0 GW run, 2004 $M. Environment health rows are flows.
  WECC also carries the resource cost (view 2) and the change in emissions by gas (Mt, process + upstream).
  The support lump and its payer charge are not in the actor rows: the page adds them.
* retail, per pair: the net change in revenue requirement by state (module as run), the SMR's own cost of service
  in Utah by component (reruns), its market revenue and the PPA support annuity, 2004 $M; retail load by state.

Run in the nuclear-learning-analysis environment after notebooks 02 and 03.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from cnlib import build, ledger as L, paths, retail as RT, tails as T  # noqa: E402

OUT = paths.RESULTS / "artifact" / "data"
SKIP = ("support", "system", "emissions", "allowance")


def r4(a, scale=1e6):
    """Round to 5 significant figures in units of ``scale`` (default 2004 $M)."""
    a = np.asarray(a, dtype=float) / scale
    out = []
    for v in a:
        out.append(0 if v == 0 or not np.isfinite(v) else float(f"{v:.5g}"))
    return out


def ledger_pair(run: str) -> dict:
    out = L.pair(run, EXT)
    D = out["delta"]
    res = {}
    for reg in ["Utah", "PacifiCorp", "WECC"]:
        d = D[D["region"] == reg]
        rows = {}
        for actor in d["actor"].unique():
            if actor in SKIP:
                continue
            da = d[d["actor"] == actor]
            if actor == "environment":
                for e in sorted(da["entry"].unique()):
                    s = da[da["entry"] == e].groupby("t")["Value"].sum()
                    rows[e] = {"f": r4(L.flow(s, "A"))}
                continue
            fl = da[da["kind"] == "flow"].groupby("t")["Value"].sum()
            lp = da[da["kind"] == "lump"].groupby("t")["Value"].sum()
            row = {"f": r4(L.flow(fl, "A")) if len(fl) else [0] * len(L.Y_A)}
            lp = lp[lp.abs() > 0]
            if len(lp):
                row["l"] = {str(int(t)): r4([v])[0] for t, v in lp.items()}
            if any(row["f"]) or "l" in row:
                rows[actor] = row
        res[reg] = rows
    w = D[D["region"] == L.WECC]
    sc = w[w["actor"] == "system"]
    res["sc"] = {"f": r4(L.flow(sc[sc["kind"] == "flow"].groupby("t")["Value"].sum(), "A")),
                 "l": {str(int(t)): r4([v])[0] for t, v in sc[sc["kind"] == "lump"].groupby("t")["Value"].sum().items() if v}}
    em = w[w["actor"] == "emissions"]
    res["em"] = {g: r4(L.flow(em[em["entry"].isin([f"{g} process", f"{g} upstream"])].groupby("t")["Value"].sum(), "A"), 1e6)
                 for g in L.GHG}
    res["S"] = out["memo_run"]["support"] / 1e6
    res["dual"] = float(L.sel("nuc_smr_dual", run)["dual_usd2004_per_MW"].sum())
    return res


def retail_pair(run: str) -> dict:
    p = RT.pair(run, EXT)
    C = p["C"].xs("UT", level="state").reindex(RT.YEARS).fillna(0.0)
    C = C.loc[:, C.abs().max() > 1e3]
    groups = {"capital: depreciation": [c for c in C if c.endswith("dep_expense")],
              "capital: debt interest": [c for c in C if c.endswith("debt_interest")],
              "capital: equity return": [c for c in C if c.endswith("equity_return")],
              "capital: income tax": [c for c in C if c.endswith("income_tax")],
              "operating: FOM": ["op_fom_costs"], "operating: fuel": ["op_fuelcosts_objfn"],
              "operating: VOM": ["op_vom_costs"]}
    used = sum(groups.values(), [])
    groups["other"] = [c for c in C if c not in used]
    comp = {k: r4(C[v].sum(axis=1).values) for k, v in groups.items() if v}
    return {"net": {s: r4(p["net"][s].values) for s in p["net"].columns},
            "C": comp, "R": r4(p["R"]), "Sann": r4(p["A"]["ppa"])}


EXT = L.load_external()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    runs = build.pairs()
    scc = {b: {g: [round(float(v), 3) for v in L.series_on(np.arange(2026, 2111), EXT["scc"][(b, g)])]
               for g in L.GHG} for b in L.SCC_PAIRS}
    chk = pd.read_csv(paths.EXPORTS / "02" / "checks.csv")
    core = {"meta": {"years": [int(y) for y in L.Y_A], "crf": L.crf_of(runs[0]), "to2025": L.TO2025_FROM_2004,
                     "rates": L.RATES, "bases": L.SCC_PAIRS, "health": L.HEALTH, "slope_years": list(T.SLOPE_YEARS),
                     "smr_year": L.SMR_YEAR, "payers": EXT["payers"], "scc": scc,
                     "scenarios": paths.SCENARIOS, "sizes": sorted({paths.size_gw(r) for r in runs})},
            "pairs": {}}
    for r in runs:
        core["pairs"][f"{paths.scenario(r)}|{paths.size_gw(r):g}"] = ledger_pair(r)
    core["checks"] = {
        "flat_tail_vs_B_max_2004usd": float(chk["flat_tail_vs_B"].abs().max()),
        "C3_other_max_2025B": float(chk["C3_other_PV2%"].abs().max()),
        "C3_total_max_A": float(chk.loc[chk["horizon"] == "A", "C3_total_PV2%"].abs().max()),
        "C3_total_max_B": float(chk.loc[chk["horizon"] == "B", "C3_total_PV2%"].abs().max())}
    (OUT / "core.json").write_text(json.dumps(core, separators=(",", ":")))
    rc = pd.read_csv(paths.EXPORTS / "03" / "checks.csv")
    ret = {"states": list(RT.components(runs[0])["retail_load"].unstack("state").columns),
           "load": {}, "pairs": {}, "checks": {
               "rerun_delta_gap_max_2004M": float(rc["rerun_delta_gap"].max() / 1e6),
               "C_outside_UT_max": float(rc["C_outside_UT"].max()),
               "utonly_vs_net_max": float(rc["utonly_vs_net"].max())}}
    for sc in paths.SCENARIOS:
        ld = RT.components(paths.case("0G", sc))["retail_load"].unstack("state").reindex(RT.YEARS)
        ret["load"][sc] = {s: r4(ld[s].values) for s in ld.columns}      # MWh, in millions
    for r in runs:
        ret["pairs"][f"{paths.scenario(r)}|{paths.size_gw(r):g}"] = retail_pair(r)
    (OUT / "retail.json").write_text(json.dumps(ret, separators=(",", ":")))
    for f in OUT.iterdir():
        print(f.name, f.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
