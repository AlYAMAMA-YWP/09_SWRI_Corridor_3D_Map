# -*- coding: utf-8 -*-
"""Pack exported Revit float32 triangle chunks + Master Site layout into welded PBR glTF 2.0 (.glb) models."""
import array
import json
import math
import os
import struct

E0 = 509550.000
N0 = 2411910.000

RAW_DIR = r"D:\م هاني\09_SWRI_Corridor_3D_Map\_raw_export"
SITE_JSON = r"D:\م هاني\00_Master_Site_Federation\03_Work_DXF\site_master_layout_extracted.json"
FM_GEOM_JSON = r"D:\م هاني\08_Force_Main\00_Audit\fm_live_geometry.json"
OUT_MODELS = r"D:\م هاني\09_SWRI_Corridor_3D_Map\public\models"
os.makedirs(OUT_MODELS, exist_ok=True)

with open(FM_GEOM_JSON, "r", encoding="utf-8") as fmf:
    _fm_avs = json.load(fmf).get("air_valves", [])
AV_DZ_TARGETS = [
    (float(av["center_local"][0]), float(av["center_local"][1]), 3.02 - float(av["z_roof_top"]) + 0.12)
    for av in _fm_avs
]


def srgb_to_lin(c255):
    c = max(0.0, min(1.0, float(c255) / 255.0))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def utm37n_to_wgs84(easting, northing):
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
    sp, cp, tp = math.sin(phi1), math.cos(phi1), math.tan(phi1)
    C1 = ep2 * cp ** 2
    T1 = tp ** 2
    N1 = a / math.sqrt(1.0 - e2 * sp ** 2)
    R1 = a * (1.0 - e2) / ((1.0 - e2 * sp ** 2) ** 1.5)
    D = x / (N1 * k0)
    lat = phi1 - (N1 * tp / R1) * (
        D ** 2 / 2.0
        - (5.0 + 3.0 * T1 + 10.0 * C1 - 4.0 * C1 ** 2 - 9.0 * ep2) * D ** 4 / 24.0
        + (61.0 + 90.0 * T1 + 298.0 * C1 + 45.0 * T1 ** 2 - 252.0 * ep2 - 3.0 * C1 ** 2) * D ** 6 / 720.0
    )
    lon = lon0 + (
        D
        - (1.0 + 2.0 * T1 + C1) * D ** 3 / 6.0
        + (5.0 - 2.0 * C1 + 28.0 * T1 - 3.0 * C1 ** 2 + 8.0 * ep2 + 24.0 * T1 ** 2) * D ** 5 / 120.0
    ) / cp
    return math.degrees(lon), math.degrees(lat)


def merc_xy(lng, lat):
    mx = (180.0 + lng) / 360.0
    sl = math.sin(math.radians(lat))
    my = (180.0 - math.degrees(math.log((1.0 + sl) / (1.0 - sl))) / 2.0) / 360.0
    return mx, my


O_LNG, O_LAT = utm37n_to_wgs84(E0, N0)
OM_X, OM_Y = merc_xy(O_LNG, O_LAT)
MERC_SCALE = 1.0 / (2.0 * math.pi * 6378137.0 * math.cos(math.radians(O_LAT)))


def site_xy_to_merc_enu(sx, sy):
    """Exact EPSG:32637 -> WGS84 -> Web Mercator East/North meters relative to Master Origin."""
    lng, lat = utm37n_to_wgs84(E0 + sx, N0 + sy)
    mx, my = merc_xy(lng, lat)
    return (mx - OM_X) / MERC_SCALE, (OM_Y - my) / MERC_SCALE


