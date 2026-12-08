"""Export the zone map for the review page (results/artifact/data/map.json). Run in the reeds2 environment.

Reads the 0 GW reference run's ``inputs_case``: ``maps.gpkg`` (zone and state polygons, ESRI:102008),
``hierarchy.csv`` and ``trancap_init_energy.csv`` (existing interzonal transmission, MW). Region membership
follows ``cnlib/regions.py``: Utah = zones with st = UT; PacifiCorp = zones of the PacifiCorp_East and
PacifiCorp_West hurdle regions; WECC = every zone. Polygons are simplified to about 4 km and stored as
lon/lat GeoJSON with 3 decimals.
"""
import json
from pathlib import Path

import geopandas as gpd
from shapely.geometry.polygon import orient
from shapely.geometry import MultiPolygon, Polygon
import pandas as pd

RUN = Path(r"D:\CalebReEDSRuns11.20.26\runs\UON_20261022_0G_ref\inputs_case")
OUT = Path(__file__).resolve().parents[1] / "results" / "artifact" / "data" / "map.json"
EXPECTED = {"Utah": {"p25", "p26"}, "PacifiCorp": {"p6", "p8", "p21", "p22", "p25", "p26"}}


def cw(geom):
    """Exterior rings clockwise: d3-geo reads polygons on the sphere and treats a counterclockwise ring as the
    rest of the globe."""
    if isinstance(geom, Polygon):
        return orient(geom, sign=-1.0)
    return MultiPolygon([orient(g, sign=-1.0) for g in geom.geoms])


def rnd(geom):
    geom = cw(geom)
    def walk(c):
        return [walk(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 3), round(c[1], 3)]
    g = geom.__geo_interface__
    return {"type": g["type"], "coordinates": walk(g["coordinates"])}


h = pd.read_csv(RUN / "hierarchy.csv").rename(columns={"*r": "r"})
mem = {"Utah": set(h.loc[h.st == "UT", "r"]),
       "PacifiCorp": set(h.loc[h.hurdlereg.isin(["PacifiCorp_East", "PacifiCorp_West"]), "r"]),
       "WECC": set(h.r)}
for k, v in EXPECTED.items():
    assert mem[k] == v, (k, mem[k])
z = gpd.read_file(RUN / "maps.gpkg", layer="r")
st = gpd.read_file(RUN / "maps.gpkg", layer="st")
zl = z.copy(); zl["geometry"] = zl.geometry.simplify(4000)
sl = st.copy(); sl["geometry"] = sl.geometry.simplify(4000)
zl, sl = zl.to_crs(4326), sl.to_crs(4326)
cent = z.to_crs(4326)
hi = h.set_index("r")
zones = []
for _, row in zl.iterrows():
    r = row["r"]
    zones.append({"type": "Feature", "geometry": rnd(row.geometry),
                  "properties": {"r": r, "st": hi.loc[r, "st"], "hurdlereg": hi.loc[r, "hurdlereg"],
                                 "lon": round(float(row["node_lon"]), 3), "lat": round(float(row["node_lat"]), 3),
                                 "regions": [k for k in ("Utah", "PacifiCorp", "WECC") if r in mem[k]]}})
states = [{"type": "Feature", "geometry": rnd(row.geometry), "properties": {"st": row["st"]}} for _, row in sl.iterrows()]
tc = pd.read_csv(RUN / "trancap_init_energy.csv")
tc["a"] = tc[["r", "rr"]].min(axis=1); tc["b"] = tc[["r", "rr"]].max(axis=1)
links = tc.groupby(["a", "b"])["MW"].max().reset_index()
links = [{"r": a, "rr": b, "MW": round(float(m))} for a, b, m in links.itertuples(index=False) if m > 0]
OUT.write_text(json.dumps({"zones": {"type": "FeatureCollection", "features": zones},
                           "states": {"type": "FeatureCollection", "features": states}, "links": links},
                          separators=(",", ":")))
print(OUT.stat().st_size // 1024, "KB;", len(zones), "zones,", len(states), "states,", len(links), "links")
