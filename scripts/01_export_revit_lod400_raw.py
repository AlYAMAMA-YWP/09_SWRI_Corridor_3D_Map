# -*- coding: utf-8 -*-
import os
import json
import struct
import clr
import System
from array import array
clr.AddReference("RevitAPI")
from Autodesk.Revit.DB import (
    FilteredElementCollector,
    RevitLinkInstance,
    BuiltInParameter,
    Options,
    ViewDetailLevel,
    GeometryInstance,
    Solid,
    Mesh,
    Element,
    ElementId,
    Material,
)

FT_M = 0.3048
RAW_DIR = u"D:\\\u0645 \u0647\u0627\u0646\u064a\\09_SWRI_Corridor_3D_Map\\_raw_export"
if not os.path.exists(RAW_DIR):
    os.makedirs(RAW_DIR)

def ascii_str(v):
    if v is None:
        return ""
    try:
        u = unicode(v)
    except Exception:
        u = str(v)
    return u.encode("ascii", "ignore").decode("ascii")

def eid_int(el_id):
    if hasattr(el_id, "Value"):
        return int(el_id.Value)
    return int(el_id.IntegerValue)

def mat_info(ldoc, mat_id, cache):
    mid = eid_int(mat_id) if mat_id is not None else -1
    if mid in cache:
        return cache[mid]
    info = ("Default", [195, 200, 208], 0)
    if mid > 0:
        m = ldoc.GetElement(mat_id)
        if m is not None and isinstance(m, Material):
            nm = ascii_str(Element.Name.__get__(m)) or ("Mat_%d" % mid)
            c = m.Color
            rgb = [int(c.Red), int(c.Green), int(c.Blue)] if c and c.IsValid else [195, 200, 208]
            tr = int(m.Transparency)
            info = (nm, rgb, tr)
    cache[mid] = info
    return info

def classify_bucket(link_key, mark_u, cat_u, mat_name_u):
    if link_key == "PS":
        if "GLAZ" in mat_name_u or "GLASS" in mat_name_u or "GLASS" in mark_u or "WINDOW" in cat_u or "CURTAIN" in cat_u:
            return "ps_glass"
        if any(k in cat_u for k in ("PIPE", "MECHANICAL", "EQUIPMENT", "PLUMBING", "ELECTRICAL", "SPECIALTY")) or any(k in mark_u for k in ("PS-FM", "PS-PMP", "VALV", "HDR", "MECH", "SCR")):
            return "ps_mep"
        if any(k in cat_u for k in ("FRAMING", "COLUMN", "STAIR", "RAILING")) or any(k in mark_u for k in ("STL", "TRUSS", "CRANE", "LOUV", "STAIR", "GATE", "GANTRY")):
            return "ps_steel"
        return "ps_shell"
    if link_key == "FM":
        if "1FM" in mark_u:
            return "fm1"
        if "2FMA" in mark_u:
            return "fm2"
        if "FM-AV" in mark_u:
            return "av"
        if "FM-TB" in mark_u:
            return "tb"
        return "fm1"
    if link_key == "OF":
        if "SECANT" in mark_u:
            return "of_secant"
        if "SEABED" in mark_u:
            return "of_seabed"
        if "WATER" in mark_u:
            return "of_water"
        return "of_permanent"
    return "other"

doc = __revit__.ActiveUIDocument.Document
assert "SWRI_Corridor_Master_Federation" in ascii_str(doc.Title), "Open SWRI_Corridor_Master_Federation_R2025.rvt first"

opt = Options()
opt.DetailLevel = ViewDetailLevel.Fine
opt.ComputeReferences = False

manifest = {"links": {}}
buffers = {}  # key -> {"arr": array('f'), "mat_name": str, "rgb": [r,g,b], "transp": int, "bucket": str, "link": str}

def append_mesh_tris(buf_arr, mesh):
    nt = mesh.NumTriangles
    for i in range(nt):
        t = mesh.get_Triangle(i)
        v0, v1, v2 = t.get_Vertex(0), t.get_Vertex(1), t.get_Vertex(2)
        buf_arr.append(v0.X * FT_M)
        buf_arr.append(v0.Y * FT_M)
        buf_arr.append(v0.Z * FT_M)
        buf_arr.append(v1.X * FT_M)
        buf_arr.append(v1.Y * FT_M)
        buf_arr.append(v1.Z * FT_M)
        buf_arr.append(v2.X * FT_M)
        buf_arr.append(v2.Y * FT_M)
        buf_arr.append(v2.Z * FT_M)

