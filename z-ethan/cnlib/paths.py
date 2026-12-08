"""Folders of the analysis and of the ReEDS runs.

The runs sit outside the repository. Set the environment variable ``CNP_RUNS`` to the folder that holds the
``UON_*`` run folders; the default is Ethan's copy on drive D.
"""

from __future__ import annotations

import os
from pathlib import Path

ZETHAN = Path(__file__).resolve().parents[1]          # z-ethan/
REPO = ZETHAN.parent
DATA = ZETHAN / "data"
RESULTS = ZETHAN / "results"
EXTRACTS = RESULTS / "extracts"
EXPORTS = RESULTS / "exports"
RUNS = Path(os.environ.get("CNP_RUNS", r"D:\CalebReEDSRuns11.20.26\runs"))

PREFIX = "UON_20261022_"
SIZES = ["0G", "0p25G", "0p5G", "0p75G", "1G", "1p25G", "1p5G", "1p75G", "2G", "2p25G", "2p5G", "2p75G", "3G"]
SCENARIOS = ["ref", "loadlow", "loadhigh", "gaslow", "smrcons", "pvadv"]


def case(size: str, scen: str) -> str:
    return f"{PREFIX}{size}_{scen}"


def all_cases() -> list[str]:
    return [case(s, c) for c in SCENARIOS for s in SIZES]


def size_gw(case_or_size: str) -> float:
    """SMR size in GW from a case name or a size label (``2p75G`` -> 2.75)."""
    s = case_or_size.replace(PREFIX, "").split("_")[0]
    return float(s.rstrip("G").replace("p", "."))


def scenario(c: str) -> str:
    return c.replace(PREFIX, "").split("_")[1]


def baseline(c: str) -> str:
    """The 0 GW run of the same scenario: every pair's baseline."""
    return case("0G", scenario(c))


def run_dir(c: str) -> Path:
    return RUNS / c


def require_runs() -> Path:
    if not RUNS.exists():
        raise FileNotFoundError(f"ReEDS runs not found at {RUNS}. Connect the drive or set CNP_RUNS.")
    return RUNS
