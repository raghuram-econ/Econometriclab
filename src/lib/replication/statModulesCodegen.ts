import {
  buildReplicationDataPrep,
  CanonicalAnalysisSpec,
  extractMissingCodes,
  formatRFormulaVar,
  quoteReplicationValue,
} from './analysisSpec';
import type { ReplicationLanguage } from './codeAudit';

export type StatModuleEstimator =
  | 'ridge'
  | 'lasso'
  | 'elasticnet'
  | 'kaplan_meier'
  | 'survival_cox'
  | 'pca'
  | 'jarque_bera'
  | 'durbin_watson'
  | 'ramsey_reset'
  | 'anova'
  | 'two_way_anova'
  | 'chi_square';

function resolveEstimator(raw: string): StatModuleEstimator {
  const key = raw.trim().toLowerCase();
  const map: Record<string, StatModuleEstimator> = {
    ridge: 'ridge',
    lasso: 'lasso',
    elasticnet: 'elasticnet',
    elastic_net: 'elasticnet',
    kaplan_meier: 'kaplan_meier',
    'kaplan-meier': 'kaplan_meier',
    survival_cox: 'survival_cox',
    cox: 'survival_cox',
    pca: 'pca',
    normality: 'jarque_bera',
    jarque_bera: 'jarque_bera',
    autocorrelation: 'durbin_watson',
    durbin_watson: 'durbin_watson',
    specification: 'ramsey_reset',
    ramsey_reset: 'ramsey_reset',
    reset: 'ramsey_reset',
    anova: 'anova',
    one_way_anova: 'anova',
    two_way_anova: 'two_way_anova',
    chi_square: 'chi_square',
    'chi-square': 'chi_square',
  };
  const resolved = map[key];
  if (!resolved) {
    throw new Error(`Unsupported statistical/ML estimator "${raw}".`);
  }
  return resolved;
}

