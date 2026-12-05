# -*- coding: utf-8 -*-
"""Build WGS84 3D bundle, GeoJSON, and Google Earth KML for SWRI Corridor 3D Map."""
import csv
import json
import math
import os
import xml.etree.ElementTree as ET
import xml.sax.saxutils as xml_esc

E0 = 509550.000
N0 = 2411910.000

PS_GEOM_JSON = r"D:\م هاني\06_Main_Pump_Station\PS_BIM\05_QA\live_v2_geometry.json"
FM_GEOM_JSON = r"D:\م هاني\08_Force_Main\00_Audit\fm_live_geometry.json"
FM_BOQ_CSV   = r"D:\م هاني\08_Force_Main\01_Delivery\FM_ForceMains_BOQ.csv"
OF_GEOM_JSON = r"D:\م هاني\07_Marine_Outfall\00_Audit\of_live_geometry.json"
OF_BOQ_CSV   = r"D:\م هاني\07_Marine_Outfall\01_Delivery\OF_MarineOutfall_BOQ.csv"

OUT_DIR = r"D:\م هاني\09_SWRI_Corridor_3D_Map\public\data"
os.makedirs(OUT_DIR, exist_ok=True)

PS_ANG = math.radians(2.064)
PS_DX = 509602.7243 - E0
PS_DY = 2411926.6637 - N0

OF_ANG = math.radians(35.7814)
OF_DX = 502887.0325 - E0
OF_DY = 2411179.6162 - N0


def utm37n_to_wgs84(easting, northing):
    """Exact EPSG:32637 -> EPSG:4326 [lng, lat] rounded to 7 decimals (~1.1 cm precision)."""
    if not (math.isfinite(easting) and math.isfinite(northing)):
        raise ValueError(f"Non-finite UTM coordinate: ({easting}, {northing})")
    a = 6378137.0
    f = 1.0 / 298.257223563
    e2 = f * (2.0 - f)
    ep2 = e2 / (1.0 - e2)
    k0 = 0.9996
    lon0 = math.radians(39.0)

    x = easting - 500000.0
    y = northing
    M = y / k0
    mu = M / (a * (1.0 - e2 / 4.0 - 3.0 * e2 ** 2 / 64.0 - 5.0 * e2 ** 3 / 256.0))
    e1 = (1.0 - math.sqrt(1.0 - e2)) / (1.0 + math.sqrt(1.0 - e2))
    phi1 = (
        mu
        + (3.0 * e1 / 2.0 - 27.0 * e1 ** 3 / 32.0) * math.sin(2.0 * mu)
        + (21.0 * e1 ** 2 / 16.0 - 55.0 * e1 ** 4 / 32.0) * math.sin(4.0 * mu)
        + (151.0 * e1 ** 3 / 96.0) * math.sin(6.0 * mu)
        + (1097.0 * e1 ** 4 / 512.0) * math.sin(8.0 * mu)
    )
    sin_p = math.sin(phi1)
    cos_p = math.cos(phi1)
    tan_p = math.tan(phi1)
    C1 = ep2 * cos_p ** 2
    T1 = tan_p ** 2
    N1 = a / math.sqrt(1.0 - e2 * sin_p ** 2)
    R1 = a * (1.0 - e2) / ((1.0 - e2 * sin_p ** 2) ** 1.5)
    D = x / (N1 * k0)

    lat_rad = phi1 - (N1 * tan_p / R1) * (
        D ** 2 / 2.0
        - (5.0 + 3.0 * T1 + 10.0 * C1 - 4.0 * C1 ** 2 - 9.0 * ep2) * D ** 4 / 24.0
        + (61.0 + 90.0 * T1 + 298.0 * C1 + 45.0 * T1 ** 2 - 252.0 * ep2 - 3.0 * C1 ** 2) * D ** 6 / 720.0
    )
    lon_rad = lon0 + (
        D
        - (1.0 + 2.0 * T1 + C1) * D ** 3 / 6.0
        + (5.0 - 2.0 * C1 + 28.0 * T1 - 3.0 * C1 ** 2 + 8.0 * ep2 + 24.0 * T1 ** 2) * D ** 5 / 120.0
    ) / cos_p

    lat = round(math.degrees(lat_rad), 7)
    lng = round(math.degrees(lon_rad), 7)
    if not (math.isfinite(lng) and math.isfinite(lat)):
        raise ValueError(f"NaN WGS84 output: ({lng}, {lat})")
    if not (38.9 < lng < 39.3 and 21.7 < lat < 21.9):
        raise ValueError(f"Out-of-Jeddah-corridor bounds WGS84: ({lng}, {lat}) from ({easting}, {northing})")
    return [lng, lat]


