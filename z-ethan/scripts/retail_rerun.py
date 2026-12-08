"""Rerun the ReEDS retail-rate module (commit 0c0ea27) on copies of Caleb's runs, with and without the SMR.

Purpose: cost attribution. The module books each generator's cost of service (capital charges, capitalized FOM,
operating costs, working capital) in its state's rates. The difference between the "as_is" and "no_smr" reruns of
one run is the SMR's own revenue requirement by state and year, in the module's dollars (2004 $). The net retail
change of a pair (run minus its 0 GW baseline, both as run) stays the result; this split only says how much of it
is the SMR's own charge (decision of Ethan, 2026-12-07; ``docs/analysis_map.md`` section 8).

Variants:
  as_is   the run's files unchanged. Its output must reproduce the run's own ``outputs/retail`` (a check).
  no_smr  the SMR's rows removed from ``cap_new_ivrt``, ``capex_ivrt`` and ``systemcost_techba``, and the same rows
          subtracted from ``systemcost_ba_retailrate`` (which equals ``systemcost_techba`` summed by zone).
          Everything else is unchanged, so the SMR's generation, flows and prices stay as the model solved them.

Usage (ReEDS environment, which has gdxpds and pytables):
  python retail_rerun.py <case> [<case> ...] --variant no_smr [--runs D:\\...\\runs] [--out <dir>]

Each copy holds only the files the module reads. The run folders are read, never written.
"""
from __future__ import annotations

import argparse
import contextlib
import io
import os
import shutil
import sys
import time
from pathlib import Path

import pandas as pd

ZETHAN = Path(__file__).resolve().parents[1]
MODULE = ZETHAN / "results" / "reeds_0c0ea27" / "postprocessing" / "retail_rate_module"
SMR = "nuclear-smr"
OUTPUT_FILES = ["cap_new_ivrt.csv", "capex_ivrt.csv", "emit_r.csv", "expenditure_flow.csv",
                "expenditure_flow_int.csv", "expenditure_flow_rps.csv", "gen_ivrt.csv", "load_cat.csv",
                "systemcost_ba_retailrate.csv", "systemcost_techba.csv", "tran_out.csv"]
INPUT_FILES = ["depreciation_schedules.csv", "df_capex_init.csv", "hierarchy.csv", "inflation.csv",
               "itc_fractions.csv", "ptc_values.csv", "retail_eval_period.h5", "retail_depreciation_sch.h5",
               "trans_itc_fractions.csv", "transmission_distance.csv"]


def _is_smr(s: pd.Series) -> pd.Series:
    return s.astype(str).str.lower() == SMR


def make_copy(src: Path, dst: Path, variant: str) -> dict:
    """Write the trimmed run copy; return what was removed (2004 $ and MW) for the log."""
    (dst / "outputs").mkdir(parents=True, exist_ok=True)
    (dst / "inputs_case").mkdir(parents=True, exist_ok=True)
    for f in INPUT_FILES:
        shutil.copy2(src / "inputs_case" / f, dst / "inputs_case" / f)
    removed = {}
    write_phaseout_gdx(src, dst)
    for f in OUTPUT_FILES:
        if variant == "as_is" or f not in ("cap_new_ivrt.csv", "capex_ivrt.csv", "systemcost_techba.csv",
                                           "systemcost_ba_retailrate.csv"):
            shutil.copy2(src / "outputs" / f, dst / "outputs" / f)
    if variant == "no_smr":
        for f in ("cap_new_ivrt.csv", "capex_ivrt.csv", "systemcost_techba.csv"):
            d = pd.read_csv(src / "outputs" / f)
            m = _is_smr(d["i"])
            removed[f] = float(d.loc[m, "Value"].sum())
            d[~m].to_csv(dst / "outputs" / f, index=False)
        tb = pd.read_csv(src / "outputs" / "systemcost_techba.csv")
        smr = tb[_is_smr(tb["i"])].groupby(["sys_costs", "r", "t"], as_index=False)["Value"].sum()
        ba = pd.read_csv(src / "outputs" / "systemcost_ba_retailrate.csv")
        m = ba.merge(smr, on=["sys_costs", "r", "t"], how="left", suffixes=("", "_smr"))
        missing = smr.merge(ba, on=["sys_costs", "r", "t"], how="left", indicator=True)
        if (missing["_merge"] == "left_only").any():
            raise ValueError(f"SMR rows without a systemcost_ba_retailrate row: {missing[missing['_merge'] == 'left_only']}")
        m["Value"] = m["Value"] - m["Value_smr"].fillna(0.0)
        removed["systemcost_ba_retailrate.csv"] = float(m["Value_smr"].fillna(0.0).sum())
        m[["sys_costs", "r", "t", "Value"]].to_csv(dst / "outputs" / "systemcost_ba_retailrate.csv", index=False)
    return removed


