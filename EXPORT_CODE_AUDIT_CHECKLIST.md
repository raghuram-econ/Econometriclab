# Econometrics Lab: Export-Code Audit Checklist

Use this checklist to verify each script the app exports for R, Stata, and Python. A script is not complete just because it is displayed: it must run on a reference dataset and reproduce the app's model specification and reported results.

## Status rules and implementation workflow

- **Template available** means a dedicated estimator template exists for that analysis and language. It does not mean the result has been independently reproduced.
- **Runs** means the actual script copied or downloaded from the app executed successfully on the documented reference dataset.
- **Matches** means its sample, estimates, standard errors, tests, and fit statistics agree with the app under the same settings, within a stated numerical tolerance.
- Unsupported modules must show an unavailable status. They must not silently fall back to OLS or another estimator.
- Work in this order for each estimator: (1) name the app module and estimator; (2) define a suitable reference dataset and options; (3) generate and save the app export; (4) run that exact file in the target software; (5) compare key results; (6) record package/software versions, differences, and status.
- Mark status separately by language. An R match does not certify Python or Stata.

## Audit steps for every script

- [ ] Script has valid syntax and required packages are identified.
- [ ] Script can load the same CSV without manual edits, or clearly states what the user must change.
- [ ] Outcome, predictors, factor coding, intercept, sample filters, and missing-data handling match the app.
- [ ] Estimator, link/function, weights, lag order, and other model options match the app.
- [ ] Standard-error method and degrees-of-freedom corrections match the app.
- [ ] Compare N, estimates, standard errors, test statistics, p-values, confidence intervals, and fit statistics where applicable.
- [ ] Any differences between software implementations are documented (for example, bandwidth selection, small-sample corrections, or optimizer tolerances).

For each row below, mark **Syntax**, **Runs**, and **Matches** only after checking the actual exported script for each listed language.

## Core regression and limited-dependent estimators

| Estimator / export case | Export path and languages | Syntax | Runs | Matches |
| --- | --- | :---: | :---: | :---: |
| OLS, conventional SE | OLS Lab / CodeBridge (R, Stata, Python); Interpreter; model-history export (R, Stata) | [ ] | [ ] | [ ] |
| OLS, HC0/HC1/HC2/HC3 robust SE | OLS Lab / CodeBridge; Interpreter | [ ] | [ ] | [ ] |
| OLS, cluster-robust SE | OLS Lab / CodeBridge; Interpreter | [ ] | [ ] | [ ] |
| Weighted least squares (WLS) | Interpreter (R, Stata, Python) | [ ] | [ ] | [ ] |
| Binary Logit | Limited Dependent / ShowCode; Interpreter; model-history export | [ ] | [ ] | [ ] |
| Binary Probit | Limited Dependent / ShowCode; Interpreter; model-history export | [ ] | [ ] | [ ] |
| Ordered Logit / proportional-odds model | Limited Dependent; Interpreter; model-history export (R, Stata) | [ ] | [ ] | [ ] |
| Poisson regression | GLM / ShowCode; Interpreter | [ ] | [ ] | [ ] |
| Negative Binomial regression | GLM / ShowCode | [ ] | [ ] | [ ] |
| Tobit | Limited Dependent / ShowCode; Interpreter; model-history export | [ ] | [ ] | [ ] |
| Quantile regression | OLS Lab / CodeBridge; Interpreter; model-history export (R, Stata) | [ ] | [ ] | [ ] |
| Heckman two-step selection model | Heckman Lab (R, Stata, Python) | [ ] | [ ] | [ ] |

## Panel, causal, and treatment-effect estimators

| Estimator / export case | Export path and languages | Syntax | Runs | Matches |
| --- | --- | :---: | :---: | :---: |
| Panel fixed effects (within) | FE Lab / CodeBridge; Interpreter; model-history export | [ ] | [ ] | [ ] |
| Panel random effects | FE Lab / ShowCode; Interpreter; model-history export | [ ] | [ ] | [ ] |
| Instrumental variables / 2SLS | Causal Lab / ShowCode; Interpreter; model-history export | [ ] | [ ] | [ ] |
| Two-period, two-group DiD | Causal Lab (R, Stata, Python); Interpreter | [ ] | [ ] | [ ] |
| Sharp regression discontinuity | Causal Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| Fuzzy regression discontinuity | Causal Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| Difference-GMM / Anderson–Hsiao-style dynamic panel | Causal Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| System GMM | Causal Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| Synthetic control | Causal Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| Staggered-adoption DiD (Callaway–Sant’Anna) | Causal Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| Propensity-score nearest-neighbor matching | Treatment Effects Lab (R, Stata, Python) | [ ] | [ ] | [ ] |