def site_local_to_wgs84(x, y):
    return utm37n_to_wgs84(E0 + x, N0 + y)


def ps_local_to_site(x, y, z):
    c, s = math.cos(PS_ANG), math.sin(PS_ANG)
    return (PS_DX + x * c - y * s, PS_DY + x * s + y * c, z)


def of_local_to_site(x, y, z):
    c, s = math.cos(OF_ANG), math.sin(OF_ANG)
    return (OF_DX + x * c - y * s, OF_DY + x * s + y * c, z)


def rect_local_to_quad_wgs84(cx, cy, yaw, u0, v0, u1, v1):
    c, s = math.cos(yaw), math.sin(yaw)
    pts = []
    for u, v in [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]:
        pts.append(site_local_to_wgs84(cx + u * c - v * s, cy + u * s + v * c))
    return pts


def close_ring(quad):
    return quad + [quad[0]]


with open(FM_GEOM_JSON, "r", encoding="utf-8") as f:
    fm = json.load(f)
with open(OF_GEOM_JSON, "r", encoding="utf-8") as f:
    of = json.load(f)
with open(PS_GEOM_JSON, "r", encoding="utf-8") as f:
    ps = json.load(f)

fm_boq_rows = list(csv.DictReader(open(FM_BOQ_CSV, encoding="utf-8", errors="ignore")))
of_boq_rows = list(csv.DictReader(open(OF_BOQ_CSV, encoding="utf-8", errors="ignore")))
fm_vol_by_disc = {}
for r in fm_boq_rows:
    d = r.get("Discipline", "")
    fm_vol_by_disc[d] = round(fm_vol_by_disc.get(d, 0.0) + float(r.get("Volume_m3") or 0.0), 3)

# 1. Pipelines (1-FM & 2-FMa)
bundle_pipes = {}
geojson_features = []
kml_placemarks = []

for key, code, color_hex, label_ar, disc in [
    ("1FM", "1-FM", "#ca8a04", "خط الطرد الرئيسي الشمالي 1-FM (DN2800 GRP)", "FM-PIPE-1FM"),
    ("2FMa", "2-FMa", "#b46c08", "خط الطرد الرئيسي الجنوبي 2-FMa (DN2800 GRP)", "FM-PIPE-2FMa"),
]:
    ln = fm["lines"][key]
    wgs_nodes = []
    for nx, ny, nz in ln["nodes_m"]:
        lng, lat = site_local_to_wgs84(nx, ny)
        wgs_nodes.append([lng, lat, round(nz, 3)])
    bundle_pipes[key] = {
        "name": code,
        "length_3d_m": round(float(ln["length_3d_m"]), 2),
        "vol_m3": fm_vol_by_disc.get(disc, 0.0),
        "nodes": wgs_nodes,
    }
    geojson_features.append({
        "type": "Feature",
        "properties": {
            "kind": "pipeline",
            "id": code,
            "mark": disc,
            "name_ar": label_ar,
            "diameter_mm": 2800,
            "material": "GRP",
            "length_m": round(float(ln["length_3d_m"]), 2),
            "vol_m3": fm_vol_by_disc.get(disc, 0.0),
            "color": color_hex,
        },
        "geometry": {
            "type": "LineString",
            "coordinates": [[p[0], p[1]] for p in wgs_nodes],
        },
    })
    coords_kml = " ".join(f"{p[0]},{p[1]},{p[2]}" for p in wgs_nodes)
    kml_placemarks.append(
        f"<Placemark><name>{xml_esc.escape(code)} DN2800</name>"
        f"<description>{xml_esc.escape(label_ar)} | Length: {ln['length_3d_m']:.2f}m | Vol: {fm_vol_by_disc.get(disc, 0.0):.3f} m3</description>"
        f"<styleUrl>#pipe_{key}</styleUrl>"
        f"<LineString><tessellate>1</tessellate><altitudeMode>clampToGround</altitudeMode><coordinates>{coords_kml}</coordinates></LineString></Placemark>"
    )