function readStr(opts: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const k of keys) {
    const v = opts[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return fallback;
}

function readStrArr(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map(v => String(v).trim()).filter(Boolean) : [];
}

function readNum(opts: Record<string, unknown>, keys: string[], fallback: number): number {
  for (const k of keys) {
    const v = opts[k];
    if (v !== undefined && v !== null && v !== '') {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
  }
  return fallback;
}

function uniq(vars: string[]): string[] {
  return [...new Set(vars.map(v => v.trim()).filter(Boolean))];
}

function pyPrep(
  spec: CanonicalAnalysisSpec,
  vars: string[],
  includeLoader: boolean,
  headers: string[],
  imports: string[] = [],
): string {
  const path = quoteReplicationValue(spec.dataset.path || 'dataset.csv');
  const missing = extractMissingCodes(spec.options);
  const cols = uniq(vars).map(v => `"${quoteReplicationValue(v)}"`).join(', ');
  const h = includeLoader && headers.length ? `${headers.join('\n')}\n` : '';
  const imp = uniq(['import numpy as np', 'import pandas as pd', ...imports]).join('\n');
  const mv = missing.length ? `df.replace([${missing.join(', ')}], np.nan, inplace=True)\n` : '';
  const loader = includeLoader ? `${h}${imp}\ndf = pd.read_csv("${path}")\n${mv}` : '';
  return `${loader}model_vars = [${cols}]\nanalysis_df = df[model_vars].dropna().copy()`;
}

function buildRegularizationCode(
  estimator: 'ridge' | 'lasso' | 'elasticnet',
  spec: CanonicalAnalysisSpec,
  lang: ReplicationLanguage,
  modelName: string,
  includeLoader: boolean,
): string {
  const y = spec.outcome;
  const xs = spec.predictors;
  if (!y || xs.length === 0) throw new Error('Regularization export requires an outcome and at least one predictor.');
  const lambda = readNum(spec.options, ['lambda'], 0.1);
  const alpha = estimator === 'ridge' ? 0 : estimator === 'lasso' ? 1 : readNum(spec.options, ['alpha'], 0.5);
  const modelVars = uniq([y, ...xs]);

  if (lang === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeLoader, [
      `# ${estimator.toUpperCase()} regression replication script`,
      '# Requires glmnet. Install once if needed: install.packages("glmnet")',
      ...(estimator === 'ridge'
        ? ['# Note: app Ridge minimizes RSS + lambda*||beta||^2 (no 1/n); glmnet divides by 2n, so pass lambda / nrow(analysis_df).']
        : ['# Note: app LASSO/Elastic Net standardize X internally, matching standardize = TRUE.']),
    ]);
    const rCols = xs.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    if (estimator === 'ridge') {
      return `${prep}

library(glmnet)
X <- as.matrix(analysis_df[, c(${rCols}), drop = FALSE])
y <- analysis_df[["${quoteReplicationValue(y)}"]]
${modelName} <- glmnet(X, y, alpha = 0, lambda = ${lambda} / nrow(analysis_df), standardize = FALSE)
print(coef(${modelName}))

# Exact closed-form Ridge solution (matches app formula directly):
X_int <- cbind(1, X)
beta_exact <- solve(crossprod(X_int) + ${lambda} * diag(c(0, rep(1, ncol(X)))), crossprod(X_int, y))
print(beta_exact)`;
    }
    return `${prep}

library(glmnet)
X <- as.matrix(analysis_df[, c(${rCols}), drop = FALSE])
y <- analysis_df[["${quoteReplicationValue(y)}"]]
${modelName} <- glmnet(X, y, alpha = ${alpha}, lambda = ${lambda}, standardize = TRUE)
print(coef(${modelName}))`;
  }

  if (lang === 'python') {
    const imp = estimator === 'ridge'
      ? ['from sklearn.linear_model import Ridge']
      : [
          `from sklearn.linear_model import ${estimator === 'lasso' ? 'Lasso' : 'ElasticNet'}`,
          'from sklearn.preprocessing import StandardScaler',
        ];
    const prep = pyPrep(spec, modelVars, includeLoader, [
      `# ${estimator.toUpperCase()} regression replication script`,
      '# Requires scikit-learn (pip install scikit-learn).',
    ], imp);
    const pyCols = xs.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    if (estimator === 'ridge') {
      return `${prep}
X = analysis_df[[${pyCols}]]
y = analysis_df["${quoteReplicationValue(y)}"]
${modelName} = Ridge(alpha=${lambda}).fit(X, y)
print("Intercept:", ${modelName}.intercept_)
print(pd.Series(${modelName}.coef_, index=X.columns))`;
    }
    const cls = estimator === 'lasso'
      ? `Lasso(alpha=${lambda}, max_iter=100000)`
      : `ElasticNet(alpha=${lambda}, l1_ratio=${alpha}, max_iter=100000)`;
    return `${prep}
X = analysis_df[[${pyCols}]]
y = analysis_df["${quoteReplicationValue(y)}"]
scaler = StandardScaler()
X_std = scaler.fit_transform(X)
${modelName} = ${cls}.fit(X_std, y)
coef_orig = ${modelName}.coef_ / scaler.scale_
intercept_orig = ${modelName}.intercept_ - float(np.dot(coef_orig, scaler.mean_))
print("Intercept:", intercept_orig)
print(pd.Series(coef_orig, index=X.columns))`;
  }

  const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeLoader, [
    `* ${estimator.toUpperCase()} regression replication script`,
    `* Note: Stata selects lambda via CV; its optimal lambda may differ from app lambda = ${lambda}.`,
  ]);
  const cmd = estimator === 'lasso'
    ? `lasso linear ${y} ${xs.join(' ')}, selection(cv)`
    : `elasticnet linear ${y} ${xs.join(' ')}, alpha(${alpha}) selection(cv)`;
  return `${prep}\n${cmd}`;
}