def calibrate_pbr(mat_name, rgb, transp):
    u = mat_name.upper()
    alpha = round(max(0.05, min(1.0, 1.0 - float(transp) / 100.0)), 3)
    metallic = 0.05
    roughness = 0.78

    if "FM-MAT-GRP-1FM" in u:
        rgb = [202, 138, 4]
        metallic = 0.16
        roughness = 0.34
    elif "FM-MAT-GRP-2FMA" in u:
        rgb = [180, 108, 8]
        metallic = 0.16
        roughness = 0.34
    elif "OF-MAT-GRP-PIPE" in u:
        rgb = [202, 138, 4]
        metallic = 0.16
        roughness = 0.34
    elif "GLASS" in u or "GLAZ" in u:
        rgb = [135, 200, 228]
        alpha = 0.40
        metallic = 0.15
        roughness = 0.10
    elif "SEAWATER" in u:
        rgb = [20, 130, 185]
        alpha = 0.32
        metallic = 0.05
        roughness = 0.14
    elif "SEABED" in u:
        alpha = 0.35
        metallic = 0.0
        roughness = 0.94
    elif "SS316" in u or "STEEL" in u or "ALUM" in u:
        metallic = 0.78
        roughness = 0.32
    elif "COPPER" in u or "TRAY" in u:
        metallic = 0.85
        roughness = 0.30
    elif "DI" in u:
        metallic = 0.65
        roughness = 0.42
    elif "CRANE" in u:
        metallic = 0.55
        roughness = 0.35
    elif "PUMP" in u or "GRP" in u or "PIPE" in u or "HVAC" in u or "FIRE" in u:
        metallic = 0.18
        roughness = 0.34
    elif "ASPHALT" in u:
        metallic = 0.02
        roughness = 0.92
    elif "GROUND" in u:
        metallic = 0.0
        roughness = 0.95
    elif "CURB" in u or "TREE" in u or "LANDSCAPE" in u or "TRUNK" in u:
        metallic = 0.0
        roughness = 0.85
    elif "PLACEHOLDER" in u:
        alpha = 0.52
        metallic = 0.08
        roughness = 0.38
    elif "CONC" in u or "BLINDING" in u or "SECANT" in u or "BLOCK" in u:
        metallic = 0.02
        roughness = 0.84

    base_color = [round(srgb_to_lin(rgb[0]), 4), round(srgb_to_lin(rgb[1]), 4), round(srgb_to_lin(rgb[2]), 4), alpha]
    mat = {
        "name": mat_name[:40],
        "doubleSided": True,
        "pbrMetallicRoughness": {
            "baseColorFactor": base_color,
            "metallicFactor": metallic,
            "roughnessFactor": roughness,
        },
    }
    if alpha < 0.99:
        mat["alphaMode"] = "BLEND"
    return mat