# 2. 22 Air Valve Chambers (IFC-CI-0063)
bundle_avs = []
for av in fm["air_valves"]:
    cx, cy, _ = av["center_local"]
    yaw = float(av["yaw_rad"])
    fv0 = float(av.get("fnd_v_min", -2.5))
    fv1 = float(av.get("fnd_v_max", 2.5))
    fnd_quad = rect_local_to_quad_wgs84(cx, cy, yaw, -2.6, fv0, 2.6, fv1)
    wall_quad = rect_local_to_quad_wgs84(cx, cy, yaw, -2.0, -2.0, 2.0, 2.0)
    hatch_quad = rect_local_to_quad_wgs84(cx, cy, yaw, -0.55, -0.55, 0.55, 0.55)
    lng, lat = site_local_to_wgs84(cx, cy)
    item = {
        "id": av["id"],
        "mark": av["mark"],
        "line": av["line"],
        "station": av["station"],
        "type_code": av["type_code"],
        "invert_m": round(float(av["invert_m"]), 3),
        "gl_m": round(float(av["gl_m"]), 3),
        "depth_m": round(float(av["depth_m"]), 3),
        "easting": round(E0 + cx, 3),
        "northing": round(N0 + cy, 3),
        "lng": lng,
        "lat": lat,
        "z_fnd_bot": round(float(av["z_fnd_bot"]), 3),
        "z_fnd_top": round(float(av["z_fnd_top"]), 3),
        "z_roof_bot": round(float(av["z_roof_bot"]), 3),
        "z_roof_top": round(float(av["z_roof_top"]), 3),
        "fnd_quad": fnd_quad,
        "wall_quad": wall_quad,
        "hatch_quad": hatch_quad,
    }
    bundle_avs.append(item)
    geojson_features.append({
        "type": "Feature",
        "properties": {
            "kind": "air_valve",
            "id": av["id"],
            "mark": av["mark"],
            "name_ar": f"غرفة صمام هواء {av['mark']} ({av['line']})",
            "line": av["line"],
            "station": av["station"],
            "type_code": av["type_code"],
            "invert_m": item["invert_m"],
            "gl_m": item["gl_m"],
            "depth_m": item["depth_m"],
            "easting": item["easting"],
            "northing": item["northing"],
            "lng": lng,
            "lat": lat,
        },
        "geometry": {"type": "Point", "coordinates": [lng, lat]},
    })
    geojson_features.append({
        "type": "Feature",
        "properties": {"kind": "air_valve_poly", "mark": av["mark"], "line": av["line"]},
        "geometry": {"type": "Polygon", "coordinates": [close_ring(wall_quad)]},
    })
    av_desc = xml_esc.escape(
        f"Line: {av['line']} | Station: {av['station']} | {av['type_code']} | IL: {item['invert_m']}m | GL: {item['gl_m']}m | Depth: {item['depth_m']}m"
    )
    kml_placemarks.append(
        f"<Placemark><name>{xml_esc.escape(av['mark'])}</name>"
        f"<description>{av_desc}</description>"
        f"<styleUrl>#av_pin</styleUrl>"
        f"<Point><coordinates>{lng},{lat},{item['z_roof_top']}</coordinates></Point></Placemark>"
    )

