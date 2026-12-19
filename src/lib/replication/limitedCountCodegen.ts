import {
  buildReplicationDataPrep,
  CanonicalAnalysisSpec,
  extractMissingCodes,
  formatRFormulaVar,
  quoteReplicationValue,
} from './analysisSpec';
import type { ReplicationLanguage } from './codeAudit';

export type LimitedCountEstimator =
  | 'logit'
  | 'probit'
  | 'ordered'
  | 'tobit'
  | 'poisson'
  | 'negbin'
  | 'heckman';

function resolveEstimator(raw: string): LimitedCountEstimator {
  const key = raw.trim().toLowerCase();
  if (key === 'logit' || key === 'probit' || key === 'ordered' || key === 'tobit' || key === 'poisson' || key === 'negbin' || key === 'heckman') {
    return key;
  }
  throw new Error(`Unsupported limited-dependent or count estimator "${raw}".`);
}

function readStringArray(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.map(v => String(v).trim()).filter(Boolean)
    : [];
}

function resolveCutoff(spec: CanonicalAnalysisSpec): number {
  const raw = spec.options.cutoff;
  if (raw === undefined || raw === null || raw === '') return 0;
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new Error('Tobit cutoff must be a finite number.');
  }
  return num;
}

function buildInferenceCodeR(spec: CanonicalAnalysisSpec, modelName: string): string {
  const cluster = spec.inference.cluster;
  const seType = (spec.inference.correction || 'HC1').toUpperCase();
  if (spec.inference.mode === 'clustered' && cluster) {
    return `\nlibrary(sandwich)\nlibrary(lmtest)\nprint(coeftest(${modelName}, vcov = vcovCL(${modelName}, cluster = analysis_df[["${quoteReplicationValue(cluster)}"]])))`;
  }
  if (spec.inference.mode === 'robust') {
    return `\nlibrary(sandwich)\nlibrary(lmtest)\nprint(coeftest(${modelName}, vcov = vcovHC(${modelName}, type = "${seType}")))`;
  }
  return '';
}

function buildPythonFitArgs(spec: CanonicalAnalysisSpec, includeDispFalse: boolean): string {
  const args: string[] = [];
  if (includeDispFalse) args.push('disp=False');
  const cluster = spec.inference.cluster;
  const seType = (spec.inference.correction || 'HC1').toUpperCase();
  if (spec.inference.mode === 'clustered' && cluster) {
    args.push(`cov_type="cluster"`);
    args.push(`cov_kwds={"groups": analysis_df["${quoteReplicationValue(cluster)}"]}`);
  } else if (spec.inference.mode === 'robust') {
    args.push(`cov_type="${seType}"`);
  }
  return args.join(', ');
}

function buildStataVceOption(spec: CanonicalAnalysisSpec): string {
  const cluster = spec.inference.cluster;
  const seType = (spec.inference.correction || 'HC1').toUpperCase();
  if (spec.inference.mode === 'clustered' && cluster) {
    return `, vce(cluster ${cluster})`;
  }
  if (spec.inference.mode === 'robust') {
    if (seType === 'HC2' || seType === 'HC3') {
      return `, vce(${seType.toLowerCase()})`;
    }
    return ', vce(robust)';
  }
  return '';
}

function generateHeckmanCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName: string,
  includeDataLoader: boolean,
): string {
  const y = spec.outcome;
  if (!y) throw new Error('Heckman export needs a continuous outcome variable.');

  const selection = typeof spec.options.selection === 'string' && spec.options.selection.trim()
    ? spec.options.selection.trim()
    : '';
  if (!selection) {
    throw new Error('Heckman export needs a binary selection indicator (options.selection).');
  }

  const outcomeCovariates = readStringArray(spec.options.outcomeCovariates);
  const outcomeX = outcomeCovariates.length > 0 ? outcomeCovariates : spec.predictors;
  if (outcomeX.length === 0) {
    throw new Error('Heckman export needs at least one outcome covariate.');
  }
  const exclusions = readStringArray(spec.options.exclusions).filter(v => v !== selection);
  const selectionX = [...new Set([...outcomeX, ...exclusions])];
  const selectionVars = [...new Set([selection, ...selectionX])];
  const datasetPath = quoteReplicationValue(spec.dataset.path || 'dataset.csv');
  const missingCodes = extractMissingCodes(spec.options);

  if (language === 'r') {
    const header = includeDataLoader
      ? `# Heckman two-step selection replication script generated from the canonical analysis specification\n# Uses sampleSelection if installed, otherwise falls back to exact base-R two-step Probit + IMR + OLS.\ndf <- read.csv("${datasetPath}", check.names = FALSE)\n${missingCodes.length ? `df[] <- lapply(df, function(column) { if (is.numeric(column)) column[column %in% c(${missingCodes.join(', ')})] <- NA; column })\n` : ''}`
      : '';
    const selCols = selectionVars.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    const selFormula = `selected_flag ~ ${selectionX.map(formatRFormulaVar).join(' + ')}`;
    const outFormula = `${formatRFormulaVar(y)} ~ ${outcomeX.map(formatRFormulaVar).join(' + ')}`;
    const outFormulaWithImr = `${outFormula} + inverse_mills`;
    const outCols = Array.from(new Set([y, ...outcomeX])).map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    return `${header}# Stage 1 filter only on selection variables so unselected rows (selection == 0 with missing outcome) are preserved.\nsel_vars <- c(${selCols})\nselection_df <- df[complete.cases(df[, sel_vars, drop = FALSE]), , drop = FALSE]\nselection_df$selected_flag <- as.numeric(selection_df[["${quoteReplicationValue(selection)}"]]) == 1\n\nif (requireNamespace("sampleSelection", quietly = TRUE)) {\n  library(sampleSelection)\n  ${modelName} <- heckit(selection = ${selFormula}, outcome = ${outFormula}, data = selection_df, method = "2step")\n  print(summary(${modelName}))\n  cat(sprintf("Total selection N = %d; Selected N = %d\\n", nrow(selection_df), sum(selection_df$selected_flag)))\n} else {\n  message("sampleSelection not installed; running equivalent base-R two-step Heckman.")\n  probit_fit <- glm(${selFormula}, data = selection_df, family = binomial(link = "probit"))\n  selection_df$linear_index <- predict(probit_fit, type = "link")\n  selection_df$inverse_mills <- dnorm(selection_df$linear_index) / pmax(pnorm(selection_df$linear_index), 1e-12)\n  out_vars <- c(${outCols})\n  observed_df <- selection_df[selection_df$selected_flag & complete.cases(selection_df[, out_vars, drop = FALSE]), , drop = FALSE]\n  ${modelName} <- lm(${outFormulaWithImr}, data = observed_df)\n  cat("=== First-Stage Probit Selection ===\\n")\n  print(summary(probit_fit))\n  cat("=== Second-Stage Outcome + Inverse Mills Ratio ===\\n")\n  print(summary(${modelName}))\n  cat(sprintf("Total selection N = %d; Selected N = %d\\n", nrow(selection_df), nrow(observed_df)))\n}\n`;
  }

  if (language === 'python') {
    const header = includeDataLoader
      ? `# Heckman two-step selection replication script generated from the canonical analysis specification\nimport numpy as np\nimport pandas as pd\nimport statsmodels.api as sm\nfrom scipy.stats import norm\ndf = pd.read_csv("${datasetPath}")\n${missingCodes.length ? `df.replace([${missingCodes.join(', ')}], np.nan, inplace=True)\n` : ''}`
      : '';
    const selCols = selectionVars.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    const selXCols = selectionX.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    const outCols = [...new Set([y, ...outcomeX])].map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    const outXCols = outcomeX.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    return `${header}df = df.replace([np.inf, -np.inf], np.nan)\nselection_cols = [${selCols}]\noutcome_cols = [${outCols}]\n\n# Stage 1: Probit selection equation on complete selection rows (retaining unselected rows where outcome may be NaN).\nselection_df = df.dropna(subset=selection_cols).copy()\nX_sel = sm.add_constant(selection_df[[${selXCols}]], has_constant="add")\nprobit_res = sm.Probit(selection_df["${quoteReplicationValue(selection)}"].astype(int), X_sel).fit(disp=False)\nselection_df["linear_index"] = probit_res.predict(X_sel, linear=True)\nselection_df["inverse_mills"] = norm.pdf(selection_df["linear_index"]) / np.clip(norm.cdf(selection_df["linear_index"]), 1e-12, None)\n\n# Stage 2: Outcome OLS on selected (S == 1) rows augmented with the Inverse Mills Ratio.\nobserved_df = selection_df.loc[selection_df["${quoteReplicationValue(selection)}"].astype(int) == 1].dropna(subset=outcome_cols).copy()\nX_out = sm.add_constant(observed_df[[${outXCols}]], has_constant="add")\nX_out["inverse_mills"] = observed_df["inverse_mills"]\n${modelName} = sm.OLS(observed_df["${quoteReplicationValue(y)}"], X_out).fit()\nprint("=== First-Stage Probit Selection ===")\nprint(probit_res.summary())\nprint("=== Second-Stage Outcome + Inverse Mills Ratio ===")\nprint(${modelName}.summary())\nprint(f"Total selection N = {len(selection_df)}; Selected N = {len(observed_df)}")\nprint("Note: Second-stage OLS SEs are unadjusted; formal two-step inference requires Murphy-Topel SE correction (used by Stata heckman and R heckit).")\n`;
  }

  const header = includeDataLoader
    ? `* Heckman two-step selection replication script generated from the canonical analysis specification\nimport delimited using "${datasetPath}", clear varnames(1) case(preserve)\n${missingCodes.length ? `mvdecode _all, mv(${missingCodes.join(' ')})\n` : ''}`
    : '';
  return `${header}* Filter only on selection equation variables so unselected rows (outcome missing when ${selection} == 0) stay in Stage 1.\nkeep if !missing(${selectionVars.join(', ')})\nheckman ${y} ${outcomeX.join(' ')}, select(${selection} = ${selectionX.join(' ')}) twostep\n`;
}

