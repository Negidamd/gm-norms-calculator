# Gray Matter Norms Calculator

A browser calculator that scores regional gray matter volumes against a normative model of 12,334 controls aged 50 to 90 from
10 cohorts (ADNI, ADNI-DOD, NACC, A4/LEARN, AIBL, OASIS-3, HABS-HD, WRAP, PPMI and PDBP). For each of the 122 neuromorphometrics gray
matter regions it returns a W-score (deviation from the expected volume for age, sex and head size, in standard deviations) and its
percentile, and describes how closely a scan's regional pattern resembles published group maps of neurodegenerative disorders.

**Research use only.** The calculator is not a medical device and does not diagnose disease. All computation runs in the browser;
no data leave the user's computer.

## Use

Open the calculator page, load a CSV file and read the results. Columns:

| Column | Content |
|---|---|
| `id` | scan identifier |
| `age` | age at the scan, years (50 to 90) |
| `sex` | F or M |
| `TIV_ml` | total intracranial volume, ml |
| `role` | `control` or `patient` (optional; see site adaptation) |
| 122 region columns | gray matter volume in ml, named as in the CAT12 neuromorphometrics atlas (see `example/template.csv`) |

Volumes must come from the same pipeline as the model: CAT12 12.9 segmentation of 1.5 T or 3 T T1-weighted MRI and the
neuromorphometrics atlas gray matter volumes, with TIV from the same CAT12 run.

**Site adaptation.** Scans from a scanner outside the reference cohorts carry a site offset. With 20 or more of your own controls
marked `role = control`, each region's W-scores are re-centered on those controls' mean and scaled by their standard deviation.
Without them, W-scores include the offset and should be read with caution.

**Similarity to group maps.** The Pearson correlation across the 122 regions between a scan's W-scores and each group's effect-size
map (group minus controls) describes resemblance of the regional pattern. It is not a probability of disease and has not been
validated for classification. Group maps whose pattern was not stable across independent control sets are not shown.

## Model

Per region, a Gaussian location-scale generalized additive model (mgcv `gaulss`) was fitted on harmonized controls: mean, a smooth
function of age by sex, sex and log TIV; log standard deviation, a smooth function of age and sex; volumes and TIV on the natural
log of ml. `norms/norms.json` holds, for each region and sex, the predicted mean (at the reference log TIV) and SD on a 0.25-year age
grid, and the log-TIV coefficient:

W = (log volume − [mean(age, sex) + b_tiv × (log TIV − reference log TIV)]) / SD(age, sex)

with linear interpolation in age. `norms/group_maps.json` holds the Cohen's d map of each group against its reference controls.
The files contain model predictions and group summaries only, no individual data.

## Files

| Path | Content |
|---|---|
| `index.html`, `app.js`, `style.css` | the calculator (no external dependencies) |
| `norms/norms.json` | normative model tables |
| `norms/group_maps.json` | group effect-size maps |
| `example/template.csv` | column template |
| `example/synthetic_example.csv` | synthetic scans generated from the model tables (not real participants) |
| `analysis/` | the scripts that exported the model tables and group maps |

## Citation

Negida A. A Normative MRI Atlas of Gray Matter Volume Across Neurodegenerative Disorders. Manuscript in preparation. See
`CITATION.cff`.

## Data sources

The model was fitted on data from ADNI, ADNI-DOD, NACC, A4/LEARN, AIBL, OASIS-3, HABS-HD, WRAP, PPMI and PDBP, used under each
study's data use agreement. Individual data are available only from those studies. [Acknowledgement statements required by each
study to be added.]

## License

Code: MIT License (`LICENSE`). Model tables and group maps: CC BY-NC 4.0 (`LICENSE-DATA`).
