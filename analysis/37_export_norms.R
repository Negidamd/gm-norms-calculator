# 37  Export the normative model for the public calculator (19 December 2026).
#
# The same model as 10 (mgcv gaulss per ROI on all harmonised controls): mean ~ s(age, by = sex, k = 6) + sex + log TIV;
# log-SD ~ s(age, k = 5) + sex. Volumes and TIV on the natural log of ml. For each ROI and sex, the predicted mean (at the
# controls' median log TIV) and the predicted SD are tabulated on an age grid (0.25-year steps over the controls' age range), with
# the linear log-TIV coefficient, so that mean(age, sex, TIV) = grid mean + b_tiv * (log TIV - reference log TIV) exactly.
# Check: W recomputed from the tables (linear interpolation in age) against W.csv for every patient; maximum absolute difference
# reported (patients are scored by the model fitted on all controls, as here).
# No individual data leave this script: the outputs hold model predictions only.
# Outputs: 06_TOOL/norms/norms.json (model tables), 06_TOOL/norms/check.txt
# Run    : Rscript 02_SCRIPTS/37_export_norms.R
suppressPackageStartupMessages({library(mgcv); library(data.table); library(parallel); library(jsonlite)})
args <- commandArgs(trailingOnly = FALSE)
P <- normalizePath(file.path(dirname(sub("--file=", "", args[grep("--file=", args)])), ".."))
H <- file.path(P, "03_RESULTS", "harmonised"); OUT <- file.path(P, "06_TOOL", "norms")
dir.create(OUT, showWarnings = FALSE, recursive = TRUE)
setDTthreads(1); NCORE <- min(4, max(1, detectCores() - 2))
rois <- fread(file.path(H, "roi_list.csv"), sep = ",")$roi
stopifnot(trimws(readLines(file.path(H, "scale.txt"), warn = FALSE)) == "log")
full <- fread(file.path(H, "gm_harmonised.csv"), check.names = FALSE)
full$sexf <- factor(full$sex, levels = c("F", "M")); full$tiv <- log(full$TIV_ml)
ctl <- full[tier == "reference"]
tiv_ref <- median(ctl$tiv)
ages <- seq(floor(min(ctl$age) * 4) / 4, ceiling(max(ctl$age) * 4) / 4, by = 0.25)
grid <- CJ(sexf = factor(c("F", "M"), levels = c("F", "M")), age = ages); grid$tiv <- tiv_ref

one <- function(r) {
  d <- ctl; d$y <- d[[r]]
  m <- gam(list(y ~ s(age, by = sexf, k = 6) + sexf + tiv, ~ s(age, k = 5) + sexf), family = gaulss(), data = d, method = "REML")
  pr <- predict(m, newdata = grid, type = "response")
  b <- coef(m)[["tiv"]]
  list(mean_F = round(pr[grid$sexf == "F", 1], 6), mean_M = round(pr[grid$sexf == "M", 1], 6),
       sd_F = round(1 / pr[grid$sexf == "F", 2], 6), sd_M = round(1 / pr[grid$sexf == "M", 2], 6), b_tiv = round(b, 6))
}
t0 <- Sys.time()
res <- mclapply(rois, function(r) tryCatch(one(r), error = function(e) list(error = conditionMessage(e))), mc.cores = NCORE)
lost <- vapply(res, function(z) !is.list(z) || !is.null(z$error), TRUE)
if (any(lost)) { message("refitting ", sum(lost), " ROIs serially"); res[lost] <- lapply(rois[lost], one) }
names(res) <- rois
norms <- list(model = "Gaussian location-scale GAM per region (mgcv gaulss) on harmonised controls; natural log of ml",
              n_controls = nrow(ctl), ages = ages, tiv_ref_log = round(tiv_ref, 6), rois = rois, regions = res)
write_json(norms, file.path(OUT, "norms.json"), auto_unbox = TRUE, digits = NA)

# check against W.csv for patients
W <- fread(file.path(P, "03_RESULTS", "normative", "W.csv"), check.names = FALSE)
pat <- full[tier != "reference"]; Wp <- W[match(pat$scan, W$scan)]
mx <- 0
for (r in rois) {
  z <- res[[r]]
  muF <- approx(ages, z$mean_F, pat$age, rule = 2)$y; muM <- approx(ages, z$mean_M, pat$age, rule = 2)$y
  sF <- approx(ages, z$sd_F, pat$age, rule = 2)$y; sM <- approx(ages, z$sd_M, pat$age, rule = 2)$y
  mu <- ifelse(pat$sex == "F", muF, muM) + z$b_tiv * (pat$tiv - tiv_ref); s <- ifelse(pat$sex == "F", sF, sM)
  w <- (pat[[r]] - mu) / s
  mx <- max(mx, max(abs(w - Wp[[r]]), na.rm = TRUE))
}
msg <- sprintf("controls %d | ages %.2f-%.2f | %d ROIs | max |W(table) - W(model)| over %d patients = %.2e | %.1f min",
               nrow(ctl), min(ages), max(ages), length(rois), nrow(pat), mx, as.numeric(difftime(Sys.time(), t0, units = "mins")))
writeLines(msg, file.path(OUT, "check.txt")); message(msg)