class GlbBuilder:
    def __init__(self, name="scene"):
        self.materials = []
        self.mat_map = {}
        self.meshes = []
        self.nodes = []
        self.scene_nodes = []
        self.bin_parts = []
        self.bin_len = 0
        self.buffer_views = []
        self.accessors = []
        self.name = name

    def get_mat_idx(self, mat_key, mat_dict):
        if mat_key in self.mat_map:
            return self.mat_map[mat_key]
        idx = len(self.materials)
        self.materials.append(mat_dict)
        self.mat_map[mat_key] = idx
        return idx

    def _add_bv(self, raw_bytes, target):
        pad = (-len(raw_bytes)) % 4
        if pad:
            raw_bytes += b"\x00" * pad
        bv_idx = len(self.buffer_views)
        self.buffer_views.append({
            "buffer": 0,
            "byteOffset": self.bin_len,
            "byteLength": len(raw_bytes),
            "target": target,
        })
        self.bin_parts.append(raw_bytes)
        self.bin_len += len(raw_bytes)
        return bv_idx

    def add_node_primitives(self, node_name, prim_specs):
        """
        prim_specs: list of (mat_idx, tri_list_flattened_in_gltf_Yup)
        Deduplicates (pos_q, norm_q) cleanly per material primitive.
        """
        primitives = []
        for mat_idx, coords in prim_specs:
            if not coords:
                continue
            vmap = {}
            pos_out = array.array("f")
            norm_out = array.array("f")
            idx_out = array.array("I")

            ntri = len(coords) // 9
            for ti in range(ntri):
                base = ti * 9
                x0, y0, z0, x1, y1, z1, x2, y2, z2 = coords[base:base + 9]
                ux, uy, uz = x1 - x0, y1 - y0, z1 - z0
                vx, vy, vz = x2 - x0, y2 - y0, z2 - z0
                nx = uy * vz - uz * vy
                ny = uz * vx - ux * vz
                nz = ux * vy - uy * vx
                nl = math.sqrt(nx * nx + ny * ny + nz * nz)
                if nl < 1e-10:
                    continue
                nx /= nl; ny /= nl; nz /= nl
                nq = (round(nx, 1), round(ny, 1), round(nz, 1))
                for vx_i, vy_i, vz_i in ((x0, y0, z0), (x1, y1, z1), (x2, y2, z2)):
                    key = (round(vx_i, 4), round(vy_i, 4), round(vz_i, 4), nq[0], nq[1], nq[2])
                    vid = vmap.get(key)
                    if vid is None:
                        vid = len(vmap)
                        vmap[key] = vid
                        pos_out.extend((vx_i, vy_i, vz_i))
                        norm_out.extend((nx, ny, nz))
                    idx_out.append(vid)

            vcount = len(vmap)
            if vcount == 0 or len(idx_out) == 0:
                continue

            xs = pos_out[0::3]; ys = pos_out[1::3]; zs = pos_out[2::3]
            pmin = [min(xs), min(ys), min(zs)]
            pmax = [max(xs), max(ys), max(zs)]

            bv_pos = self._add_bv(pos_out.tobytes(), 34962)
            bv_nrm = self._add_bv(norm_out.tobytes(), 34962)
            if vcount <= 65535:
                idx_short = array.array("H", idx_out)
                bv_idx = self._add_bv(idx_short.tobytes(), 34963)
                comp_type = 5123  # UNSIGNED_SHORT
            else:
                bv_idx = self._add_bv(idx_out.tobytes(), 34963)
                comp_type = 5125  # UNSIGNED_INT

            acc_pos = len(self.accessors)
            self.accessors.append({
                "bufferView": bv_pos, "componentType": 5126, "count": vcount,
                "type": "VEC3", "min": pmin, "max": pmax,
            })
            acc_nrm = len(self.accessors)
            self.accessors.append({
                "bufferView": bv_nrm, "componentType": 5126, "count": vcount, "type": "VEC3",
            })
            acc_idx = len(self.accessors)
            self.accessors.append({
                "bufferView": bv_idx, "componentType": comp_type, "count": len(idx_out), "type": "SCALAR",
            })
            primitives.append({
                "attributes": {"POSITION": acc_pos, "NORMAL": acc_nrm},
                "indices": acc_idx,
                "material": mat_idx,
            })

        if primitives:
            m_idx = len(self.meshes)
            self.meshes.append({"name": node_name, "primitives": primitives})
            n_idx = len(self.nodes)
            self.nodes.append({"name": node_name, "mesh": m_idx})
            self.scene_nodes.append(n_idx)

    def write_glb(self, out_path):
        gltf = {
            "asset": {"version": "2.0", "generator": "SWRI Argon LOD400 GLB Packer"},
            "scene": 0,
            "scenes": [{"name": self.name, "nodes": self.scene_nodes}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "materials": self.materials,
            "accessors": self.accessors,
            "bufferViews": self.buffer_views,
            "buffers": [{"byteLength": self.bin_len}],
        }
        js_bytes = json.dumps(gltf, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
        jpad = (-len(js_bytes)) % 4
        if jpad:
            js_bytes += b" " * jpad
        bin_bytes = b"".join(self.bin_parts)
        bpad = (-len(bin_bytes)) % 4
        if bpad:
            bin_bytes += b"\x00" * bpad

        total_len = 12 + 8 + len(js_bytes) + 8 + len(bin_bytes)
        with open(out_path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, total_len))
            f.write(struct.pack("<II", len(js_bytes), 0x4E4F534A))
            f.write(js_bytes)
            f.write(struct.pack("<II", len(bin_bytes), 0x004E4942))
            f.write(bin_bytes)
        return os.path.getsize(out_path)


def revit_to_gltf_yup(arr, project_merc=False):
    """Transform Z-up (x,y,z) -> glTF Y-up (x, z, -y); optionally Mercator-project per vertex."""
    out = array.array("f")
    n = len(arr)
    for i in range(0, n, 3):
        x, y, z = arr[i], arr[i + 1], arr[i + 2]
        if project_merc:
            ex, ny = site_xy_to_merc_enu(x, y)
            out.extend((ex, z, -ny))
        else:
            out.extend((x, z, -y))
    return out


with open(os.path.join(RAW_DIR, "manifest.json"), "r") as mf:
    manifest = json.load(mf)


def pack_revit_link(link_key, glb_name, project_merc=False):
    gb = GlbBuilder(link_key)
    by_bucket = {}
    for ch in manifest["chunks"]:
        if ch["link"] != link_key:
            continue
        by_bucket.setdefault(ch["bucket"], []).append(ch)

    if link_key == "OF" and "of_permanent" in by_bucket:
        perm_chunks = by_bucket.pop("of_permanent")
        main_prims = []
        wing_prims = []
        for ch in perm_chunks:
            arr = array.array("f")
            with open(os.path.join(RAW_DIR, ch["file"]), "rb") as bf:
                arr.fromfile(bf, ch["triangles"] * 9)
            main_raw = array.array("f")
            wing_raw = array.array("f")
            for ti in range(ch["triangles"]):
                b = ti * 9
                yc = (arr[b + 1] + arr[b + 4] + arr[b + 7]) / 3.0
                if yc < 27.5 or yc > 56.2:
                    wing_raw.extend(arr[b:b + 9])
                else:
                    main_raw.extend(arr[b:b + 9])
            mkey = f"{ch['mat_name']}|{ch['rgb']}|{ch['transp']}"
            midx = gb.get_mat_idx(mkey, calibrate_pbr(ch["mat_name"], ch["rgb"], ch["transp"]))
            if main_raw:
                main_prims.append((midx, revit_to_gltf_yup(main_raw, project_merc=project_merc)))
            if wing_raw:
                wing_prims.append((midx, revit_to_gltf_yup(wing_raw, project_merc=project_merc)))
        if main_prims:
            gb.add_node_primitives("of_permanent", main_prims)
        if wing_prims:
            gb.add_node_primitives("of_side_wings", wing_prims)

    for bkt, chunks in sorted(by_bucket.items()):
        prims = []
        for ch in chunks:
            arr = array.array("f")
            with open(os.path.join(RAW_DIR, ch["file"]), "rb") as bf:
                arr.fromfile(bf, ch["triangles"] * 9)
            if link_key == "FM" and bkt == "av" and AV_DZ_TARGETS:
                for ti in range(ch["triangles"]):
                    b = ti * 9
                    xc = (arr[b] + arr[b + 3] + arr[b + 6]) / 3.0
                    yc = (arr[b + 1] + arr[b + 4] + arr[b + 7]) / 3.0
                    best_dz = min(AV_DZ_TARGETS, key=lambda t: (xc - t[0]) ** 2 + (yc - t[1]) ** 2)[2]
                    arr[b + 2] += best_dz
                    arr[b + 5] += best_dz
                    arr[b + 8] += best_dz
            gcoords = revit_to_gltf_yup(arr, project_merc=project_merc)
            mkey = f"{ch['mat_name']}|{ch['rgb']}|{ch['transp']}"
            midx = gb.get_mat_idx(mkey, calibrate_pbr(ch["mat_name"], ch["rgb"], ch["transp"]))
            prims.append((midx, gcoords))
        gb.add_node_primitives(bkt, prims)
    out_p = os.path.join(OUT_MODELS, glb_name)
    sz = gb.write_glb(out_p)
    print(f"PACKED {glb_name}: {sz:,} bytes | nodes={len(gb.nodes)} | mats={len(gb.materials)}")


# 1, 2, 3. Pack PS, FM (per-vertex Mercator-projected for <1cm alignment over 6.72km), and Outfall
pack_revit_link("PS", "ps_lod400.glb", project_merc=False)
pack_revit_link("FM", "fm_corridor_lod400.glb", project_merc=True)
pack_revit_link("OF", "outfall_lod400.glb", project_merc=False)


# 4. Pack Master Site Compound (roads, curbs, fence, landscape islands, trees, auxiliary buildings)
with open(SITE_JSON, "r", encoding="utf-8") as sf:
    layout = json.load(sf)

sb = GlbBuilder("SITE_COMPOUND")


def push_tri_merc(coords, a, b, c):
    # a,b,c are (sx, sy, z) in site local meters -> Mercator ENU -> glTF Y-up
    ax, ay = site_xy_to_merc_enu(a[0], a[1])
    bx, by = site_xy_to_merc_enu(b[0], b[1])
    cx, cy = site_xy_to_merc_enu(c[0], c[1])
    coords.extend((ax, a[2], -ay, bx, b[2], -by, cx, c[2], -cy))


def add_poly_prism(coords, pts_xy, z0, z1):
    # Ensure CCW order for cap fan (works with doubleSided, convex polygons)
    cx = sum(p[0] for p in pts_xy) / len(pts_xy)
    cy = sum(p[1] for p in pts_xy) / len(pts_xy)
    for i in range(1, len(pts_xy) - 1):
        push_tri_merc(coords, (pts_xy[0][0], pts_xy[0][1], z1), (pts_xy[i][0], pts_xy[i][1], z1), (pts_xy[i + 1][0], pts_xy[i + 1][1], z1))
        push_tri_merc(coords, (pts_xy[0][0], pts_xy[0][1], z0), (pts_xy[i + 1][0], pts_xy[i + 1][1], z0), (pts_xy[i][0], pts_xy[i][1], z0))
    n = len(pts_xy)
    for i in range(n):
        p0, p1 = pts_xy[i], pts_xy[(i + 1) % n]
        push_tri_merc(coords, (p0[0], p0[1], z0), (p1[0], p1[1], z0), (p1[0], p1[1], z1))
        push_tri_merc(coords, (p0[0], p0[1], z0), (p1[0], p1[1], z1), (p0[0], p0[1], z1))


def add_ribbon(coords, p1, p2, w, z0, z1):
    dx, dy = p2[0] - p1[0], p2[1] - p1[1]
    L = math.hypot(dx, dy)
    if L < 0.05:
        return
    nx, ny = -dy / L * (w * 0.5), dx / L * (w * 0.5)
    add_poly_prism(coords, [(p1[0] - nx, p1[1] - ny), (p2[0] - nx, p2[1] - ny), (p2[0] + nx, p2[1] + ny), (p1[0] + nx, p1[1] + ny)], z0, z1)


def add_cyl_z(coords, cx, cy, r, z0, z1, segs=12):
    pts = [(cx + r * math.cos(2.0 * math.pi * k / segs), cy + r * math.sin(2.0 * math.pi * k / segs)) for k in range(segs)]
    add_poly_prism(coords, pts, z0, z1)


site_parts = {
    "ground": (calibrate_pbr("SITE-MAT-GROUND", [198, 190, 172], 15), array.array("f")),
    "asphalt": (calibrate_pbr("SITE-MAT-ASPHALT", [46, 50, 58], 0), array.array("f")),
    "curbs": (calibrate_pbr("SITE-MAT-CURB-YEL", [225, 185, 42], 0), array.array("f")),
    "fence": (calibrate_pbr("SITE-MAT-FENCE", [178, 182, 188], 0), array.array("f")),
    "gates": (calibrate_pbr("SITE-MAT-STEEL-GATE", [38, 44, 52], 0), array.array("f")),
    "landscape": (calibrate_pbr("SITE-MAT-LANDSCAPE", [74, 142, 66], 0), array.array("f")),
    "trees": (calibrate_pbr("SITE-MAT-TREE", [46, 108, 44], 0), array.array("f")),
    "trunks": (calibrate_pbr("SITE-MAT-TRUNK", [105, 74, 46], 0), array.array("f")),
    "aux_bldgs": (calibrate_pbr("SITE-MAT-PLACEHOLDER", [125, 185, 232], 45), array.array("f")),
    "water_tank": (calibrate_pbr("SITE-MAT-CONC-SUB", [65, 125, 200], 20), array.array("f")),
}

# Compound pad, fence & gates
fp = layout["fence_outer_local"]
add_poly_prism(site_parts["ground"][1], fp, 2.94, 3.02)
nf = len(fp)
for i in range(nf):
    p1, p2 = fp[i], fp[(i + 1) % nf]
    if i == 3:
        for gp in (p1, p2):
            add_poly_prism(site_parts["gates"][1], [(gp[0]-0.25,gp[1]-0.25),(gp[0]+0.25,gp[1]-0.25),(gp[0]+0.25,gp[1]+0.25),(gp[0]-0.25,gp[1]+0.25)], 3.02, 6.02)
        continue
    if i == 5:
        dx, dy = p1[0] - p2[0], p1[1] - p2[1]
        L = math.hypot(dx, dy)
        stub = [p2[0] + dx / L * 5.5, p2[1] + dy / L * 5.5]
        add_ribbon(site_parts["fence"][1], p2, stub, 0.30, 3.02, 5.52)
        for gp in (p1, stub):
            add_poly_prism(site_parts["gates"][1], [(gp[0]-0.25,gp[1]-0.25),(gp[0]+0.25,gp[1]-0.25),(gp[0]+0.25,gp[1]+0.25),(gp[0]-0.25,gp[1]+0.25)], 3.02, 6.02)
        continue
    add_ribbon(site_parts["fence"][1], p1, p2, 0.30, 3.02, 5.52)

# Asphalt roads + yellow curbs
for p1, p2, w in [
    ((23.5, 12.0), (23.5, 76.0), 8.2),
    ((23.5, 11.5), (112.0, 14.5), 6.2),
    ((113.0, 14.5), (108.0, 76.0), 12.0),
    ((23.5, 76.0), (107.0, 108.0), 10.0),
    ((35.5, 109.5), (30.0, 130.0), 6.5),
    ((60.5, 97.5), (54.0, 122.0), 6.2),
    ((85.0, 105.0), (77.5, 132.0), 7.2),
]:
    add_ribbon(site_parts["asphalt"][1], p1, p2, w, 3.02, 3.11)
for ap in [
    [(84.0, 46.0), (112.0, 46.0), (112.0, 76.0), (84.0, 76.0)],
    [(98.0, 74.0), (120.5, 74.5), (116.4, 85.9), (111.5, 99.5), (107.0, 111.0), (96.0, 108.0)],
]:
    add_poly_prism(site_parts["asphalt"][1], ap, 3.02, 3.11)
for p1, p2 in layout["road_segments_local"]:
    add_ribbon(site_parts["curbs"][1], p1, p2, 0.32, 3.11, 3.20)

# Landscape islands + trees
for ipoly in [
    [(35.0, 76.2), (37.5, 81.2), (48.0, 84.8), (69.0, 86.5), (74.5, 83.5), (72.5, 79.0), (48.0, 77.0), (38.0, 74.8)],
    [(21.5, 93.0), (26.5, 88.5), (30.2, 91.5), (27.2, 101.2), (22.0, 99.0)],
]:
    add_poly_prism(site_parts["landscape"][1], ipoly, 3.11, 3.32)
add_cyl_z(site_parts["landscape"][1], 82.0, 86.2, 4.2, 3.11, 3.32, 20)
for tx, ty in [(38.5, 78.5), (46.0, 81.0), (55.0, 82.0), (63.5, 83.0), (70.5, 82.0), (80.5, 86.5), (83.5, 87.2), (82.0, 84.5), (24.5, 94.5), (27.5, 93.0), (26.0, 97.5)]:
    add_cyl_z(site_parts["trunks"][1], tx, ty, 0.22, 3.32, 4.70, 8)
    add_cyl_z(site_parts["trees"][1], tx, ty, 1.55, 4.70, 6.75, 12)

# Compound auxiliary buildings
bldgs = layout["buildings"]
for key, zt, target in [
    ("B2_GEN", 11.50, "aux_bldgs"),
    ("B3_MV", 9.50, "aux_bldgs"),
    ("B4_LV", 9.20, "aux_bldgs"),
    ("B5_AUX", 7.50, "aux_bldgs"),
    ("B6_SEC_COLS", 9.20, "aux_bldgs"),
    ("B7_OFFICE", 8.30, "aux_bldgs"),
    ("B8_SR", 9.00, "aux_bldgs"),
    ("B9_GUARD", 7.50, "aux_bldgs"),
    ("TANK_CONSERV", 5.50, "aux_bldgs"),
    ("B11_WATER_TANK", 6.80, "water_tank"),
    ("B12_PREFAB_PUMP", 6.00, "aux_bldgs"),
]:
    if key in bldgs and bldgs[key].get("corners_local"):
        add_poly_prism(site_parts[target][1], bldgs[key]["corners_local"], 3.02, zt)

prims_site = []
for pname, (mat_dict, coords) in site_parts.items():
    midx = sb.get_mat_idx(pname, mat_dict)
    prims_site.append((midx, coords))
sb.add_node_primitives("site_compound", prims_site)
s_sz = sb.write_glb(os.path.join(OUT_MODELS, "site_compound.glb"))
print(f"PACKED site_compound.glb: {s_sz:,} bytes | nodes={len(sb.nodes)} | mats={len(sb.materials)}")
