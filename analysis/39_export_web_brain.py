"""39  Light brain meshes for the web calculator's interactive viewer (19 December 2026). Template geometry only, no participant data.

Cortex: fsaverage5 triangulation (10,242 vertices per hemisphere; nilearn's fsaverage5 faces), whose vertices are the first 10,242
vertices of fsaverage, placed at their fsaverage pial_semi_inflated coordinates; each vertex keeps the neuromorphometrics region
index assigned by 31_brain_geometry.py (-1 = medial wall). Subcortical, cerebellar and brain stem regions: the meshes of 31,
decimated with PyVista to about 1,500 triangles each.
Output: 06_TOOL/norms/brain.json  {rois, lh: {v, f, r}, rh: {...}, sub: [{r, v, f}, ...]} (coordinates in mm, rounded to 0.1)
Run   : /opt/anaconda3/bin/python3 02_SCRIPTS/39_export_web_brain.py   (no -I: nibabel, nilearn, pyvista from the user site)
"""
import os, json, numpy as np, nibabel as nib, nilearn, pyvista as pv
from nibabel.freesurfer import read_geometry

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GEO = f"{P}/03_RESULTS/figures/_geometry"
FS5 = os.path.join(os.path.dirname(nilearn.__file__), "datasets", "data", "fsaverage5")
FSA = os.path.expanduser("~/mne_data/MNE-fsaverage-data/fsaverage/surf")
rois = json.load(open(f"{GEO}/labels.json"))
out = {"rois": rois}
for h, side in (("lh", "left"), ("rh", "right")):
    faces = nib.load(f"{FS5}/pial_{side}.gii.gz").darrays[1].data.astype(int)
    v = read_geometry(f"{FSA}/{h}.pial_semi_inflated")[0][:10242]
    r = np.load(f"{GEO}/cortex_{h}.npz")["region"][:10242].astype(int)
    out[h] = {"v": np.round(v, 1).ravel().tolist(), "f": faces.ravel().tolist(), "r": r.tolist()}
M = np.load(f"{GEO}/meshes.npz")
ids = sorted({int(k.split("_")[0]) for k in M.files})
out["sub"] = []
for i in ids:
    pts, faces = M[f"{i}_points"], M[f"{i}_faces"]
    m = pv.PolyData(pts.astype(float), np.c_[np.full(len(faces), 3), faces].ravel())
    if m.n_cells > 1500: m = m.decimate(1 - 1500 / m.n_cells)
    m = m.triangulate().clean()
    out["sub"].append({"r": i, "v": np.round(np.asarray(m.points), 1).ravel().tolist(),
                       "f": np.asarray(m.faces).reshape(-1, 4)[:, 1:].ravel().tolist()})
json.dump(out, open(f"{P}/06_TOOL/norms/brain.json", "w"), separators=(",", ":"))
print("cortex vertices", len(out["lh"]["r"]) + len(out["rh"]["r"]), "| subcortical meshes", len(out["sub"]),
      "| size MB", round(os.path.getsize(f"{P}/06_TOOL/norms/brain.json") / 1e6, 2))
