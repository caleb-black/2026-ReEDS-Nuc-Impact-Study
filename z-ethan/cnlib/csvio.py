"""Read ReEDS CSV outputs and gather keys across runs into parquet extracts.

These runs carry no ``outputs.h5``; every report parameter is a CSV file in ``<run>/outputs``. ReEDS writes
unnamed dimensions as ``*``. ``pandas.read_csv`` renames repeated headers to ``*``, ``*.1``, ``*.2``, which are
the names that paper AG's ``nlpaper.h5io`` gives the same columns, so the AG reducers carry over unchanged.

A key whose file holds only a header (ReEDS drops all-zero parameters) reads as None, as an absent h5 group
did in AG.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from cnlib import paths


def key_path(case: str, key: str) -> Path:
    """``key`` may name a subfolder, e.g. ``retail/retail_rate_components``."""
    return paths.run_dir(case) / "outputs" / f"{key}.csv"


def read_key(case: str, key: str, required: bool = True) -> pd.DataFrame | None:
    """One report parameter of one run. None when the file is header-only, or absent and not ``required``."""
    f = key_path(case, key)
    if not f.exists():
        if required:
            raise FileNotFoundError(f)
        return None
    d = pd.read_csv(f)
    if d.columns[0].startswith("Unnamed"):              # pandas index written by the retail module
        d = d.drop(columns=d.columns[0])
    if "t" in d:
        d["t"] = d["t"].astype("int64")
    return d if len(d) else None


def read_input(case: str, name: str) -> pd.DataFrame:
    """A file of the run's ``inputs_case`` folder (e.g. ``hierarchy``). A leading ``*`` in a header is dropped."""
    d = pd.read_csv(paths.run_dir(case) / "inputs_case" / f"{name}.csv")
    return d.rename(columns={c: c.lstrip("*") for c in d.columns})


def load_spec() -> pd.DataFrame:
    return pd.read_csv(paths.DATA / "extract_spec.csv", comment="#")


def extract(cases=None, keys=None, out: Path | None = None, verbose: bool = True) -> dict[str, Path]:
    """Gather each key of the spec over ``cases`` into ``<out>/<key>.parquet`` (a ``case`` column added).

    Every dimension is kept: the regions are sets of zones, so no key is summed before the ledger.
    Existing files are rewritten.
    """
    paths.require_runs()
    cases = cases or paths.all_cases()
    keys = keys or list(load_spec()["key"])
    out = Path(out or paths.EXTRACTS)
    written = {}
    for k in keys:
        frames = []
        for c in cases:
            d = read_key(c, k, required=True)
            if d is not None:
                frames.append(d.assign(case=c))
        dst = out / f"{k.replace('/', '__')}.parquet"
        dst.parent.mkdir(parents=True, exist_ok=True)
        if frames:
            df = pd.concat(frames, ignore_index=True)
            df = df[["case", *[c for c in df.columns if c != "case"]]]
        else:
            df = pd.DataFrame(columns=["case", "t", "Value"])
        df.to_parquet(dst, engine="pyarrow", compression="zstd", index=False)
        written[k] = dst
        if verbose:
            print(f"{k}: {len(df):,} rows from {df['case'].nunique()} runs")
    return written


def read_extract(key: str) -> pd.DataFrame:
    return pd.read_parquet(paths.EXTRACTS / f"{key.replace('/', '__')}.parquet")
