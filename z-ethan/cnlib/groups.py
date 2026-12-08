"""Technology groups of the ledger's owner actors (paper AG protocol §4.5, ``aglib.ledger.group``).

These outputs spell some technologies with capitals (``Nuclear``, ``Nuclear-SMR``), so every test lowercases
the name first. :func:`unmapped` lists the names that fall to "other", for a check at extract time.
"""

from __future__ import annotations

import re

GROUPS = ["SMR (new)", "existing nuclear", "gas", "coal", "wind + solar", "hydro", "storage",
          "Canadian imports", "H2 and DAC production", "other"]

SMR = "nuclear-smr"                     # lowercase name of the prescribed unit


def group(i: str) -> str:
    s = str(i).lower()
    if s == SMR:
        return "SMR (new)"
    if s == "nuclear":
        return "existing nuclear"
    if s == "can-imports":
        return "Canadian imports"
    if s == "electrolyzer" or s.startswith("dac"):
        return "H2 and DAC production"
    if s.startswith(("battery", "pumped")):
        return "storage"
    if s.startswith(("wind", "upv", "dupv", "distpv", "csp", "pvb")):
        return "wind + solar"
    if s.startswith("hyd"):
        return "hydro"
    if s.startswith("coal"):
        return "coal"
    if s.startswith(("gas-cc", "gas-ct")) or s == "o-g-s":
        return "gas"
    return "other"      # biopower, beccs, landfill gas, geothermal, H2-CC/CT


def owner_actor(g: str) -> str:
    # Canadian imports are sold by foreign owners: their profit leaves the US ledger (AG amendment A11)
    return "foreign sellers: Canadian imports" if g == "Canadian imports" else f"owners: {g}"


def on_gas_curve(i: str) -> bool:
    return str(i).lower().startswith(("gas-cc", "gas-ct"))


def unmapped(names) -> list[str]:
    """Technology names that :func:`group` puts in "other"; review them once per new set of runs."""
    return sorted({str(n) for n in names if group(n) == "other"})


CREDIT = re.compile(r"payments_negative|incentive_negative")   # credits: transfers, not resource costs
ITC = re.compile(r"^inv_itc_payments_negative")
ACP = "op_acp_compliance_costs"                                 # alternative compliance payments: to states
