# z-ethan: winners-and-losers accounting for the nuclear paper

This folder holds the accounting analysis for the paper "Winners and Losers in an Enforced Nuclear Capacity
Expansion". It reads Caleb's 78 ReEDS runs: an SMR in Emery County, Utah (zone p25), from 2044, at 13 sizes
(0 to 3 GW) in 6 scenarios. Each run is compared with the 0 GW run of the same scenario. The difference is
split among the actors who pay or gain (electricity consumers, generator owners, gas producers, the network,
taxpayers, foreign buyers and sellers, the environment), in three regions: Utah, PacifiCorp's six zones, and
all of WECC. A second part computes the change in retail rates by state.

**Start with the review page** (`results/artifact/`, see "Review page" below). Its "Start here" page explains
the study from the beginning, and its "Methods and checks" page gives every equation and the steps to rerun
the work. Its "Decisions" page lists the choices the paper still needs, with what each one changes.

## What is here

| Path | Contents | In Git |
|---|---|---|
| `cnlib/paths.py` | Run folders, scenarios, sizes, and the output paths. | yes |
| `cnlib/csvio.py`, `cnlib/reduce.py` | Read ReEDS output CSVs and reduce them to the items the ledger needs. | yes |
| `cnlib/groups.py`, `cnlib/regions.py` | Technology groups and the three regions (zone sets). | yes |
| `cnlib/ledger.py` | The ledger: each actor's accounts per run, the differences, horizons, present values, views. | yes |
| `cnlib/tails.py` | The 18 tail paths after 2050. | yes |
| `cnlib/retail.py` | Retail revenue requirement by state; the rate-base and PPA cases. | yes |
| `cnlib/build.py` | Builds the ledger tables of every pair (used by notebook 02). | yes |
| `notebooks/01_extract` | Extracts from the runs, reduced items, input checks. | yes |
| `notebooks/02_ledger` | Ledger of every pair on every horizon; checks C1-C3. | yes |
| `notebooks/03_retail` | Retail rates by state, region, ownership case and payer key. | yes |
| `scripts/check_runs.py`, `scripts/closure_test.py` | First data checks of the runs. | yes |
| `scripts/retail_rerun.py` | Reruns the retail module with and without the SMR, to separate the SMR's own cost. | yes |
| `scripts/export_artifact.py`, `scripts/export_map.py` | Write the review page's data (`results/artifact/data/`). | yes |
| `data/` | `extract_spec.csv`; carbon values, PacifiCorp allocation factors and their sources (`external/`); the ReEDS deflator (`reeds_inputs/`). | yes |
| `caleb_nuc_smr_dual_script.txt` | Caleb's script that writes `nuc_smr_dual.csv` (the SMR's shadow price) in each run. | yes |
| `results/artifact/` | The review page: `index.html`, `calc.js` (all arithmetic), `explain.js`, `decide.js`, `data/`. | yes |
| `results/` (rest) | Extracts, ledger tables, exports and module reruns that the notebooks and scripts write. | no |
| `docs/` | Ethan's working notes. | no |

## How to run

1. Use a Python environment with pandas, pyarrow, numpy and Jupyter (`nuclear-learning-analysis` works).
2. Set `CNP_RUNS` to the folder of `UON_*` runs if it is not `D:\CalebReEDSRuns11.20.26\runs`.
3. For the retail reruns, put ReEDS commit `0c0ea27` in `results/reeds_0c0ea27/` (only
   `postprocessing/retail_rate_module` and the inputs it reads are needed), then run `python scripts/retail_rerun.py`.
4. Run the notebooks in order: `01_extract`, `02_ledger`, `03_retail`. Each writes to `results/`.
5. Refresh the review page's data: `python scripts/export_artifact.py`. `scripts/export_map.py` needs geopandas
   (the `reeds2` environment) and only changes if the zones change.

## Review page

Serve the folder and open it in a browser (the page loads its data with `fetch`, so opening the file directly
does not work):

    cd z-ethan/results/artifact
    python -m http.server 8000      # then open http://localhost:8000

`calc.js` repeats the arithmetic of `cnlib/ledger.py`, `cnlib/tails.py` and `cnlib/retail.py` on the exported
annual series, so the page can change every setting. A change to the Python method needs the same change in
`calc.js`. The page's values match the notebooks' exports to within 0.002 2025 $B.

## Open choices

The paper still needs these choices. The Decisions page of the review page explains each one and shows what it
changes. When a choice is made, enter it here and change the code where the last column says.

| Choice | Decides | Choice made | Where it is set |
|---|---|---|---|
| Treatment after 2050 (horizon A, B or a tail path) | Caleb | open | notebook 02; `cnlib/tails.py` |
| SMR owner's surplus (keep ReEDS support or re-size it) | Caleb | open | `cnlib/ledger.py`; re-sizing only in `calc.js` |
| Ownership case (PPA, rate base or both) | Caleb | open | `cnlib/retail.py`, notebook 03 |
| Who pays the support (SG6, SG4, Utah alone) | Caleb | open | `cnlib/ledger.py` `PAYER_KEYS` |
| Retail cost-split rule (share cost and benefit, or cost only) | Caleb | open | `cnlib/retail.py`; "cost only" only in `calc.js` |
| California allowances (free, auctioned, policy) | Caleb | open | `cnlib/ledger.py` `gains(allowance=)` |
| Carbon value and discount rate | Adam | open | `cnlib/ledger.py` `SCC_PAIRS`, `RATES` |
| Health model (one of six, or the range) | Adam | open | `cnlib/ledger.py` `HEALTH` |

## Conventions

- **Dollars.** ReEDS reports 2004 $. Present values are in 2025 $ (ReEDS deflator, `data/reeds_inputs`),
  discounted to 2026.
- **Sign.** A positive ledger entry is a gain to the actor it names.
- **Regions.** Utah = zones p25, p26. PacifiCorp = its six ReEDS zones (p6, p8, p21, p22, p25, p26). WECC = all
  34 zones. Entries with no zone (gas producers, the network, federal credits, greenhouse gases, resource cost)
  exist for WECC only. Never add the three regions together: they nest.
