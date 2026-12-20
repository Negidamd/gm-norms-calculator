"""38  Group maps for the public calculator (19 December 2026): Cohen's d per region (primary contrasts of 34) for every mapped
group, with group size, reference, and the map's stability across control halves (35); maps with stability < 0.9 are marked as not
interpretable for similarity. Also writes a CSV template with the expected columns and a synthetic example (values drawn from the
model tables, not from any participant).
Outputs: 06_TOOL/norms/group_maps.json, 06_TOOL/example/template.csv, 06_TOOL/example/synthetic_example.csv
Run    : /opt/anaconda3/bin/python3 -I 02_SCRIPTS/38_export_group_maps.py   (after 37)
"""
import os, json, numpy as np, pandas as pd
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D, T = f"{P}/03_RESULTS/d40", f"{P}/06_TOOL"
rois = pd.read_csv(f"{P}/03_RESULTS/harmonised/roi_list.csv").roi.tolist()
E = pd.read_csv(f"{D}/group_effects.csv"); E = E[E.is_primary & ~E.group.str.endswith("(P2)")]
M = pd.read_csv(f"{D}/similarity_halves_matrix.csv", index_col=0)
LAB = {"CU A+ (A4)": "Cognitively unimpaired, amyloid-positive (A4)", "MCI-AD": "MCI due to Alzheimer disease", "AD": "Alzheimer disease dementia",
       "DLB": "Dementia with Lewy bodies", "DLB with AD listed or other primary": "DLB with Alzheimer disease also listed",
       "MCI-LB": "MCI with Lewy bodies", "PD (PPMI)": "Parkinson disease, early untreated (PPMI)", "PD (NACC)": "Parkinson disease (NACC)",
       "PD-MCI (PPMI)": "PD with MCI (PPMI)", "PD-MCI (NACC)": "PD with MCI (NACC)", "Prodromal-RBD": "Prodromal REM sleep behavior disorder",
       "Prodromal-hyposmia": "Prodromal hyposmia", "bvFTD": "Behavioral variant frontotemporal dementia",
       "MCI-FTLD (clinician-attributed)": "MCI attributed to frontotemporal lobar degeneration", "MCI-vascular (clinician-attributed)": "MCI attributed to vascular disease",
       "Dementia-unspecified": "Dementia, etiology unspecified", "MCI-unspecified": "MCI, etiology unspecified", "All-cause MCI": "All-cause MCI",
       "All-cause dementia": "All-cause dementia", "Carrier LRRK2 (non-manifest)": "LRRK2 carriers, non-manifest", "PD-LRRK2": "LRRK2-associated PD",
       "PD (PDBP)": "Parkinson disease (PDBP)"}
groups = []
for g, e in E.groupby("group", sort=False):
    e = e.set_index("roi").loc[rois]
    stab = float(M.loc[g, g]) if g in M.index else None
    groups.append(dict(key=g, label=LAB.get(g, g), n=int(e.n.iloc[0]), reference=e.reference.iloc[0], n_ref=int(e.n_ref.iloc[0]),
                       stability=None if stab is None else round(stab, 3), use_for_similarity=bool(stab is not None and stab >= 0.9),
                       d=[round(float(v), 4) for v in e.d], significant=[bool(v) for v in e.shown]))
json.dump(dict(rois=rois, groups=groups, note="Cohen's d of W, group minus reference controls; significant = BH q < 0.05 and |d| >= 0.2"),
          open(f"{T}/norms/group_maps.json", "w"), indent=0)
cols = ["id", "age", "sex", "TIV_ml", "role"] + rois
pd.DataFrame(columns=cols).to_csv(f"{T}/example/template.csv", index=False)
N = json.load(open(f"{T}/norms/norms.json")); ages = np.array(N["ages"]); rng = np.random.default_rng(1)
rows = []
for i in range(25):                                         # synthetic controls at a "new site": model values plus a site shift
    age, sex, ltiv = rng.uniform(55, 85), rng.choice(["F", "M"]), N["tiv_ref_log"] + rng.normal(0, 0.08)
    r = dict(id=f"synthetic_control_{i+1:02d}", age=round(age, 1), sex=sex, TIV_ml=round(float(np.exp(ltiv)), 1), role="control")
    for k, roi in enumerate(rois):
        z = N["regions"][roi]; mu = np.interp(age, ages, z[f"mean_{sex}"]) + z["b_tiv"] * (ltiv - N["tiv_ref_log"])
        sd = np.interp(age, ages, z[f"sd_{sex}"]); r[roi] = round(float(np.exp(mu + 0.15 + sd * rng.normal())), 5)
    rows.append(r)
age, sex, ltiv = 74.0, "F", N["tiv_ref_log"]
r = dict(id="synthetic_patient", age=age, sex=sex, TIV_ml=round(float(np.exp(ltiv)), 1), role="patient")
ad = next(g for g in groups if g["key"] == "AD")
for k, roi in enumerate(rois):
    z = N["regions"][roi]; mu = np.interp(age, ages, z[f"mean_{sex}"]); sd = np.interp(age, ages, z[f"sd_{sex}"])
    r[roi] = round(float(np.exp(mu + 0.15 + sd * (ad["d"][k] + 0.5 * rng.normal()))), 5)
rows.append(r)
pd.DataFrame(rows)[cols].to_csv(f"{T}/example/synthetic_example.csv", index=False)
print(f"{len(groups)} group maps; template {len(cols)} columns; synthetic example {len(rows)} rows")
