import type { CanonicalAnalysisSpec } from './analysisSpec';
import type { ReplicationLanguage } from './codeAudit';

function quote(value: string): string {
  return value.replace(/\\/g, '/').replace(/"/g, '\\"');
}

function inferenceColumns(spec: CanonicalAnalysisSpec): string[] {
  return spec.inference.cluster ? [spec.inference.cluster] : [];
}

/** Generate equivalent starter scripts for OLS from one canonical specification. */
export function generateOlsReplicationCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName = 'ols_model',
  includeDataLoader = true,
): string {
  const y = spec.outcome;
  const xs = spec.predictors;
  const variables = [...new Set([y, ...xs, ...inferenceColumns(spec)].filter(Boolean))];
  const datasetPath = quote(spec.dataset.path || 'dataset.csv');
  const seType = (spec.inference.correction || 'HC1').toUpperCase();
  const modelFormula = `${y} ~ ${xs.length ? xs.join(' + ') : '1'}`;
  const missingCodes = Array.isArray(spec.options.missingCodes)
    ? spec.options.missingCodes.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    : [];

  if (!y) throw new Error('OLS export needs a dependent variable.');
  if (spec.inference.mode === 'clustered' && !spec.inference.cluster) {
    throw new Error('Clustered OLS export needs a cluster variable.');
  }

  if (language === 'r') {
    const variableNames = variables.map(name => `"${quote(name)}"`).join(', ');
    const model = `${modelName} <- lm(${modelFormula}, data = analysis_df)\nsummary(${modelName})\n\n# AIC/BIC reported using the statsmodels parameter-count convention for cross-language comparison.\nmodel_loglik <- as.numeric(logLik(${modelName}))\nmodel_n <- nobs(${modelName})\nmodel_k <- length(coef(${modelName}))\ncat(sprintf("N = %d\\nAIC (comparable) = %.6f\\nBIC (comparable) = %.6f\\nLog-likelihood = %.6f\\n", model_n, -2 * model_loglik + 2 * model_k, -2 * model_loglik + log(model_n) * model_k, model_loglik))\ncat(sprintf("R-native AIC = %.6f; R-native BIC = %.6f (these include the residual variance parameter)\\n", AIC(${modelName}), BIC(${modelName})))`;
    const inference = spec.inference.mode === 'clustered'
      ? `\nlibrary(sandwich)\nlibrary(lmtest)\ncoeftest(${modelName}, vcov = vcovCL(${modelName}, cluster = analysis_df[["${quote(spec.inference.cluster!)}"]]))`
      : spec.inference.mode === 'robust'
        ? `\n# HC robust covariance calculated directly from the OLS design matrix (base R).\nX <- model.matrix(${modelName})\nu <- residuals(${modelName})\nleverage <- hatvalues(${modelName})\nn <- nrow(X)\nk <- ncol(X)\nhc_type <- "${seType}"\nhc_multiplier <- switch(hc_type, HC0 = rep(1, n), HC1 = rep(n / (n - k), n), HC2 = 1 / (1 - leverage), HC3 = 1 / (1 - leverage)^2)\nhc_weights <- u^2 * hc_multiplier\nbread <- solve(crossprod(X))\nvcov_hc <- bread %*% crossprod(X, sweep(X, 1L, hc_weights, '*')) %*% bread\nrobust_se <- sqrt(diag(vcov_hc))\nrobust_t <- coef(${modelName}) / robust_se\nrobust_p <- 2 * pt(abs(robust_t), df = df.residual(${modelName}), lower.tail = FALSE)\nrobust_results <- data.frame(Estimate = coef(${modelName}), Robust_SE = robust_se, t = robust_t, p_value = robust_p)\nprint(robust_results)`
        : '';
    const missingCodeHandling = missingCodes.length
      ? `df[] <- lapply(df, function(column) { if (is.numeric(column)) column[column %in% c(${missingCodes.join(', ')})] <- NA; column })\n`
      : '';
    const preamble = includeDataLoader
      ? `# OLS replication script generated from the canonical analysis specification\n${spec.inference.mode === 'clustered' ? '# Clustered SE requires sandwich. Install once if needed: install.packages("sandwich")\n' : ''}df <- read.csv("${datasetPath}", check.names = FALSE)\n${missingCodeHandling}`
      : '';
    return `${preamble}model_vars <- c(${variableNames})\nanalysis_df <- df[complete.cases(df[, model_vars, drop = FALSE]), model_vars, drop = FALSE]\n\n${model}${inference}\n`;
  }

  if (language === 'python') {
    const pythonVariables = variables.map(name => `"${quote(name)}"`).join(', ');
    const xColumns = xs.map(name => `"${quote(name)}"`).join(', ');
    const xFrame = xs.length ? `analysis_df[[${xColumns}]]` : 'analysis_df[[]]';
    const missingCodeHandling = missingCodes.length ? `df.replace([${missingCodes.join(', ')}], np.nan, inplace=True)\n` : '';
    const preamble = includeDataLoader ? `import numpy as np\nimport pandas as pd\nimport statsmodels.api as sm\ndf = pd.read_csv("${datasetPath}")\n${missingCodeHandling}` : '';
    const setup = `${preamble}model_vars = [${pythonVariables}]\nanalysis_df = df[model_vars].dropna().copy()\nY = analysis_df["${quote(y)}"]\nX = sm.add_constant(${xFrame}, has_constant="add")\n${modelName} = sm.OLS(Y, X, missing="raise")`;
    let fit: string;
    if (spec.inference.mode === 'clustered') {
      fit = `results = ${modelName}.fit(cov_type="cluster", cov_kwds={"groups": analysis_df["${quote(spec.inference.cluster!)}"]}, use_t=True)`;
    } else if (spec.inference.mode === 'robust') {
      fit = `results = ${modelName}.fit(cov_type="${seType}", use_t=True)`;
    } else {
      fit = `results = ${modelName}.fit()`;
    }
    return `${includeDataLoader ? '# OLS replication script generated from the canonical analysis specification\n' : ''}${setup}\n${fit}\nprint(results.summary())\nprint(f"N = {int(results.nobs)}; AIC = {results.aic:.6f}; BIC = {results.bic:.6f}; Log-likelihood = {results.llf:.6f}")\n`;
  }

  const stataVariables = variables.join(' ');
  const seOption = spec.inference.mode === 'clustered'
    ? `, vce(cluster ${spec.inference.cluster})`
    : spec.inference.mode === 'robust'
      ? seType === 'HC2' || seType === 'HC3'
        ? `, vce(${seType.toLowerCase()})`
        : ', vce(robust)'
      : '';
  const hc0Note = spec.inference.mode === 'robust' && seType === 'HC0'
    ? '* Stata vce(robust) uses HC1-style finite-sample correction; this does not exactly match HC0.\n'
    : '';
  const stataMissingCodes = missingCodes.length ? `mvdecode _all, mv(${missingCodes.join(' ')})\n` : '';
  const preamble = includeDataLoader
    ? `* OLS replication script generated from the canonical analysis specification\nimport delimited using "${datasetPath}", clear\n${stataMissingCodes}`
    : '';
  return `${preamble}keep if !missing(${stataVariables})\n${hc0Note}regress ${y} ${xs.join(' ')}${seOption}\n`;
}
