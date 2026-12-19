import {
  buildReplicationDataPrep,
  CanonicalAnalysisSpec,
  quoteReplicationValue,
} from './analysisSpec';
import type { ReplicationLanguage } from './codeAudit';

function parseOrders(raw: unknown): [number, number, number] {
  if (raw === undefined) return [1, 1, 1];
  if (!Array.isArray(raw) || raw.length !== 3) {
    throw new Error('ARIMA export requires orders as [p, d, q].');
  }
  const parsed = raw.map(v => Number(v));
  if (parsed.some(v => !Number.isInteger(v) || v < 0)) {
    throw new Error('ARIMA orders [p, d, q] must be non-negative integers.');
  }
  return [parsed[0]!, parsed[1]!, parsed[2]!];
}

function parseHorizon(raw: unknown): number {
  if (raw === undefined) return 12;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
    throw new Error('ARIMA forecast horizon must be a non-negative integer.');
  }
  return raw;
}

/** Generate equivalent starter scripts for ARIMA estimation and h-step forecasting. */
export function generateArimaReplicationCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName = 'arima_model',
  includeDataLoader = true,
): string {
  const y = spec.outcome;
  if (!y) throw new Error('ARIMA export needs a target series variable.');

  const [p, d, q] = parseOrders(spec.options.orders);
  const horizon = parseHorizon(spec.options.horizon);
  const timeId = typeof spec.options.timeId === 'string' && spec.options.timeId.trim()
    ? spec.options.timeId.trim()
    : typeof spec.options.timeVar === 'string' && spec.options.timeVar.trim()
      ? spec.options.timeVar.trim()
      : '';
  const rawConfidence = spec.options.confidenceLevel;
  const confidenceLevel = typeof rawConfidence === 'number' && Number.isFinite(rawConfidence) && rawConfidence > 0 && rawConfidence < 100
    ? rawConfidence
    : 95;
  const includeConstant = spec.options.includeConstant !== undefined
    ? Boolean(spec.options.includeConstant)
    : true;
  const includeDrift = spec.options.includeDrift !== undefined
    ? Boolean(spec.options.includeDrift)
    : spec.options.includeConstant !== undefined
      ? Boolean(spec.options.includeConstant)
      : false;

  const variables = [...new Set([y, ...(timeId ? [timeId] : [])].filter(Boolean))];
  const meanParityNote = 'R/Stata report the structural mean (mu), while Python statsmodels reports the intercept c = mu * (1 - sum(ar)).';

  if (language === 'r') {
    const headerComments = [
      `# ARIMA(${p}, ${d}, ${q}) replication script generated from the canonical analysis specification`,
      '# Requires forecast. Install once if needed: install.packages("forecast")',
      '# Tip: if running interactively, you can substitute file.choose() for the CSV path below.',
    ];
    const prep = buildReplicationDataPrep(spec, 'r', variables, includeDataLoader, headerComments);
    const sortLine = timeId
      ? `\nanalysis_df <- analysis_df[order(analysis_df[["${quoteReplicationValue(timeId)}"]]), , drop = FALSE]`
      : '';
    const meanOrDriftArg = d === 0
      ? `include.mean = ${includeConstant ? 'TRUE' : 'FALSE'}`
      : `include.drift = ${includeDrift ? 'TRUE' : 'FALSE'}`;
    const parityComment = d === 0 && includeConstant ? `\n# Note: ${meanParityNote}` : '';
    const forecastBlock = horizon > 0
      ? `\nfc <- forecast(${modelName}, h = ${horizon}, level = c(${confidenceLevel}))\nprint(fc)`
      : '';

    return `${prep}${sortLine}\n\nlibrary(forecast)\ny_ts <- ts(analysis_df[["${quoteReplicationValue(y)}"]])\n${parityComment ? `${parityComment}\n` : ''}${modelName} <- forecast::Arima(y_ts, order = c(${p}, ${d}, ${q}), ${meanOrDriftArg}, method = "ML")\nprint(summary(${modelName}))\ncat(sprintf("N = %d\\nAIC = %.6f\\nBIC = %.6f\\nLog-likelihood = %.6f\\n", length(y_ts), AIC(${modelName}), BIC(${modelName}), as.numeric(logLik(${modelName}))))\nprint(Box.test(residuals(${modelName}), lag = 10, type = "Ljung-Box"))${forecastBlock}\n`;
  }

  if (language === 'python') {
    const prep = buildReplicationDataPrep(
      spec,
      'python',
      variables,
      includeDataLoader,
      [`# ARIMA(${p}, ${d}, ${q}) replication script generated from the canonical analysis specification`],
    );
    const sortLine = timeId
      ? `\nanalysis_df = analysis_df.sort_values("${quoteReplicationValue(timeId)}").reset_index(drop=True)`
      : '';
    const trend = d === 0
      ? (includeConstant ? 'c' : 'n')
      : (includeDrift && d === 1 ? 't' : 'n');
    const parityComment = d === 0 && includeConstant ? `# Note: ${meanParityNote}\n` : '';
    const alpha = Number((1 - confidenceLevel / 100).toFixed(4));
    const forecastBlock = horizon > 0
      ? `\nfc = results.get_forecast(steps=${horizon})\nprint(fc.summary_frame(alpha=${alpha}))`
      : '';

    return `${prep}${sortLine}\nfrom statsmodels.tsa.arima.model import ARIMA\nfrom statsmodels.stats.diagnostic import acorr_ljungbox\ny_series = analysis_df["${quoteReplicationValue(y)}"].astype(float).reset_index(drop=True)\n${parityComment}${modelName} = ARIMA(y_series, order=(${p}, ${d}, ${q}), trend="${trend}")\nresults = ${modelName}.fit()\nprint(results.summary())\nprint(f"N = {int(results.nobs)}; AIC = {results.aic:.6f}; BIC = {results.bic:.6f}; Log-likelihood = {results.llf:.6f}")\nprint(acorr_ljungbox(results.resid.dropna(), lags=[10], return_df=True))${forecastBlock}\n`;
  }

  const prep = buildReplicationDataPrep(
    spec,
    'stata',
    variables,
    includeDataLoader,
    [`* ARIMA(${p}, ${d}, ${q}) replication script generated from the canonical analysis specification`],
  );
  const tssetBlock = timeId
    ? `sort ${timeId}\ncapture confirm numeric variable ${timeId}\nif !_rc {\n    capture tsset ${timeId}\n    if _rc {\n        gen long _t = _n\n        tsset _t\n    }\n}\nelse {\n    gen long _t = _n\n    tsset _t\n}`
    : `gen long _t = _n\ntsset _t`;
  const omitConstant = d === 0 ? !includeConstant : !includeDrift;
  const noConstOpt = omitConstant ? ', noconstant' : '';
  const parityComment = d === 0 && includeConstant ? `* Note: ${meanParityNote}\n` : '';
  const forecastBlock = horizon > 0
    ? `\ntsappend, add(${horizon})\npredict y_forecast, y\npredict y_mse, mse\ngen double y_ci_low = y_forecast - invnormal((1 + ${confidenceLevel}/100)/2) * sqrt(y_mse)\ngen double y_ci_high = y_forecast + invnormal((1 + ${confidenceLevel}/100)/2) * sqrt(y_mse)\nlist y_forecast y_ci_low y_ci_high in -${horizon}/l`
    : '';

  return `${prep}\n${tssetBlock}\n${parityComment}arima ${y}, arima(${p},${d},${q})${noConstOpt}\nestat ic\npredict _arima_resid, residuals\nwntestq _arima_resid${forecastBlock}\n`;
}