function buildSurvivalCode(
  estimator: 'kaplan_meier' | 'survival_cox',
  spec: CanonicalAnalysisSpec,
  lang: ReplicationLanguage,
  modelName: string,
  includeLoader: boolean,
): string {
  const timeVar = readStr(spec.options, ['timeVar'], spec.outcome || 'time');
  const eventVar = readStr(spec.options, ['eventVar', 'timeId'], spec.predictors[0] || 'event');
  const groupVar = readStr(spec.options, ['groupVar']);
  const hasGroup = groupVar && groupVar !== 'None';
  const covars = readStrArr(spec.options.covariates).length
    ? readStrArr(spec.options.covariates)
    : spec.predictors.filter(v => v !== eventVar);

  if (estimator === 'kaplan_meier') {
    const vars = uniq([timeVar, eventVar, ...(hasGroup ? [groupVar] : [])]);
    if (lang === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', vars, includeLoader, [
        '# Kaplan-Meier survival curve replication script',
        '# Requires survival. Install once if needed: install.packages("survival")',
      ]);
      const rhs = hasGroup ? formatRFormulaVar(groupVar) : '1';
      return `${prep}

library(survival)
${modelName} <- survfit(Surv(${formatRFormulaVar(timeVar)}, ${formatRFormulaVar(eventVar)}) ~ ${rhs}, data = analysis_df)
print(${modelName})
print(summary(${modelName})$table)`;
    }
    if (lang === 'python') {
      const prep = pyPrep(spec, vars, includeLoader, [
        '# Kaplan-Meier survival curve replication script',
        '# Requires lifelines (pip install lifelines).',
      ], ['from lifelines import KaplanMeierFitter']);
      const body = hasGroup
        ? `for label, grp in analysis_df.groupby("${quoteReplicationValue(groupVar)}"):\n    ${modelName}.fit(grp["${quoteReplicationValue(timeVar)}"], event_observed=grp["${quoteReplicationValue(eventVar)}"], label=str(label))\n    print(label, "median survival:", ${modelName}.median_survival_time_)`
        : `${modelName}.fit(analysis_df["${quoteReplicationValue(timeVar)}"], event_observed=analysis_df["${quoteReplicationValue(eventVar)}"], label="All")\nprint("Median survival:", ${modelName}.median_survival_time_)\nprint(${modelName}.survival_function_)`;
      return `${prep}\n${modelName} = KaplanMeierFitter()\n${body}`;
    }
    const prep = buildReplicationDataPrep(spec, 'stata', vars, includeLoader, [
      '* Kaplan-Meier survival curve replication script',
    ]);
    const byOpt = hasGroup ? `, by(${groupVar})` : '';
    return `${prep}\nstset ${timeVar}, failure(${eventVar})\nsts list${byOpt}\nsts graph${byOpt}`;
  }

  const vars = uniq([timeVar, eventVar, ...covars]);
  if (lang === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', vars, includeLoader, [
      '# Cox Proportional Hazards replication script',
      '# Requires survival. Default ties = "efron" matches lifelines.',
    ]);
    const rhs = covars.map(formatRFormulaVar).join(' + ') || '1';
    return `${prep}

library(survival)
${modelName} <- coxph(Surv(${formatRFormulaVar(timeVar)}, ${formatRFormulaVar(eventVar)}) ~ ${rhs}, data = analysis_df, ties = "efron")
print(summary(${modelName}))`;
  }
  if (lang === 'python') {
    const prep = pyPrep(spec, vars, includeLoader, [
      '# Cox Proportional Hazards replication script',
      '# Requires lifelines (pip install lifelines).',
    ], ['from lifelines import CoxPHFitter']);
    return `${prep}
${modelName} = CoxPHFitter()
${modelName}.fit(analysis_df, duration_col="${quoteReplicationValue(timeVar)}", event_col="${quoteReplicationValue(eventVar)}")
${modelName}.print_summary()`;
  }
  const prep = buildReplicationDataPrep(spec, 'stata', vars, includeLoader, [
    '* Cox Proportional Hazards replication script',
    '* efron ties matches R coxph and Python lifelines defaults.',
  ]);
  return `${prep}\nstset ${timeVar}, failure(${eventVar})\nstcox ${covars.join(' ')}, efron`;
}

