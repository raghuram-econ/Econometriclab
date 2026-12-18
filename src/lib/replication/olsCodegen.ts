import {
  buildReplicationDataPrep,
  CanonicalAnalysisSpec,
  formatRFormulaVar,
  quoteReplicationValue,
} from './analysisSpec';
import type { ReplicationLanguage } from './codeAudit';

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
  const seType = (spec.inference.correction || 'HC1').toUpperCase();

  if (!y) throw new Error('OLS export needs a dependent variable.');
  if (spec.inference.mode === 'clustered' && !spec.inference.cluster) {
    throw new Error('Clustered OLS export needs a cluster variable.');
  }

  if (language === 'r') {
    const modelFormula = `${formatRFormulaVar(y)} ~ ${xs.length ? xs.map(formatRFormulaVar).join(' + ') : '1'}`;
    const headerComments = [
      '# OLS replication script generated from the canonical analysis specification',
      ...(spec.inference.mode === 'clustered'
        ? ['# Clustered SE requires sandwich. Install once if needed: install.packages("sandwich")']
        : []),
    ];
    const prep = buildReplicationDataPrep(spec, 'r', variables, includeDataLoader, headerComments);
    const model = `${modelName} <- lm(${modelFormula}, data = analysis_df)\nsummary(${modelName})\n\n# AIC/BIC reported using the statsmodels parameter-count convention for cross-language comparison.\nmodel_loglik <- as.numeric(logLik(${modelName}))\nmodel_n <- nobs(${modelName})\nmodel_k <- length(coef(${modelName}))\ncat(sprintf("N = %d\\nAIC (comparable) = %.6f\\nBIC (comparable) = %.6f\\nLog-likelihood = %.6f\\n", model_n, -2 * model_loglik + 2 * model_k, -2 * model_loglik + log(model_n) * model_k, model_loglik))\ncat(sprintf("R-native AIC = %.6f; R-native BIC = %.6f (these include the residual variance parameter)\\n", AIC(${modelName}), BIC(${modelName})))`;
    const inference = spec.inference.mode === 'clustered'
      ? `\nlibrary(sandwich)\nlibrary(lmtest)\ncoeftest(${modelName}, vcov = vcovCL(${modelName}, cluster = analysis_df[["${quoteReplicationValue(spec.inference.cluster!)}"]]))`
      : spec.inference.mode === 'robust'
        ? `\n# HC robust covariance calculated directly from the OLS design matrix (base R).\nX <- model.matrix(${modelName})\nu <- residuals(${modelName})\nleverage <- hatvalues(${modelName})\nn <- nrow(X)\nk <- ncol(X)\nhc_type <- "${seType}"\nhc_multiplier <- switch(hc_type, HC0 = rep(1, n), HC1 = rep(n / (n - k), n), HC2 = 1 / (1 - leverage), HC3 = 1 / (1 - leverage)^2)\nhc_weights <- u^2 * hc_multiplier\nbread <- solve(crossprod(X))\nvcov_hc <- bread %*% crossprod(X, sweep(X, 1L, hc_weights, '*')) %*% bread\nrobust_se <- sqrt(diag(vcov_hc))\nrobust_t <- coef(${modelName}) / robust_se\nrobust_p <- 2 * pt(abs(robust_t), df = df.residual(${modelName}), lower.tail = FALSE)\nrobust_results <- data.frame(Estimate = coef(${modelName}), Robust_SE = robust_se, t = robust_t, p_value = robust_p)\nprint(robust_results)`
        : '';
    return `${prep}\n\n${model}${inference}\n`;
  }

  if (language === 'python') {
    const prep = buildReplicationDataPrep(
      spec,
      'python',
      variables,
      includeDataLoader,
      ['# OLS replication script generated from the canonical analysis specification'],
    );
    const setup = `${prep}\n${modelName} = sm.OLS(Y, X, missing="raise")`;
    let fit: string;
    if (spec.inference.mode === 'clustered') {
      fit = `results = ${modelName}.fit(cov_type="cluster", cov_kwds={"groups": analysis_df["${quoteReplicationValue(spec.inference.cluster!)}"]}, use_t=True)`;
    } else if (spec.inference.mode === 'robust') {
      fit = `results = ${modelName}.fit(cov_type="${seType}", use_t=True)`;
    } else {
      fit = `results = ${modelName}.fit()`;
    }
    return `${setup}\n${fit}\nprint(results.summary())\nprint(f"N = {int(results.nobs)}; AIC = {results.aic:.6f}; BIC = {results.bic:.6f}; Log-likelihood = {results.llf:.6f}")\n`;
  }

  const prep = buildReplicationDataPrep(
    spec,
    'stata',
    variables,
    includeDataLoader,
    ['* OLS replication script generated from the canonical analysis specification'],
  );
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
  const regressVars = [y, ...xs].join(' ');
  return `${prep}\n${hc0Note}regress ${regressVars}${seOption}\nestat ic\n`;
}