# 3. 5 Thrust Blocks
bundle_tbs = []
for tb in fm["thrust_blocks"]:
    cx, cy, _ = tb["center_local"]
    yaw = float(tb["yaw_rad"])
    hu = 0.5 * float(tb["len_u"])
    hv = 0.5 * float(tb["wid_v"])
    quad = rect_local_to_quad_wgs84(cx, cy, yaw, -hu, -hv, hu, hv)
    lng, lat = site_local_to_wgs84(cx, cy)
    item = {
        "mark": tb["mark"],
        "name": tb["name"],
        "cut_line": tb["cut_line"],
        "easting": round(E0 + cx, 3),
        "northing": round(N0 + cy, 3),
        "lng": lng,
        "lat": lat,
        "z_bot": round(float(tb["z_bot"]), 3),
        "z_top": round(float(tb["z_top"]), 3),
        "quad": quad,
    }
    bundle_tbs.append(item)
    geojson_features.append({
        "type": "Feature",
        "properties": {
            "kind": "thrust_block",
            "mark": tb["mark"],
            "name_ar": f"كتلة خرسانية داعمة {tb['mark']}",
            "name": tb["name"],
            "cut_line": tb["cut_line"],
            "z_bot": item["z_bot"],
            "z_top": item["z_top"],
            "easting": item["easting"],
            "northing": item["northing"],
            "lng": lng,
            "lat": lat,
        },
        "geometry": {"type": "Polygon", "coordinates": [close_ring(quad)]},
    })

# 4. Pump Station (Project1.rvt) filtered structural/arch/MEP boxes + DN2800 Headers
ps_groups = {
    "conc_sub": [],
    "conc_wall": [],
    "roof": [],
    "steel": [],
    "mep": [],
    "hdr2800": [],
}
ps_all_xy = []
for el in ps["items"]:
    cm = (el.get("comments") or "").upper()
    mk = (el.get("mark") or "").upper()
    nm = (el.get("name") or "").upper()
    cat = (el.get("category") or "").upper()
    bb = el.get("aabb_m")
    if not bb or "CLR" in cm:
        continue
    if "2800" in mk and ("EAST" in mk or "WEST" in mk):
        hx = -9.370 if "EAST" in mk else -13.570
        p0s = ps_local_to_site(hx, max(-4.0, bb[1]), -0.770)
        p1s = ps_local_to_site(hx, bb[4], -0.770)
        w0 = site_local_to_wgs84(p0s[0], p0s[1])
        w1 = site_local_to_wgs84(p1s[0], p1s[1])
        ps_groups["hdr2800"].append([w0[0], w0[1], -0.77, w1[0], w1[1], -0.77, 1.41])
        continue

    if any(k in mk for k in ("BLD", "RAFT", "PILE", "PIT")):
        grp = "conc_sub"
    elif any(k in mk for k in ("ROOF", "SLAB", "PARAPET", "FACADE")):
        grp = "roof"
    elif any(k in mk for k in ("STL", "CRANE", "TRUSS", "GANTRY", "LOUV", "STAIR")) or "FRAMING" in cat:
        grp = "steel"
    elif any(k in mk for k in ("PMP", "PIPE", "VALV", "HDR", "MECH", "SCR", "ELEC", "LV", "MV")) or "PIPE" in cat or "EQUIPMENT" in cat:
        grp = "mep"
    else:
        grp = "conc_wall"

    for sb in (el.get("sub_boxes_m") or [bb]):
        dx, dy, dz = sb[3] - sb[0], sb[4] - sb[1], sb[5] - sb[2]
        if max(dx, dy, dz) < 0.25 or dx * dy * dz < 0.02:
            continue
        quad = []
        for lx, ly in [(sb[0], sb[1]), (sb[3], sb[1]), (sb[3], sb[4]), (sb[0], sb[4])]:
            sx, sy, _ = ps_local_to_site(lx, ly, 0.0)
            ps_all_xy.append((sx, sy))
            quad.append(site_local_to_wgs84(sx, sy))
        ps_groups[grp].append([quad, round(sb[2], 3), round(sb[5], 3)])