function buildPcaCode(
  spec: CanonicalAnalysisSpec,
  lang: ReplicationLanguage,
  modelName: string,
  includeLoader: boolean,
): string {
  const optVars = readStrArr(spec.options.variables);
  const vars = uniq(optVars.length ? optVars : [spec.outcome, ...spec.predictors]);
  if (vars.length < 2) throw new Error('PCA export requires at least two numeric variables.');

  if (lang === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', vars, includeLoader, [
      '# Principal Component Analysis (correlation matrix) replication script',
      '# Prints eigenvalues, variance explained, and factor loadings (eigenvector * sqrt(eigenvalue)).',
    ]);
    return `${prep}
R_mat <- cor(analysis_df, use = "complete.obs")
${modelName} <- eigen(R_mat)
ord <- order(${modelName}$values, decreasing = TRUE)
values <- ${modelName}$values[ord]
vectors <- ${modelName}$vectors[, ord, drop = FALSE]
loadings <- vectors %*% diag(sqrt(pmax(values, 0)))
colnames(loadings) <- paste0("PC", seq_along(values))
rownames(loadings) <- colnames(analysis_df)
cat("Eigenvalues:\\n"); print(values)
cat("Cumulative proportion (%):\\n"); print(100 * cumsum(values) / sum(values))
cat("Factor loadings (cor with PCs):\\n"); print(loadings)`;
  }

  if (lang === 'python') {
    const prep = pyPrep(spec, vars, includeLoader, [
      '# Principal Component Analysis (correlation matrix) replication script',
      '# Prints eigenvalues, variance explained, and factor loadings (eigenvector * sqrt(eigenvalue)).',
    ]);
    return `${prep}
R_mat = analysis_df.corr().to_numpy()
values, vectors = np.linalg.eigh(R_mat)
order = np.argsort(values)[::-1]
values = values[order]
vectors = vectors[:, order]
loadings = pd.DataFrame(vectors * np.sqrt(np.maximum(values, 0)), index=analysis_df.columns, columns=[f"PC{i+1}" for i in range(len(values))])
print("Eigenvalues:", values)
print("Cumulative proportion (%):", 100 * np.cumsum(values) / values.sum())
print("Factor loadings (cor with PCs):\\n", loadings)`;
  }

  const prep = buildReplicationDataPrep(spec, 'stata', vars, includeLoader, [
    '* Principal Component Analysis (correlation matrix) replication script',
  ]);
  return `${prep}\npca ${vars.join(' ')}, correlation\nscreeplot`;
}

