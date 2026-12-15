# Econometrics Lab manual reference tests

These two small CSV files are reproducible software checks. They are synthetic benchmark data, not student or research observations.

## 1. Ordered Logit

1. Upload `ordered_logit_reference.csv` to Econometrics Lab.
2. Open **Limited Dependent** and choose **Ordered Logit**.
3. Set outcome to `y`, predictor to `x`, then run the model.
4. Compare the app output to the reference values below (allow small rounding differences).

| Statistic | Reference |
|---|---:|
| Observations | 600 |
| x coefficient | 0.80408 |
| Std. error | 0.05777 |
| z statistic | 13.9177 |
| Odds ratio | 2.23464 |
| Cutpoint 1 | -0.58057 |
| Cutpoint 2 | 0.91220 |
| Log likelihood | -523.11055 |
| LR statistic (df = 1) | 250.42375 |
| McFadden pseudo-R² | 0.19313 |
| AIC | 1052.22110 |
| BIC | 1065.41189 |
| Mean predicted probability for y = 0 | 0.40676 |
| Mean predicted probability for y = 1 | 0.25337 |
| Mean predicted probability for y = 2 | 0.33987 |

Reference: Python `statsmodels.miscmodels.ordinal_model.OrderedModel`, logit distribution, BFGS, no explicit intercept. The cutpoints are shown on the original `x` scale.

## 2. Pearson Chi-square independence test

1. Upload `chi_square_reference.csv`.
2. Open **Stats Interpreter**, choose **Chi-square**, set row variable to `group` and column variable to `outcome`, then run it.
3. The observed table should be `[[10, 20], [20, 10], [5, 25]]`.

| Statistic | Reference |
|---|---:|
| N | 90 |
| Pearson χ² | 16.36364 |
| Degrees of freedom | 2 |
| p-value | 0.00027969 |
| Minimum expected count | 11.66667 |
| Cramér's V | 0.42640 |

Reference: `scipy.stats.chi2_contingency` with continuity correction disabled. This is Pearson's independence test, not Fisher's exact test.

## Reading small differences

Rounding in the app or reference software can change the last displayed digits. Large differences in coefficients, standard errors, cutpoints, test statistics, or information criteria mean the run needs investigation. For the Ordered Logit test, confirm that `y` remains an ordered three-level outcome (`0`, `1`, `2`) and that `x` is numeric.