/** Generate self-contained R, Python, or Stata replication scripts for limited-dependent and count models. */
export function generateLimitedCountReplicationCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName?: string,
  includeDataLoader = true,
): string {
  const estimator = resolveEstimator(spec.estimator);
  if (estimator === 'heckman') {
    return generateHeckmanCode(spec, language, modelName || 'heckman_model', includeDataLoader);
  }

  const y = spec.outcome;
  const xs = spec.predictors;
  if (!y) throw new Error(`${estimator} export needs a dependent variable.`);
  if (xs.length === 0) throw new Error(`${estimator} export needs at least one predictor variable.`);
  if (spec.inference.mode === 'clustered' && !spec.inference.cluster) {
    throw new Error(`Clustered ${estimator} export needs a cluster variable.`);
  }

  const variables = [
    ...new Set([y, ...xs, ...(spec.inference.cluster ? [spec.inference.cluster] : [])].filter(Boolean)),
  ];
  const resolvedName = modelName || `${estimator}_model`;

  if (estimator === 'logit' || estimator === 'probit') {
    const rawBinaryMap = spec.options.binaryMap as { zero?: unknown; one?: unknown } | undefined;
    const hasBinaryMap = rawBinaryMap && typeof rawBinaryMap.zero === 'string' && typeof rawBinaryMap.one === 'string';
    const zeroStr = hasBinaryMap ? quoteReplicationValue(String(rawBinaryMap!.zero)) : '';
    const oneStr = hasBinaryMap ? quoteReplicationValue(String(rawBinaryMap!.one)) : '';

    if (language === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', variables, includeDataLoader, [
        `# ${estimator === 'logit' ? 'Binary Logit' : 'Binary Probit'} replication script generated from the canonical analysis specification`,
        ...(spec.inference.mode !== 'classical'
          ? ['# Robust/clustered SE requires sandwich and lmtest. Install once if needed: install.packages(c("sandwich", "lmtest"))']
          : []),
      ]);
      const binaryRecode = hasBinaryMap
        ? `\nanalysis_df[["${quoteReplicationValue(y)}"]] <- ifelse(trimws(as.character(analysis_df[["${quoteReplicationValue(y)}"]])) == "${oneStr}", 1, ifelse(trimws(as.character(analysis_df[["${quoteReplicationValue(y)}"]])) == "${zeroStr}", 0, NA))\nanalysis_df <- analysis_df[complete.cases(analysis_df), , drop = FALSE]`
        : '';
      const formula = `${formatRFormulaVar(y)} ~ ${xs.map(formatRFormulaVar).join(' + ')}`;
      const nullFormula = `${formatRFormulaVar(y)} ~ 1`;
      const seCode = buildInferenceCodeR(spec, resolvedName);
      const ameFactorExpr = estimator === 'logit'
        ? `p_hat <- predict(${resolvedName}, type = "response")\name_scale <- mean(p_hat * (1 - p_hat))`
        : `eta_hat <- predict(${resolvedName}, type = "link")\name_scale <- mean(dnorm(eta_hat))`;
      return `${prep}${binaryRecode}\n\n${resolvedName} <- glm(${formula}, family = binomial(link = "${estimator}"), data = analysis_df)\nprint(summary(${resolvedName}))\nnull_model <- glm(${nullFormula}, family = binomial(link = "${estimator}"), data = analysis_df)\npseudo_r2 <- 1 - as.numeric(logLik(${resolvedName})) / as.numeric(logLik(null_model))\ncat(sprintf("N = %d\\nAIC = %.6f\\nBIC = %.6f\\nLog-likelihood = %.6f\\nMcFadden Pseudo-R2 = %.6f\\n", nobs(${resolvedName}), AIC(${resolvedName}), BIC(${resolvedName}), as.numeric(logLik(${resolvedName})), pseudo_r2))${seCode}\n\n# Average Marginal Effects (AME) matching statsmodels get_margeff(at = "overall") for continuous regressors\n${ameFactorExpr}\name_effects <- coef(${resolvedName})[-1] * ame_scale\nprint(data.frame(Variable = names(ame_effects), AME = ame_effects))\n`;
    }

    if (language === 'python') {
      const prep = buildReplicationDataPrep(spec, 'python', variables, includeDataLoader, [
        `# ${estimator === 'logit' ? 'Binary Logit' : 'Binary Probit'} replication script generated from the canonical analysis specification`,
      ]);
      const binaryRecode = hasBinaryMap
        ? `\nanalysis_df["${quoteReplicationValue(y)}"] = analysis_df["${quoteReplicationValue(y)}"].astype(str).str.strip().map({"${zeroStr}": 0.0, "${oneStr}": 1.0})\nanalysis_df = analysis_df.dropna().copy()\nY = analysis_df["${quoteReplicationValue(y)}"]\nX = sm.add_constant(analysis_df[[${xs.map(v => `"${quoteReplicationValue(v)}"`).join(', ')}]], has_constant="add")`
        : '';
      const cls = estimator === 'probit' ? 'Probit' : 'Logit';
      const fitArgs = buildPythonFitArgs(spec, true);
      return `${prep}${binaryRecode}\n${resolvedName} = sm.${cls}(Y, X, missing="raise")\nresults = ${resolvedName}.fit(${fitArgs})\nprint(results.summary())\nprint(f"N = {int(results.nobs)}; AIC = {results.aic:.6f}; BIC = {results.bic:.6f}; Log-likelihood = {results.llf:.6f}; McFadden Pseudo-R2 = {results.prsquared:.6f}")\nprint(results.get_margeff(at="overall").summary())\n`;
    }

    const prep = buildReplicationDataPrep(spec, 'stata', variables, includeDataLoader, [
      `* ${estimator === 'logit' ? 'Binary Logit' : 'Binary Probit'} replication script generated from the canonical analysis specification`,
    ]);
    const vceOpt = buildStataVceOption(spec);
    return `${prep}\n${estimator} ${y} ${xs.join(' ')}${vceOpt}\nestat ic\nmargins, dydx(*)\n`;
  }

  if (estimator === 'ordered') {
    const categories = Array.isArray(spec.options.categories)
      ? spec.options.categories.map(v => Number(v)).filter(v => Number.isFinite(v))
      : [];

    if (language === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', variables, includeDataLoader, [
        '# Proportional-odds ordered logit replication script generated from the canonical analysis specification',
        '# Requires ordinal. Install once if needed: install.packages("ordinal")',
      ]);
      const levelsExpr = categories.length > 0
        ? `c(${categories.join(', ')})`
        : `sort(unique(analysis_df[["${quoteReplicationValue(y)}"]]))`;
      const formula = `${formatRFormulaVar(y)} ~ ${xs.map(formatRFormulaVar).join(' + ')}`;
      return `${prep}\n\nlibrary(ordinal)\nanalysis_df[["${quoteReplicationValue(y)}"]] <- ordered(analysis_df[["${quoteReplicationValue(y)}"]], levels = ${levelsExpr})\n${resolvedName} <- clm(${formula}, data = analysis_df, link = "logit")\nprint(summary(${resolvedName}))\ncounts <- table(analysis_df[["${quoteReplicationValue(y)}"]])\nnull_ll <- sum(counts * log(counts / sum(counts)))\npseudo_r2 <- 1 - as.numeric(logLik(${resolvedName})) / null_ll\ncat(sprintf("N = %d\\nAIC = %.6f\\nBIC = %.6f\\nLog-likelihood = %.6f\\nMcFadden Pseudo-R2 = %.6f\\n", nobs(${resolvedName}), AIC(${resolvedName}), BIC(${resolvedName}), as.numeric(logLik(${resolvedName})), pseudo_r2))\n`;
    }

    if (language === 'python') {
      const prep = buildReplicationDataPrep(spec, 'python', variables, includeDataLoader, [
        '# Proportional-odds ordered logit replication script generated from the canonical analysis specification',
      ]);
      const xCols = xs.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
      const catExpr = categories.length > 0
        ? `[${categories.join(', ')}]`
        : `sorted(analysis_df["${quoteReplicationValue(y)}"].unique())`;
      return `${prep}\nfrom statsmodels.miscmodels.ordinal_model import OrderedModel\n# OrderedModel estimates threshold cutpoints directly; do not pass an explicit constant column.\ny_ordered = pd.Categorical(analysis_df["${quoteReplicationValue(y)}"], categories=${catExpr}, ordered=True)\n${resolvedName} = OrderedModel(y_ordered, analysis_df[[${xCols}]], distr="logit")\nresults = ${resolvedName}.fit(method="bfgs", disp=False)\nprint(results.summary())\nprint("Cutpoints (original scale):", results.model.transform_threshold_params(results.params)[1:-1])\nprint(f"N = {int(results.nobs)}; AIC = {results.aic:.6f}; BIC = {results.bic:.6f}; Log-likelihood = {results.llf:.6f}; McFadden Pseudo-R2 = {results.prsquared:.6f}")\n`;
    }

    const prep = buildReplicationDataPrep(spec, 'stata', variables, includeDataLoader, [
      '* Proportional-odds ordered logit replication script generated from the canonical analysis specification',
    ]);
    const vceOpt = buildStataVceOption(spec);
    return `${prep}\nologit ${y} ${xs.join(' ')}${vceOpt}\nestat ic\nmargins, dydx(*)\n`;
  }

  if (estimator === 'tobit') {
    const cutoff = resolveCutoff(spec);

    if (language === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', variables, includeDataLoader, [
        `# Type I Tobit replication script (left-censored at ${cutoff}) generated from the canonical analysis specification`,
        '# Requires AER. Install once if needed: install.packages("AER")',
      ]);
      const formula = `${formatRFormulaVar(y)} ~ ${xs.map(formatRFormulaVar).join(' + ')}`;
      return `${prep}\n\nlibrary(AER)\n${resolvedName} <- tobit(${formula}, left = ${cutoff}, data = analysis_df)\nprint(summary(${resolvedName}))\ncat(sprintf("N = %d\\nAIC = %.6f\\nBIC = %.6f\\nLog-likelihood = %.6f\\n", nobs(${resolvedName}), AIC(${resolvedName}), BIC(${resolvedName}), as.numeric(logLik(${resolvedName}))))\n`;
    }

    if (language === 'python') {
      const prep = buildReplicationDataPrep(spec, 'python', variables, includeDataLoader, [
        `# Type I Tobit replication script (left-censored at ${cutoff}) generated from the canonical analysis specification`,
        '# statsmodels has no built-in Tobit estimator; fitting left-censored normal MLE via scipy.optimize.minimize.',
      ]);
      return `${prep}\nfrom scipy import optimize, stats\ny_vec = analysis_df["${quoteReplicationValue(y)}"].to_numpy(dtype=float)\nX_mat = X.to_numpy(dtype=float)\ncutoff = ${cutoff}\nuncensored = y_vec > cutoff\n\nols_beta = np.linalg.lstsq(X_mat[uncensored], y_vec[uncensored], rcond=None)[0]\nols_sigma = max(float(np.std(y_vec[uncensored] - X_mat[uncensored] @ ols_beta, ddof=X_mat.shape[1])), 1e-3)\ntheta0 = np.concatenate([ols_beta, [np.log(ols_sigma)]])\n\ndef tobit_neg_loglik(theta):\n    beta = theta[:-1]\n    sigma = np.exp(theta[-1])\n    mu = X_mat @ beta\n    ll_cens = np.sum(stats.norm.logcdf((cutoff - mu[~uncensored]) / sigma))\n    ll_unc = np.sum(stats.norm.logpdf((y_vec[uncensored] - mu[uncensored]) / sigma) - theta[-1])\n    return -(ll_cens + ll_unc)\n\nres = optimize.minimize(tobit_neg_loglik, theta0, method="BFGS")\nbeta_hat = res.x[:-1]\nsigma_hat = float(np.exp(res.x[-1]))\nse_hat = np.sqrt(np.maximum(np.diag(res.hess_inv), 1e-12))\nllf = float(-res.fun)\nk_params = len(theta0)\naic = -2.0 * llf + 2.0 * k_params\nbic = -2.0 * llf + np.log(len(y_vec)) * k_params\nprint(pd.DataFrame({"Variable": list(X.columns) + ["logSigma"], "Estimate": res.x, "Std.Error": se_hat}))\nprint(f"N = {len(y_vec)}; Uncensored = {int(uncensored.sum())}; sigma = {sigma_hat:.6f}; AIC = {aic:.6f}; BIC = {bic:.6f}; Log-likelihood = {llf:.6f}")\n`;
    }

    const prep = buildReplicationDataPrep(spec, 'stata', variables, includeDataLoader, [
      `* Type I Tobit replication script (left-censored at ${cutoff}) generated from the canonical analysis specification`,
    ]);
    const vceOpt = buildStataVceOption(spec).replace(/^,\s*/, '');
    return `${prep}\ntobit ${y} ${xs.join(' ')}, ll(${cutoff})${vceOpt ? ` ${vceOpt}` : ''}\nestat ic\n`;
  }

  // Poisson and Negative Binomial count models
  const isNegBin = estimator === 'negbin';
  if (language === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', variables, includeDataLoader, [
      `# ${isNegBin ? 'Negative Binomial' : 'Poisson'} count regression replication script generated from the canonical analysis specification`,
      ...(isNegBin ? ['# Requires MASS. Install once if needed: install.packages("MASS")'] : []),
      ...(spec.inference.mode !== 'classical'
        ? ['# Robust/clustered SE requires sandwich and lmtest. Install once if needed: install.packages(c("sandwich", "lmtest"))']
        : []),
    ]);
    const formula = `${formatRFormulaVar(y)} ~ ${xs.map(formatRFormulaVar).join(' + ')}`;
    const pkgBlock = isNegBin ? '\nlibrary(MASS)' : '';
    const modelLine = isNegBin
      ? `${resolvedName} <- glm.nb(${formula}, data = analysis_df)`
      : `${resolvedName} <- glm(${formula}, family = poisson(link = "log"), data = analysis_df)`;
    const alphaLine = isNegBin
      ? `\ncat(sprintf("theta = %.6f; alpha (= 1/theta) = %.6f\\n", ${resolvedName}$theta, 1 / ${resolvedName}$theta))`
      : '';
    const seCode = buildInferenceCodeR(spec, resolvedName);
    return `${prep}${pkgBlock}\n\n${modelLine}\nprint(summary(${resolvedName}))\nprint(data.frame(Variable = names(coef(${resolvedName})), IRR = exp(coef(${resolvedName}))))\ncat(sprintf("N = %d\\nAIC = %.6f\\nBIC = %.6f\\nLog-likelihood = %.6f\\n", nobs(${resolvedName}), AIC(${resolvedName}), BIC(${resolvedName}), as.numeric(logLik(${resolvedName}))))${alphaLine}${seCode}\n`;
  }

  if (language === 'python') {
    const prep = buildReplicationDataPrep(spec, 'python', variables, includeDataLoader, [
      `# ${isNegBin ? 'Negative Binomial' : 'Poisson'} count regression replication script generated from the canonical analysis specification`,
    ]);
    const fitArgs = buildPythonFitArgs(spec, true);
    const modelLine = isNegBin
      ? `${resolvedName} = sm.NegativeBinomial(Y, X, missing="raise")`
      : `${resolvedName} = sm.GLM(Y, X, family=sm.families.Poisson(), missing="raise")`;
    return `${prep}\n${modelLine}\nresults = ${resolvedName}.fit(${fitArgs})\nprint(results.summary())\nprint(pd.DataFrame({"IRR": np.exp(results.params)}))\nprint(f"N = {int(results.nobs)}; AIC = {results.aic:.6f}; BIC = {results.bic:.6f}; Log-likelihood = {results.llf:.6f}")\n`;
  }

  const prep = buildReplicationDataPrep(spec, 'stata', variables, includeDataLoader, [
    `* ${isNegBin ? 'Negative Binomial' : 'Poisson'} count regression replication script generated from the canonical analysis specification`,
  ]);
  const vceOpt = buildStataVceOption(spec);
  const stataCmd = isNegBin ? 'nbreg' : 'poisson';
  return `${prep}\n${stataCmd} ${y} ${xs.join(' ')}${vceOpt}\nestat ic\n${stataCmd}, irr\n`;
}