function buildDiagnosticOrStatCode(
  estimator: 'jarque_bera' | 'durbin_watson' | 'ramsey_reset' | 'anova' | 'two_way_anova' | 'chi_square',
  spec: CanonicalAnalysisSpec,
  lang: ReplicationLanguage,
  modelName: string,
  includeLoader: boolean,
): string {
  const y = spec.outcome;
  const x = spec.predictors[0] || '';

  if (estimator === 'jarque_bera') {
    if (lang === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', [y], includeLoader, [
        '# Jarque-Bera normality test replication script',
        '# Requires tseries. Install once if needed: install.packages("tseries")',
      ]);
      return `${prep}\nlibrary(tseries)\n${modelName} <- jarque.bera.test(analysis_df[["${quoteReplicationValue(y)}"]])\nprint(${modelName})`;
    }
    if (lang === 'python') {
      const prep = pyPrep(spec, [y], includeLoader, [
        '# Jarque-Bera normality test replication script',
      ], ['from scipy.stats import jarque_bera']);
      return `${prep}\n${modelName} = jarque_bera(analysis_df["${quoteReplicationValue(y)}"])\nprint(${modelName})`;
    }
    const prep = buildReplicationDataPrep(spec, 'stata', [y], includeLoader, [
      '* Normality test (Stata sktest is the related skewness/kurtosis test).',
    ]);
    return `${prep}\nsktest ${y}`;
  }

  if (estimator === 'durbin_watson') {
    const vars = uniq([y, ...(x ? [x] : [])]);
    if (lang === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', vars, includeLoader, [
        '# Durbin-Watson autocorrelation test replication script',
        '# App runs DW on mean-demeaned series directly; script shows both demeaned DW and OLS-residual DW.',
      ]);
      const olsLine = x
        ? `library(lmtest)\n${modelName} <- lm(${formatRFormulaVar(y)} ~ ${formatRFormulaVar(x)}, data = analysis_df)\nprint(dwtest(${modelName}))`
        : '';
      return `${prep}\ne <- analysis_df[["${quoteReplicationValue(y)}"]] - mean(analysis_df[["${quoteReplicationValue(y)}"]])\ndw_series <- sum(diff(e)^2) / sum(e^2)\ncat(sprintf("Demeaned-series DW = %.6f\\n", dw_series))${olsLine ? `\n${olsLine}` : ''}`;
    }
    if (lang === 'python') {
      const prep = pyPrep(spec, vars, includeLoader, [
        '# Durbin-Watson autocorrelation test replication script',
      ], ['from statsmodels.stats.stattools import durbin_watson', ...(x ? ['import statsmodels.api as sm'] : [])]);
      const olsLine = x
        ? `\n${modelName} = sm.OLS(analysis_df["${quoteReplicationValue(y)}"], sm.add_constant(analysis_df[["${quoteReplicationValue(x)}"]])).fit()\nprint("OLS-residual DW:", durbin_watson(${modelName}.resid))`
        : '';
      return `${prep}\ne = analysis_df["${quoteReplicationValue(y)}"] - analysis_df["${quoteReplicationValue(y)}"].mean()\nprint("Demeaned-series DW:", durbin_watson(e))${olsLine}`;
    }
    const prep = buildReplicationDataPrep(spec, 'stata', vars, includeLoader, [
      '* Durbin-Watson autocorrelation test replication script',
    ]);
    return x
      ? `${prep}\nregress ${y} ${x}\nestat dwatson`
      : `${prep}\ngen long _t = _n\ntsset _t\nregress ${y}\nestat dwatson`;
  }

  if (estimator === 'ramsey_reset') {
    const vars = uniq([y, x]);
    if (lang === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', vars, includeLoader, [
        '# Ramsey RESET specification test replication script (powers 2 and 3 of fitted values)',
        '# Requires lmtest. Install once if needed: install.packages("lmtest")',
      ]);
      return `${prep}\nlibrary(lmtest)\n${modelName} <- lm(${formatRFormulaVar(y)} ~ ${formatRFormulaVar(x)}, data = analysis_df)\nprint(resettest(${modelName}, power = 2:3, type = "fitted"))`;
    }
    if (lang === 'python') {
      const prep = pyPrep(spec, vars, includeLoader, [
        '# Ramsey RESET specification test replication script (powers 2 and 3 of fitted values)',
      ], ['import statsmodels.api as sm', 'from statsmodels.stats.diagnostic import linear_reset']);
      return `${prep}\n${modelName} = sm.OLS(analysis_df["${quoteReplicationValue(y)}"], sm.add_constant(analysis_df[["${quoteReplicationValue(x)}"]], has_constant="add")).fit()\nprint(linear_reset(${modelName}, power=3, use_f=True))`;
    }
    const prep = buildReplicationDataPrep(spec, 'stata', vars, includeLoader, [
      '* Ramsey RESET specification test replication script',
    ]);
    return `${prep}\nregress ${y} ${x}\nestat ovtest`;
  }

  if (estimator === 'anova') {
    const factor = readStr(spec.options, ['factor', 'groupVar'], x || 'group');
    const vars = uniq([y, factor]);
    if (lang === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', vars, includeLoader, [
        '# One-way ANOVA replication script',
      ]);
      return `${prep}\nanalysis_df[["${quoteReplicationValue(factor)}"]] <- as.factor(analysis_df[["${quoteReplicationValue(factor)}"]])\n${modelName} <- aov(${formatRFormulaVar(y)} ~ ${formatRFormulaVar(factor)}, data = analysis_df)\nprint(summary(${modelName}))`;
    }
    if (lang === 'python') {
      const prep = pyPrep(spec, vars, includeLoader, [
        '# One-way ANOVA replication script',
      ], ['from scipy import stats']);
      return `${prep}\ngroups = [g["${quoteReplicationValue(y)}"].to_numpy() for _, g in analysis_df.groupby("${quoteReplicationValue(factor)}")]\n${modelName} = stats.f_oneway(*groups)\nprint(${modelName})`;
    }
    const prep = buildReplicationDataPrep(spec, 'stata', vars, includeLoader, [
      '* One-way ANOVA replication script',
    ]);
    return `${prep}\noneway ${y} ${factor}, tabulate`;
  }

  if (estimator === 'two_way_anova') {
    const factorA = readStr(spec.options, ['factorA'], spec.predictors[0] || 'factor_a');
    const factorB = readStr(spec.options, ['factorB'], spec.predictors[1] || 'factor_b');
    const vars = uniq([y, factorA, factorB]);
    if (lang === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', vars, includeLoader, [
        '# Two-way ANOVA (Type II sums of squares) replication script',
        '# Requires car. Install once if needed: install.packages("car")',
      ]);
      return `${prep}\nanalysis_df[["${quoteReplicationValue(factorA)}"]] <- as.factor(analysis_df[["${quoteReplicationValue(factorA)}"]])\nanalysis_df[["${quoteReplicationValue(factorB)}"]] <- as.factor(analysis_df[["${quoteReplicationValue(factorB)}"]])\nlibrary(car)\n${modelName} <- lm(${formatRFormulaVar(y)} ~ ${formatRFormulaVar(factorA)} * ${formatRFormulaVar(factorB)}, data = analysis_df)\nprint(Anova(${modelName}, type = 2))`;
    }
    if (lang === 'python') {
      const prep = pyPrep(spec, vars, includeLoader, [
        '# Two-way ANOVA (Type II sums of squares) replication script',
      ], ['import statsmodels.formula.api as smf', 'from statsmodels.stats.anova import anova_lm']);
      return `${prep}\n${modelName} = smf.ols('Q("${quoteReplicationValue(y)}") ~ C(Q("${quoteReplicationValue(factorA)}")) * C(Q("${quoteReplicationValue(factorB)}"))', data=analysis_df).fit()\nprint(anova_lm(${modelName}, typ=2))`;
    }
    const prep = buildReplicationDataPrep(spec, 'stata', vars, includeLoader, [
      '* Two-way ANOVA with interaction replication script',
    ]);
    return `${prep}\nanova ${y} ${factorA}##${factorB}`;
  }

  // chi_square
  const rowVar = readStr(spec.options, ['rowVariable', 'rowVar'], y || 'row_var');
  const colVar = readStr(spec.options, ['columnVariable', 'colVar'], x || 'col_var');
  const vars = uniq([rowVar, colVar]);
  if (lang === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', vars, includeLoader, [
      '# Pearson Chi-square test of independence replication script',
    ]);
    return `${prep}\ntbl <- table(analysis_df[["${quoteReplicationValue(rowVar)}"]], analysis_df[["${quoteReplicationValue(colVar)}"]])\n${modelName} <- chisq.test(tbl, correct = FALSE)\nprint(tbl)\nprint(${modelName})`;
  }
  if (lang === 'python') {
    const prep = pyPrep(spec, vars, includeLoader, [
      '# Pearson Chi-square test of independence replication script',
    ], ['from scipy.stats import chi2_contingency']);
    return `${prep}\ntbl = pd.crosstab(analysis_df["${quoteReplicationValue(rowVar)}"], analysis_df["${quoteReplicationValue(colVar)}"])\n${modelName} = chi2_contingency(tbl, correction=False)\nprint(tbl)\nprint("chi2 =", ${modelName}.statistic, "p =", ${modelName}.pvalue, "dof =", ${modelName}.dof)`;
  }
  const prep = buildReplicationDataPrep(spec, 'stata', vars, includeLoader, [
    '* Pearson Chi-square test of independence replication script',
  ]);
  return `${prep}\ntabulate ${rowVar} ${colVar}, chi2 expected`;
}

export function generateStatModuleReplicationCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName = 'stat_model',
  includeDataLoader = true,
): string {
  const estimator = resolveEstimator(spec.estimator);
  if (estimator === 'ridge' || estimator === 'lasso' || estimator === 'elasticnet') {
    return buildRegularizationCode(estimator, spec, language, modelName, includeDataLoader);
  }
  if (estimator === 'kaplan_meier' || estimator === 'survival_cox') {
    return buildSurvivalCode(estimator, spec, language, modelName, includeDataLoader);
  }
  if (estimator === 'pca') {
    return buildPcaCode(spec, language, modelName, includeDataLoader);
  }
  return buildDiagnosticOrStatCode(estimator, spec, language, modelName, includeDataLoader);
}
