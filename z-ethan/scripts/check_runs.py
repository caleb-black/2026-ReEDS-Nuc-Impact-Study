"""Check Caleb's 78 ReEDS runs for the keys the paper-AG ledger reads."""
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(sys.argv[1])
NEED = """revenue_nat systemcost systemcost_techba systemcost_ba capex_ivrt cap_new_ivrt cap_nat cap_new_ann_nat
ret_ann_nat gen_ann_nat tax_expenditure_itc tax_expenditure_ptc emit_nat emit_nat_tech emit_r co2_price
repgasprice_nat repgasquant_nat gascost_cendiv tran_hurdle_cost_ann losses_ann load_cat prod_load_ann dropped_load
expenditure_flow_int valnew pvf_onm cost_scale error_check emit_irt state_cap_and_trade_price
state_cap_and_trade_quant rggi_price rggi_quant revenue_en_nat revenue_cap_nat tran_out tran_mi_out
reqt_price reqt_quant hours prod_load tranloss tran_flow_all_rep tran_flow_all_stress rec_outputs revenue gen_h
health_damages_caused_r nuc_smr_dual nuclear_cap_price""".split()

runs = sorted(p for p in (ROOT / "runs").iterdir() if p.is_dir())
missing = {}
rows = []
for run in runs:
    o = run / "outputs"
    miss = [k for k in NEED if not (o / f"{k}.csv").exists()]
    if miss:
        missing[run.name] = miss
    _, _, size, scen = run.name.split("_")
    rd = lambda k: pd.read_csv(o / f"{k}.csv")
    cap = rd("cap_nat")
    gp = rd("repgasprice_nat").set_index("t")["Value"]
    gq = rd("repgasquant_nat").set_index("t")["Value"]
    sc = rd("systemcost").groupby("t")["Value"].sum()
    dual = rd("nuc_smr_dual")
    capex = rd("capex_ivrt")
    err = rd("error_check")
    dl = rd("dropped_load")
    rows.append(dict(
        run=run.name, size=size, scen=scen,
        smr_cap_2050=cap.query("i=='Nuclear-SMR' and t==2050")["Value"].sum(),
        nuc_cap_2050=cap.query("i=='Nuclear' and t==2050")["Value"].sum(),
        coal_cap_2050=cap[cap.i.str.lower().str.startswith("coal")].query("t==2050")["Value"].sum(),
        smr_capex_2044=capex.query("i=='Nuclear-SMR' and t==2044")["Value"].sum(),
        dual=dual["dual_usd2004_per_MW"].sum() if len(dual) else None,
        dual_rows=len(dual),
        gasp_2041=gp.get(2041), gasp_2050=gp.get(2050), gasq_2050=gq.get(2050),
        sc_2041=sc.get(2041), sc_2044=sc.get(2044), sc_2050=sc.get(2050),
        sc_pre2044=sc[sc.index < 2044].sum(),
        years=",".join(str(t) for t in sorted(sc.index)),
        err_max=err["Value"].abs().max(),
        dropped_after2026=dl.query("t>=2026")["Value"].sum(),
    ))

df = pd.DataFrame(rows)
pd.set_option("display.width", 250, "display.max_columns", 30, "display.max_rows", 200)
print("Missing keys by run:", missing or "none")
print("Year sets:", df.years.unique())
print(df.drop(columns=["years", "run"]).to_string(index=False))
df.to_csv(Path(sys.argv[2]), index=False)