## Time-series and survival estimators

| Estimator / export case | Export path and languages | Syntax | Runs | Matches |
| --- | --- | :---: | :---: | :---: |
| ARIMA(p,d,q) | ARIMA Lab / CodeBridge; Interpreter; model-history export | [ ] | [ ] | [ ] |
| VAR | Advanced Time Series Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| GARCH(1,1) | Advanced Time Series Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| Kaplan–Meier survival curve | Survival Analysis Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| Cox proportional hazards | Survival Analysis Lab / ShowCode; Interpreter | [ ] | [ ] | [ ] |

## Tests, dimension reduction, regularization, and summaries

| Analysis / export case | Export path and languages | Syntax | Runs | Matches |
| --- | --- | :---: | :---: | :---: |
| One-way ANOVA | Statistical Tests Lab; Interpreter | [ ] | [ ] | [ ] |
| Two-way ANOVA with interaction | Statistical Tests Lab; Interpreter | [ ] | [ ] | [ ] |
| Independent two-group t-test | Statistical Tests Lab; Interpreter | [ ] | [ ] | [ ] |
| Pearson chi-square independence test | Statistical Tests Lab; Interpreter | [ ] | [ ] | [ ] |
| Jarque–Bera / normality test | Statistical Tests Lab | [ ] | [ ] | [ ] |
| Augmented Dickey–Fuller unit-root test | Statistical Tests Lab | [ ] | [ ] | [ ] |
| KPSS stationarity test | Statistical Tests Lab | [ ] | [ ] | [ ] |
| Phillips–Perron unit-root test | Statistical Tests Lab | [ ] | [ ] | [ ] |
| Durbin–Watson autocorrelation test | Statistical Tests Lab | [ ] | [ ] | [ ] |
| Ramsey RESET specification test | Statistical Tests Lab | [ ] | [ ] | [ ] |
| Principal components / PCA | Factor Analysis Lab (R, Stata, Python); Interpreter | [ ] | [ ] | [ ] |
| Ridge regression | Regularization Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| LASSO regression | Regularization Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| Elastic Net regression | Regularization Lab (R, Stata, Python) | [ ] | [ ] | [ ] |
| Descriptive statistics and correlations | Descriptive Statistics Lab (R, Stata, Python) | [ ] | [ ] | [ ] |

## Export coverage gaps to resolve

- [ ] Check whether power-analysis designs (RCT, OLS coefficient, clustered RCT/DiD) need replication scripts; no dedicated R/Stata/Python export was found in the Power Analysis module during the initial inventory.
- [ ] Check whether Johansen cointegration, Engle–Granger cointegration, and the other Advanced Time Series tests need replication scripts; the module currently exposes VAR and GARCH code panels.
- [ ] Confirm whether every model-history export should include Python; the current generic `ReplicationCodeTab` exposes R and Stata only.
- [ ] Ensure Live Interpreter only offers estimators that its local engine can actually run; some visible choices currently produce an unsupported-estimator message.

## Reference datasets and comparison record

For each estimator, use a small, documented dataset with fixed variable definitions and coding. Record the app result and each software result, including package/version, sample size after missing-value handling, options, and tolerance used for numeric comparison. Keep separate records when the software implementations use different estimators or inference corrections; do not label those as exact matches.

## Shared reference-fixture set already in this repository

A single CSV is not suitable for every method: panel estimators need unit/time identifiers, time-series models need ordered observations, survival models need duration/censoring fields, and categorical models need correctly coded outcomes. Use this shared fixture set as the common test bundle instead:

| Analysis family | Reference dataset(s) | Existing validation location |
| --- | --- | --- |
| OLS and HC robust SEs | `longley.csv` | `src/lib/econometrics/__tests__/golden.test.ts`; `r_verification/01_ols_longley.R` |
| Panel FE/RE and clustered SEs | `grunfeld.csv` | `golden.test.ts`; `r_verification/02_panel_fe_re.R`; `backend/tests/test_gmm.py` |
| Binary Logit and Probit | `mroz.csv` | `golden.test.ts` |
| Ordered Logit and Pearson Chi-square | `ordered_logit_reference.csv`, `chi_square_reference.csv` | `verification/manual-live-tests/README.md`; `chi-square-ordinal.test.ts` |
| Quantile regression | `engel.csv` | `golden.test.ts`; `r_verification/07_quantile_regression.R` |
| Difference-in-Differences and matching | `did_synthetic.csv`, `psm_series.csv` | `golden.test.ts`; `r_verification/06_did_and_matching.R` |
| IV / 2SLS | `mroz_iv.csv` | `r_verification/10_iv_2sls.R`; estimator tests in `ols.test.ts` |
| Poisson and Negative Binomial | `poisson_series.csv`, `negbin_series.csv` | `r_verification/03_poisson_negbin.R`; `count.test.ts` and `recovery.test.ts` |
| Ridge, LASSO, Elastic Net | `penalized_series.csv` | `penalized.test.ts`; `r_verification/04_ridge_lasso_elasticnet.R` |
| ARIMA, unit-root tests, VAR, GARCH | `arima_series.csv`, `kpss_pp_series.csv`, `var_series.csv`, `garch_series.csv` | `backend/tests/test_arima.py`, `test_unit_root.py`, `test_johansen.py`, `test_garch.py`; `r_verification/05_arima_unitroot_var_garch.R` |
| Difference/System GMM | `grunfeld.csv`, `abdata.csv` | `backend/tests/test_gmm.py`, `test_gmm_system.py` |
| Synthetic control and staggered DiD | `synthetic_control_panel.csv`, `staggered_did_panel.csv` | backend tests; `r_verification/08_synthetic_control.R`, `09_staggered_did.R` |
| Cox survival and fuzzy RD | Deterministic data are constructed inside the backend tests | `backend/tests/test_cox.py`, `test_rdd_fuzzy.py` |

## Test run record

Run in this repository on 2026-12-17:

- `python -m pytest backend/tests -q`: **47 passed**. This checks the Python backend against reference implementations/known fixtures; it does not execute scripts copied from the UI.
- `npm test -- --runInBand`: **20 suites passed, 263 tests passed, 1 skipped**. This checks app estimator logic and reference fixtures; it does not certify exported scripts in R/Python.
- OLS AIC/BIC now use the full Gaussian likelihood and count the residual variance, matching base R `AIC(lm)`. A regression test checks both OLS Lab and generic OLS paths against Longley reference values. Stata `estat ic` after `regress` and statsmodels OLS use a coefficient-only parameter count by default, so their defaults differ by 2 for AIC and `log(N)` for BIC; compare using an explicitly shared parameter-count convention.
- R 4.6.1 is available. After pointing `Rscript` to the same user library used by RStudio, all 10 scripts in `r_verification/` completed without runtime errors: OLS, panel FE/RE, Poisson/Negative Binomial, Ridge/LASSO/Elastic Net, ARIMA/KPSS/Phillips–Perron/VAR/GARCH, DiD/propensity matching, quantile regression, synthetic control, staggered DiD, and IV/2SLS. Package-version and locale warnings appeared but did not stop execution.
- Additional R runs: the `wage1` OLS/HC1 script ran in RStudio (526 rows; AIC 2777.423; BIC 2790.219); manual reference fixtures for Ordered Logit and Pearson Chi-square reproduced their documented R results; Mroz Logit/Probit, one/two-way ANOVA, t-test, chi-square, Durbin–Watson, RESET, PCA, ADF, Johansen trace, and KM/Cox examples all executed. These were direct R analysis checks, not captured UI exports or full app-result parity checks.
- R packages `MatchIt`, `sampleSelection`, and `pwr` are not installed in the current R user library, so exports that depend on them remain untested here.
- Those 10 are verification scripts, not every script copied from the app's UI. Their successful execution alone does not mark any export row above as **Runs** or **Matches**; those rows still require capturing and executing the actual generated export.
- Exported-script verification remains open in the checklist above. To complete it, capture the actual generated R/Python code for each row, run it against the listed fixture, and compare outputs to the app using the same options and sample rules.
