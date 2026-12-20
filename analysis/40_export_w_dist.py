"""Distribution of cross-fitted control W-scores per region, for the calculator (06_TOOL/norms/w_dist.json).

Why: control W has mean 0 and SD 1 in every region, but its low tail is heavier than a standard normal (median 0.89% of
controls below -2.58 against 0.49% expected). Percentiles and ranges from the normal curve would understate how often low values
occur in controls, so the calculator uses each region's own control distribution.

Output (group summaries only; no individual values):
  grid        W from -5 to 5 in steps of 0.05
  pdf[roi]    Gaussian kernel density of control W on the grid (Silverman bandwidth), 4 decimals
  cdf[roi]    share of controls with W <= grid value, clipped to [0.005, 0.995] so no tail share rests on fewer than ~60 people
  q[roi]      control W at the 1st, 2.5th, 97.5th and 99th centiles
  below[roi]  % of controls with W < -2.58 and W < -1.96
Run: python3 -I 02_SCRIPTS/40_export_w_dist.py
"""
import json
from pathlib import Path
import numpy as np
import pandas as pd

P = Path(__file__).resolve().parents[1]
W = pd.read_csv(P / "03_RESULTS" / "normative" / "W.csv")
rois = json.load(open(P / "06_TOOL" / "norms" / "norms.json"))["rois"]
ctl = W[W.analysis_group == "Control"]
assert len(ctl) == 12334, len(ctl)
grid = np.round(np.arange(-5, 5.0001, 0.05), 2)
out = {"n_controls": int(len(ctl)), "grid": grid.tolist(), "pdf": {}, "cdf": {}, "q": {}, "below": {}}
for roi in rois:
    x = ctl[roi].dropna().to_numpy()
    h = 1.06 * x.std() * len(x) ** -0.2
    pdf = np.exp(-0.5 * ((grid[:, None] - x[None, :]) / h) ** 2).sum(1) / (len(x) * h * np.sqrt(2 * np.pi))
    cdf = np.clip(np.searchsorted(np.sort(x), grid, side="right") / len(x), 0.005, 0.995)
    out["pdf"][roi] = np.round(pdf, 4).tolist()
    out["cdf"][roi] = np.round(cdf, 4).tolist()
    out["q"][roi] = np.round(np.percentile(x, [1, 2.5, 97.5, 99]), 3).tolist()
    out["below"][roi] = [round(float((x < -2.58).mean() * 100), 1), round(float((x < -1.96).mean() * 100), 1)]
dst = P / "06_TOOL" / "norms" / "w_dist.json"
json.dump(out, open(dst, "w"), separators=(",", ":"))
b = np.array([out["below"][r][0] for r in rois])
print(f"wrote {dst.name}: {len(rois)} regions, {dst.stat().st_size / 1024:.0f} KB; % below -2.58 median {np.median(b):.2f} ({b.min()}-{b.max()})")