ps_min_x, ps_max_x = min(p[0] for p in ps_all_xy), max(p[0] for p in ps_all_xy)
ps_min_y, ps_max_y = min(p[1] for p in ps_all_xy), max(p[1] for p in ps_all_xy)
ps_footprint = [
    site_local_to_wgs84(ps_min_x, ps_min_y),
    site_local_to_wgs84(ps_max_x, ps_min_y),
    site_local_to_wgs84(ps_max_x, ps_max_y),
    site_local_to_wgs84(ps_min_x, ps_max_y),
]
ps_cen = site_local_to_wgs84(0.5 * (ps_min_x + ps_max_x), 0.5 * (ps_min_y + ps_max_y))
geojson_features.append({
    "type": "Feature",
    "properties": {
        "kind": "pump_station",
        "mark": "SWRI-MAIN-PS",
        "name_ar": "محطة رفع مياه الأمطار الرئيسية (Project1.rvt)",
        "elements": 7263,
        "header_invert_m": -2.170,
        "easting": 509602.724,
        "northing": 2411926.664,
        "lng": ps_cen[0],
        "lat": ps_cen[1],
    },
    "geometry": {"type": "Polygon", "coordinates": [close_ring(ps_footprint)]},
})
geojson_features.append({
    "type": "Feature",
    "properties": {"kind": "station_pin", "mark": "SWRI-MAIN-PS", "name_ar": "محطة الضخ الرئيسية (7,263 عنصراً)", "lng": ps_cen[0], "lat": ps_cen[1], "easting": 509602.724, "northing": 2411926.664},
    "geometry": {"type": "Point", "coordinates": ps_cen},
})
kml_placemarks.append(
    f"<Placemark><name>Main Pump Station (Project1.rvt)</name>"
    f"<description>SWRI King Saud Main Pump Station | 7,263 Revit Elements | DN2800 Headers IL -2.170m</description>"
    f"<Point><coordinates>{ps_cen[0]},{ps_cen[1]},5.0</coordinates></Point></Placemark>"
)

# 5. Marine Outfall (SWRI_MarineOutfall_R2025.rvt) pre-projected triangles
of_mat_map = {
    "OF-MAT-SEABED-ROCK": "seabed",
    "OF-MAT-BLINDING": "blinding",
    "OF-MAT-CONC-SUB": "sub",
    "OF-MAT-CONC-WALL": "wall",
    "OF-MAT-CONC-BEAM": "beam",
    "OF-MAT-CONC-ROOF": "roof",
    "OF-MAT-SECANT-PILE": "secant",
    "OF-MAT-GRP-PIPE": "pipe",
    "OF-MAT-SEAWATER": "water",
}
of_meshes = {k: [] for k in set(of_mat_map.values())}
of_all_xy = []
for grp in of["groups"]:
    mkey = of_mat_map.get(grp["material"], "wall")
    step = 4 if "SECANT" in grp["mark"] else 1
    for face in grp["faces"][::step]:
        if len(face) < 3:
            continue
        wpts = []
        for px, py, pz in face:
            sx, sy, sz = of_local_to_site(px, py, pz)
            of_all_xy.append((sx, sy))
            lng, lat = site_local_to_wgs84(sx, sy)
            wpts.append([lng, lat, round(sz, 3)])
        for ti in range(1, len(wpts) - 1):
            of_meshes[mkey].append([wpts[0], wpts[ti], wpts[ti + 1]])