for inst in FilteredElementCollector(doc).OfClass(RevitLinkInstance):
    lt = doc.GetElement(inst.GetTypeId())
    lt_nm = ascii_str(Element.Name.__get__(lt)) if lt else ""
    if "LINK-01" in lt_nm:
        lkey = "PS"
        lod = 0.16
    elif "LINK-02" in lt_nm:
        lkey = "FM"
        lod = 0.25
    elif "LINK-03" in lt_nm:
        lkey = "OF"
        lod = 0.25
    else:
        continue

    ldoc = inst.GetLinkDocument()
    if ldoc is None:
        continue
    mcache = {}
    el_count = 0
    tri_count = 0

    for el in FilteredElementCollector(ldoc).WhereElementIsNotElementType():
        if el.Category is None:
            continue
        cm = el.get_Parameter(BuiltInParameter.ALL_MODEL_INSTANCE_COMMENTS)
        if cm and cm.HasValue and "CLR" in ascii_str(cm.AsString()).upper():
            continue
        mp = el.get_Parameter(BuiltInParameter.ALL_MODEL_MARK)
        mark_u = ascii_str(mp.AsString()).upper() if (mp and mp.HasValue) else ascii_str(Element.Name.__get__(el)).upper()
        cat_u = ascii_str(el.Category.Name).upper()
        cat_mat_id = el.Category.Material.Id if el.Category.Material else ElementId.InvalidElementId
        ge = el.get_Geometry(opt)
        if ge is None:
            continue
        el_count += 1

        def walk_geom(geom_enum):
            cnt_t = 0
            for obj in geom_enum:
                if isinstance(obj, GeometryInstance):
                    cnt_t += walk_geom(obj.GetInstanceGeometry())
                elif isinstance(obj, Solid) and obj.Volume > 1e-6:
                    for face in obj.Faces:
                        mid = face.MaterialElementId if (face.MaterialElementId and eid_int(face.MaterialElementId) > 0) else cat_mat_id
                        mnm, rgb, tr = mat_info(ldoc, mid, mcache)
                        bkt = classify_bucket(lkey, mark_u, cat_u, mnm.upper())
                        # Refine PS glass/steel by material transparency/name too
                        if lkey == "PS" and tr >= 20 and bkt != "ps_glass":
                            bkt = "ps_glass"
                        bkey = "%s|%s|%d|%d|%d|%d|%s" % (lkey, bkt, rgb[0], rgb[1], rgb[2], tr, mnm[:24].replace("|", "_").replace(" ", "_"))
                        if bkey not in buffers:
                            buffers[bkey] = {
                                "link": lkey,
                                "bucket": bkt,
                                "mat_name": mnm,
                                "rgb": rgb,
                                "transp": tr,
                                "arr": array("f"),
                            }
                        msh = face.Triangulate(lod)
                        if msh is not None and msh.NumTriangles > 0:
                            append_mesh_tris(buffers[bkey]["arr"], msh)
                            cnt_t += msh.NumTriangles
                elif isinstance(obj, Mesh):
                    mid = obj.MaterialElementId if (obj.MaterialElementId and eid_int(obj.MaterialElementId) > 0) else cat_mat_id
                    mnm, rgb, tr = mat_info(ldoc, mid, mcache)
                    bkt = classify_bucket(lkey, mark_u, cat_u, mnm.upper())
                    bkey = "%s|%s|%d|%d|%d|%d|%s" % (lkey, bkt, rgb[0], rgb[1], rgb[2], tr, mnm[:24].replace("|", "_").replace(" ", "_"))
                    if bkey not in buffers:
                        buffers[bkey] = {
                            "link": lkey,
                            "bucket": bkt,
                            "mat_name": mnm,
                            "rgb": rgb,
                            "transp": tr,
                            "arr": array("f"),
                        }
                    if obj.NumTriangles > 0:
                        append_mesh_tris(buffers[bkey]["arr"], obj)
                        cnt_t += obj.NumTriangles
            return cnt_t

        tri_count += walk_geom(ge)

    manifest["links"][lkey] = {"elements": el_count, "triangles": tri_count}

# Clean prior .f32 files and write fresh binary chunks
for old_f in os.listdir(RAW_DIR):
    if old_f.endswith(".f32"):
        os.remove(os.path.join(RAW_DIR, old_f))

entries = []
idx = 0
for bkey, info in sorted(buffers.items()):
    nfloats = len(info["arr"])
    if nfloats == 0:
        continue
    idx += 1
    fname = "%s_%03d_%s.f32" % (info["link"], idx, info["bucket"])
    fpath = os.path.join(RAW_DIR, fname)
    with open(fpath, "wb") as bf:
        info["arr"].tofile(bf)
    entries.append({
        "file": fname,
        "link": info["link"],
        "bucket": info["bucket"],
        "mat_name": info["mat_name"],
        "rgb": info["rgb"],
        "transp": info["transp"],
        "triangles": nfloats // 9,
    })

manifest["chunks"] = entries
with open(os.path.join(RAW_DIR, "manifest.json"), "w") as mf:
    mf.write(json.dumps(manifest, indent=2, ensure_ascii=True))

print("RAW_EXPORT_OK | links=%d | chunks=%d | PS_tris=%d | FM_tris=%d | OF_tris=%d" % (
    len(manifest["links"]), len(entries),
    manifest["links"].get("PS", {}).get("triangles", 0),
    manifest["links"].get("FM", {}).get("triangles", 0),
    manifest["links"].get("OF", {}).get("triangles", 0),
))