def write_phaseout_gdx(src: Path, dst: Path) -> None:
    """The module reads ``outputs/tc_phaseout_data/tc_phaseout_mult_<last year>.gdx``, which this copy of the
    runs lacks (no GDX files). ReEDS writes that file from ``tc_phaseout_mult(i,v,t)`` of the last year, one value
    per technology (``reeds/core/solve/1_tc_phaseout.py``). Rebuild it from ``outputs/tc_phaseout_mult.csv``:
    the mean over vintages in the last year, rounded to 3 decimals as ReEDS does. Raises if the vintages of one
    technology disagree, because then the mean would be a guess."""
    import gdxpds
    d = pd.read_csv(src / "outputs" / "tc_phaseout_mult.csv")
    last = int(d["t"].max())
    x = d[d["t"] == last].groupby("i")["Value"].agg(["min", "max", "mean"])
    if ((x["max"] - x["min"]).abs() > 1e-9).any():
        raise ValueError(f"tc_phaseout_mult varies across vintages in {last}: {x[x['max'] != x['min']]}")
    out = pd.DataFrame({"i": x.index, "t": str(last), "Value": x["mean"].round(3).values})
    (dst / "outputs" / "tc_phaseout_data").mkdir(parents=True, exist_ok=True)
    gdxpds.to_gdx({"tc_phaseout_mult_t": out}, str(dst / "outputs" / "tc_phaseout_data" / f"tc_phaseout_mult_{last}.gdx"))


def run_module(run_dir: Path) -> None:
    sys.path.insert(0, str(MODULE))
    cwd = os.getcwd()
    os.chdir(MODULE)
    try:
        import retail_rate_calculations as rrc
        with contextlib.redirect_stdout(io.StringIO()):
            rrc.main(run_dir=str(run_dir), inputpath=str(MODULE / "inputs.csv"), write=True, verbose=0)
    finally:
        os.chdir(cwd)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("cases", nargs="+")
    ap.add_argument("--variant", choices=["as_is", "no_smr"], required=True)
    ap.add_argument("--runs", default=os.environ.get("CNP_RUNS", r"D:\CalebReEDSRuns11.20.26\runs"))
    ap.add_argument("--out", default=str(ZETHAN / "results" / "retail_rerun"))
    ap.add_argument("--keep-copy", action="store_true", help="keep the trimmed input copy after the run")
    a = ap.parse_args()
    log = []
    for case in a.cases:
        t0 = time.time()
        dst = Path(a.out) / a.variant / case
        out_csv = dst / "outputs" / "retail" / "retail_rate_components.csv"
        keep = dst.parent / f"{case}__retail_rate_components.csv"
        if keep.exists():
            print(case, a.variant, "exists; skipped")
            continue
        removed = make_copy(Path(a.runs) / case, dst, a.variant)
        run_module(dst)
        shutil.copy2(out_csv, keep)
        if not a.keep_copy:
            for sub in ("inputs_case", "outputs"):
                shutil.rmtree(dst / sub)
            dst.rmdir()
        log.append(dict(case=case, variant=a.variant, seconds=round(time.time() - t0, 1), **removed))
        print(case, a.variant, f"{time.time() - t0:.0f} s", removed, flush=True)
    if log:
        f = Path(a.out) / f"log_{a.variant}.csv"
        pd.DataFrame(log).to_csv(f, mode="a", header=not f.exists(), index=False)


if __name__ == "__main__":
    main()