of_min_x, of_max_x = min(p[0] for p in of_all_xy), max(p[0] for p in of_all_xy)
of_min_y, of_max_y = min(p[1] for p in of_all_xy), max(p[1] for p in of_all_xy)
of_footprint = [
    site_local_to_wgs84(of_min_x, of_min_y),
    site_local_to_wgs84(of_max_x, of_min_y),
    site_local_to_wgs84(of_max_x, of_max_y),
    site_local_to_wgs84(of_min_x, of_max_y),
]
of_cen = site_local_to_wgs84(0.5 * (of_min_x + of_max_x), 0.5 * (of_min_y + of_max_y))
geojson_features.append({
    "type": "Feature",
    "properties": {
        "kind": "marine_outfall",
        "mark": "SWRI-MARINE-OUTFALL",
        "name_ar": "المصب البحري على البحر الأحمر (SWRI_MarineOutfall_R2025.rvt)",
        "elements": len(of_boq_rows),
        "inlet_invert_m": -3.200,
        "easting": 502887.033,
        "northing": 2411179.616,
        "lng": of_cen[0],
        "lat": of_cen[1],
    },
    "geometry": {"type": "Polygon", "coordinates": [close_ring(of_footprint)]},
})
geojson_features.append({
    "type": "Feature",
    "properties": {"kind": "station_pin", "mark": "SWRI-MARINE-OUTFALL", "name_ar": "المصب البحري (9,396 وجهاً)", "lng": of_cen[0], "lat": of_cen[1], "easting": 502887.033, "northing": 2411179.616},
    "geometry": {"type": "Point", "coordinates": of_cen},
})
kml_placemarks.append(
    f"<Placemark><name>Marine Outfall (SWRI_MarineOutfall_R2025.rvt)</name>"
    f"<description>Red Sea Marine Outfall | 13 Elements / 9,396 Faces | Inlet IL -3.200m</description>"
    f"<Point><coordinates>{of_cen[0]},{of_cen[1]},5.0</coordinates></Point></Placemark>"
)

# Write bundle, GeoJSON, and KML
origin_wgs = site_local_to_wgs84(0.0, 0.0)
bundle = {
    "meta": {
        "project": "SWRI Al-Sawari & King Saud Corridor",
        "origin_utm": {"e0": E0, "n0": N0, "lng": origin_wgs[0], "lat": origin_wgs[1]},
        "ps_center_wgs84": ps_cen,
        "of_center_wgs84": of_cen,
        "ps_boxes_count": sum(len(v) for v in ps_groups.values()),
        "of_tris_count": sum(len(v) for v in of_meshes.values()),
        "av_count": len(bundle_avs),
        "tb_count": len(bundle_tbs),
    },
    "pipelines": bundle_pipes,
    "air_valves": bundle_avs,
    "thrust_blocks": bundle_tbs,
    "pump_station": ps_groups,
    "marine_outfall": of_meshes,
}

bundle_path = os.path.join(OUT_DIR, "corridor_3d_bundle.json")
with open(bundle_path, "w", encoding="utf-8") as f:
    json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))

geojson_path = os.path.join(OUT_DIR, "corridor_assets.geojson")
with open(geojson_path, "w", encoding="utf-8") as f:
    json.dump({"type": "FeatureCollection", "features": geojson_features}, f, ensure_ascii=False, separators=(",", ":"))

kml_doc = f"""<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <name>SWRI Al-Sawari &amp; King Saud 3D Corridor (6.72 km)</name>
  <LookAt><longitude>39.0604</longitude><latitude>21.8081</latitude><range>8500</range><tilt>45</tilt><heading>-12</heading></LookAt>
  <Style id="pipe_1FM"><LineStyle><color>ff048aca</color><width>5</width></LineStyle></Style>
  <Style id="pipe_2FMa"><LineStyle><color>ff086cb4</color><width>5</width></LineStyle></Style>
  <Style id="av_pin"><IconStyle><color>ffe9a50e</color><scale>1.0</scale></IconStyle></Style>
  {"\n  ".join(kml_placemarks)}
</Document>
</kml>
"""
kml_path = os.path.join(OUT_DIR, "SWRI_Corridor_3D_GoogleEarth.kml")
with open(kml_path, "w", encoding="utf-8") as f:
    f.write(kml_doc)
ET.parse(kml_path)
print("KML_XML_VALID=PASS")

print("DATA_BUILT_OK")
print("  bundle_bytes:", os.path.getsize(bundle_path), "| ps_boxes:", bundle["meta"]["ps_boxes_count"], "| of_tris:", bundle["meta"]["of_tris_count"])
print("  geojson_features:", len(geojson_features), "| bytes:", os.path.getsize(geojson_path))
print("  kml_bytes:", os.path.getsize(kml_path))
print("  ps_center_wgs84:", ps_cen, "| of_center_wgs84:", of_cen)
