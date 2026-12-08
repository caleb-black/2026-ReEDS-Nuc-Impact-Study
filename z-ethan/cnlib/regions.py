"""The paper's three regions (Ethan, 2026-12-03 and 2026-12-04; ``docs/analysis_map.md`` sections 4-5).

* **Utah:** the zones in Utah (p25, p26). The SMR sits in p25.
* **PacifiCorp:** the zones of the hurdle regions ``PacifiCorp_East`` and ``PacifiCorp_West`` in the run's
  ``hierarchy.csv`` (p21, p22 in WY; p25, p26 in UT; p6 in OR; p8 in CA). No zone in ID or WA belongs to them,
  although PacifiCorp serves parts of both states; that is a stated limit.
* **WECC:** every zone of the run (``GSw_Region = interconnect/western``).

The retail-rate module works by state, so retail results use state sets instead: Utah = UT; PacifiCorp = its
six states UT, WY, ID, OR, WA, CA (with an EIA-861 sales weighting, still to be added); WECC = every state.
"""

from __future__ import annotations

from functools import lru_cache

import pandas as pd

from cnlib import csvio, paths

REGIONS = ["Utah", "PacifiCorp", "WECC"]
PACIFICORP_HURDLE = ("PacifiCorp_East", "PacifiCorp_West")
PACIFICORP_STATES = ["UT", "WY", "ID", "OR", "WA", "CA"]
EXPECTED_ZONES = {"Utah": {"p25", "p26"}, "PacifiCorp": {"p6", "p8", "p21", "p22", "p25", "p26"}}


@lru_cache(maxsize=None)
def hierarchy(case: str | None = None) -> pd.DataFrame:
    """Zone hierarchy of a run (all runs share one zone set; the default reads the 0 GW reference run)."""
    return csvio.read_input(case or paths.case("0G", "ref"), "hierarchy")


def zones(region: str, case: str | None = None) -> set[str]:
    h = hierarchy(case)
    if region == "Utah":
        z = set(h.loc[h["st"] == "UT", "r"])
    elif region == "PacifiCorp":
        z = set(h.loc[h["hurdlereg"].isin(PACIFICORP_HURDLE), "r"])
    elif region == "WECC":
        z = set(h["r"])
    else:
        raise KeyError(region)
    if region in EXPECTED_ZONES and z != EXPECTED_ZONES[region]:
        raise ValueError(f"{region} zones changed: {sorted(z)}; review regions.py before use")
    return z


def zone_map(case: str | None = None) -> pd.DataFrame:
    """Long table ``r, region``: one row per zone and region it belongs to (the regions overlap)."""
    return pd.DataFrame([(z, reg) for reg in REGIONS for z in sorted(zones(reg, case))], columns=["r", "region"])


def states(region: str, case: str | None = None) -> list[str]:
    if region == "Utah":
        return ["UT"]
    if region == "PacifiCorp":
        return list(PACIFICORP_STATES)
    if region == "WECC":
        return sorted(hierarchy(case)["st"].unique())
    raise KeyError(region)


def by_region(df: pd.DataFrame, value: str = "Value", keys=("t",), zone_col: str = "r") -> pd.DataFrame:
    """Sum a zone-level table into the three regions. Returns ``region, *keys, value``."""
    m = df.merge(zone_map(), left_on=zone_col, right_on="r", how="inner", suffixes=("", "_map"))
    return m.groupby(["region", *keys], as_index=False)[value].sum()
