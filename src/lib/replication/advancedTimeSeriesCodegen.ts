import {
  buildReplicationDataPrep,
  CanonicalAnalysisSpec,
  formatRFormulaVar,
  quoteReplicationValue,
} from './analysisSpec';
import type { ReplicationLanguage } from './codeAudit';

export type AdvancedTimeSeriesEstimator =
  | 'unit_root'
  | 'cointegration'
  | 'johansen'
  | 'var'
  | 'garch';

export type UnitRootTestType = 'adf' | 'kpss' | 'pp';
export type TimeSeriesTrend = 'none' | 'constant' | 'trend';

function resolveEstimator(rawEstimator: string): AdvancedTimeSeriesEstimator {
  const key = rawEstimator.trim().toLowerCase();
  if (key === 'unit_root' || key === 'adf' || key === 'kpss' || key === 'pp') {
    return 'unit_root';
  }
  if (key === 'cointegration' || key === 'engle_granger' || key === 'engle-granger') {
    return 'cointegration';
  }
  if (key === 'johansen') return 'johansen';
  if (key === 'var') return 'var';
  if (key === 'garch') return 'garch';
  throw new Error(`Unsupported advanced time-series estimator "${rawEstimator}".`);
}

function resolveUnitRootTestType(spec: CanonicalAnalysisSpec): UnitRootTestType {
  const rawEstimator = spec.estimator.trim().toLowerCase();
  if (rawEstimator === 'adf' || rawEstimator === 'kpss' || rawEstimator === 'pp') {
    return rawEstimator;
  }
  const raw = typeof spec.options.testType === 'string'
    ? spec.options.testType.trim().toLowerCase()
    : 'adf';
  if (raw === 'adf' || raw === 'stationarity') return 'adf';
  if (raw === 'kpss') return 'kpss';
  if (raw === 'pp' || raw === 'phillips' || raw === 'phillips_perron') return 'pp';
  throw new Error(`Unsupported unit root testType "${String(spec.options.testType)}". Expected 'adf', 'kpss', or 'pp'.`);
}

function resolveTrend(raw: unknown): TimeSeriesTrend {
  if (raw === undefined || raw === null || raw === '') return 'constant';
  if (typeof raw === 'number') {
    if (raw < 0) return 'none';
    if (raw > 0) return 'trend';
    return 'constant';
  }
  const val = String(raw).trim().toLowerCase();
  if (val === 'none' || val === 'n') return 'none';
  if (val === 'constant' || val === 'const' || val === 'c' || val === 'drift') return 'constant';
  if (val === 'trend' || val === 'ct' || val === 'tau') return 'trend';
  throw new Error(`Invalid deterministic trend "${String(raw)}". Expected 'none', 'constant', or 'trend'.`);
}

function resolveTimeId(options: Record<string, unknown>): string {
  for (const key of ['timeId', 'timeVar', 'time']) {
    const val = options[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function resolveSeriesVars(spec: CanonicalAnalysisSpec): string[] {
  const fromOption = Array.isArray(spec.options.seriesVars)
    ? spec.options.seriesVars.map(v => String(v).trim()).filter(Boolean)
    : [];
  const combined = fromOption.length > 0
    ? fromOption
    : [spec.outcome, ...spec.predictors].map(v => v.trim()).filter(Boolean);
  return [...new Set(combined)];
}

function parseNonNegativeInt(raw: unknown, defaultValue: number, label: string): number {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
  return num;
}

function parsePositiveInt(raw: unknown, defaultValue: number, label: string): number {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1) {
    throw new Error(`${label} must be a positive integer (>= 1).`);
  }
  return num;
}

function parseJohansenLags(options: Record<string, unknown>): { kLevels: number; kArDiff: number } {
  if (options.lags !== undefined && options.lags !== null && options.lags !== '') {
    const kLevels = Number(options.lags);
    if (!Number.isInteger(kLevels) || kLevels < 2) {
      throw new Error('Johansen lag order K (in levels) must be an integer >= 2 (k_ar_diff = K - 1 >= 1).');
    }
    return { kLevels, kArDiff: kLevels - 1 };
  }
  const rawDiff = options.kArDiff ?? options.k_ar_diff ?? options.lagDiffs;
  if (rawDiff !== undefined && rawDiff !== null && rawDiff !== '') {
    const kArDiff = parsePositiveInt(rawDiff, 1, 'Johansen k_ar_diff');
    return { kLevels: kArDiff + 1, kArDiff };
  }
  return { kLevels: 2, kArDiff: 1 };
}

function parseGarchOrder(raw: unknown): [number, number] {
  if (raw === undefined || raw === null) return [1, 1];
  if (!Array.isArray(raw) || raw.length !== 2) {
    throw new Error('GARCH export requires garchOrder as [p, q] (ARCH order p, GARCH order q).');
  }
  const p = Number(raw[0]);
  const q = Number(raw[1]);
  if (!Number.isInteger(p) || p < 0 || !Number.isInteger(q) || q < 0 || p + q < 1) {
    throw new Error('GARCH orders [p, q] must be non-negative integers with p + q >= 1.');
  }
  return [p, q];
}

function buildSortStep(language: ReplicationLanguage, timeId: string): string {
  if (!timeId) return '';
  if (language === 'r') {
    return `\nanalysis_df <- analysis_df[order(analysis_df[["${quoteReplicationValue(timeId)}"]]), , drop = FALSE]`;
  }
  if (language === 'python') {
    return `\nanalysis_df = analysis_df.sort_values("${quoteReplicationValue(timeId)}").reset_index(drop=True)`;
  }
  return '';
}

function buildStataTsset(timeId: string): string {
  if (timeId) {
    return `sort ${timeId}\ncapture confirm numeric variable ${timeId}\nif !_rc {\n    capture tsset ${timeId}\n    if _rc {\n        gen long _t = _n\n        tsset _t\n    }\n}\nelse {\n    gen long _t = _n\n    tsset _t\n}`;
  }
  return `gen long _t = _n\ntsset _t`;
}

/** Generate self-contained R, Python, or Stata replication scripts for Advanced Time Series estimators. */
export function generateAdvancedTimeSeriesCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName?: string,
  includeDataLoader = true,
): string {
  const estimator = resolveEstimator(spec.estimator);
  const trend = resolveTrend(spec.options.trend);
  const timeId = resolveTimeId(spec.options);
  const seriesVars = resolveSeriesVars(spec);
  const outcome = spec.outcome.trim() || seriesVars[0] || '';

  if (estimator === 'unit_root' || estimator === 'garch') {
    if (!outcome) {
      throw new Error(`${estimator === 'garch' ? 'GARCH' : 'Unit root'} export needs an outcome series variable.`);
    }
  } else if (seriesVars.length < 2) {
    throw new Error(`${estimator} export requires at least 2 time-series variables.`);
  }

  const predictors = estimator === 'unit_root' || estimator === 'garch'
    ? []
    : seriesVars.filter(v => v !== outcome);
  if (estimator === 'cointegration' && predictors.length < 1) {
    throw new Error('Engle-Granger cointegration export requires at least one predictor series.');
  }

  const activeVars = estimator === 'unit_root' || estimator === 'garch'
    ? [outcome]
    : seriesVars;
  const allVariables = [...new Set([...activeVars, ...(timeId ? [timeId] : [])].filter(Boolean))];
  const prepSpec: CanonicalAnalysisSpec = {
    ...spec,
    outcome,
    predictors,
  };

  const sortLine = buildSortStep(language, timeId);
  const stataTsset = buildStataTsset(timeId);

  if (estimator === 'unit_root') {
    const testType = resolveUnitRootTestType(spec);
    const lags = parseNonNegativeInt(spec.options.lags ?? spec.options.lagLength, 1, 'Unit root lag order');
    const resolvedModelName = modelName || `${testType}_test`;

    if (language === 'r') {
      const prep = buildReplicationDataPrep(prepSpec, 'r', allVariables, includeDataLoader, [
        `# ${testType.toUpperCase()} unit-root test replication script generated from the canonical analysis specification`,
        '# Requires urca. Install once if needed: install.packages("urca")',
      ]);
      const testCall = testType === 'adf'
        ? `${resolvedModelName} <- ur.df(y_series, type = "${trend === 'none' ? 'none' : trend === 'trend' ? 'trend' : 'drift'}", lags = ${lags}, selectlags = "Fixed")`
        : testType === 'kpss'
          ? `${trend === 'none' ? '# Note: ur.kpss supports type = "mu" (constant) or "tau" (trend); mapping "none" to "mu".\n' : ''}${resolvedModelName} <- ur.kpss(y_series, type = "${trend === 'trend' ? 'tau' : 'mu'}", use.lag = ${lags})`
          : `${trend === 'none' ? '# Note: ur.pp supports model = "constant" or "trend"; mapping "none" to "constant".\n' : ''}${resolvedModelName} <- ur.pp(y_series, type = "Z-tau", model = "${trend === 'trend' ? 'trend' : 'constant'}", use.lag = ${lags})`;

      return `${prep}${sortLine}\n\nlibrary(urca)\ny_series <- as.numeric(analysis_df[["${quoteReplicationValue(outcome)}"]])\n${testCall}\nprint(summary(${resolvedModelName}))\ncat(sprintf("N = %d\\n", length(y_series)))\n`;
    }

    if (language === 'python') {
      const prep = buildReplicationDataPrep(prepSpec, 'python', allVariables, includeDataLoader, [
        `# ${testType.toUpperCase()} unit-root test replication script generated from the canonical analysis specification`,
        ...(testType === 'pp' ? ['# Requires arch. Install once if needed: pip install arch'] : []),
      ]);
      const pyReg = trend === 'none' ? 'n' : trend === 'trend' ? 'ct' : 'c';
      if (testType === 'adf') {
        return `${prep}${sortLine}\nfrom statsmodels.tsa.stattools import adfuller\ny_series = analysis_df["${quoteReplicationValue(outcome)}"].astype(float).reset_index(drop=True)\nadf_stat, adf_pval, used_lags, nobs, crit_vals, _ = adfuller(y_series, maxlag=${lags}, regression="${pyReg}", autolag=None)\nprint(f"ADF Statistic = {adf_stat:.6f}; p-value = {adf_pval:.6f}; Lags = {used_lags}; N = {nobs}")\nprint("Critical Values:", crit_vals)\n`;
      }
      if (testType === 'kpss') {
        const kpssReg = trend === 'trend' ? 'ct' : 'c';
        const note = trend === 'none'
          ? '# Note: statsmodels kpss supports regression="c" or "ct"; mapping "none" to "c".\n'
          : '';
        return `${prep}${sortLine}\nfrom statsmodels.tsa.stattools import kpss\ny_series = analysis_df["${quoteReplicationValue(outcome)}"].astype(float).reset_index(drop=True)\n${note}kpss_stat, kpss_pval, kpss_lags, crit_vals = kpss(y_series, regression="${kpssReg}", nlags=${lags})\nprint(f"KPSS Statistic = {kpss_stat:.6f}; p-value = {kpss_pval:.6f}; Lags = {kpss_lags}; N = {len(y_series)}")\nprint("Critical Values:", crit_vals)\n`;
      }
      return `${prep}${sortLine}\nfrom arch.unitroot import PhillipsPerron\ny_series = analysis_df["${quoteReplicationValue(outcome)}"].astype(float).reset_index(drop=True)\npp_test = PhillipsPerron(y_series, trend="${pyReg}", lags=${lags})\nprint(pp_test.summary())\nprint(f"N = {int(pp_test.nobs)}")\n`;
    }

    const prep = buildReplicationDataPrep(prepSpec, 'stata', allVariables, includeDataLoader, [
      `* ${testType.toUpperCase()} unit-root test replication script generated from the canonical analysis specification`,
    ]);
    if (testType === 'adf') {
      const adfOpts = [
        trend === 'none' ? 'noconstant' : trend === 'trend' ? 'trend' : '',
        `lags(${lags})`,
      ].filter(Boolean).join(' ');
      return `${prep}\n${stataTsset}\ndfuller ${outcome}, ${adfOpts}\n`;
    }
    if (testType === 'kpss') {
      const kpssOpts = [
        `maxlag(${lags})`,
        trend === 'trend' ? '' : 'notrend',
      ].filter(Boolean).join(' ');
      return `${prep}\n${stataTsset}\n* Note: Stata has no built-in KPSS command; install the community package once if needed: ssc install kpss\nkpss ${outcome}, ${kpssOpts}\n`;
    }
    const ppOpts = [
      trend === 'none' ? 'noconstant' : trend === 'trend' ? 'trend' : '',
      `lags(${lags})`,
    ].filter(Boolean).join(' ');
    return `${prep}\n${stataTsset}\npperron ${outcome}, ${ppOpts}\n`;
  }

  if (estimator === 'cointegration') {
    const lags = parseNonNegativeInt(spec.options.lags ?? spec.options.lagLength, 1, 'Cointegration lag order');
    const resolvedModelName = modelName || 'eg_test';

    if (language === 'r') {
      const prep = buildReplicationDataPrep(prepSpec, 'r', allVariables, includeDataLoader, [
        '# Engle-Granger 2-step cointegration replication script generated from the canonical analysis specification',
        '# Requires urca. Install once if needed: install.packages("urca")',
      ]);
      const rhsTerms = predictors.map(formatRFormulaVar).join(' + ');
      const formula = trend === 'none'
        ? `${formatRFormulaVar(outcome)} ~ ${rhsTerms} - 1`
        : trend === 'trend'
          ? `${formatRFormulaVar(outcome)} ~ ${rhsTerms} + eg_trend`
          : `${formatRFormulaVar(outcome)} ~ ${rhsTerms}`;
      const trendLine = trend === 'trend' ? 'analysis_df$eg_trend <- seq_len(nrow(analysis_df))\n' : '';
      return `${prep}${sortLine}\n\nlibrary(urca)\n${trendLine}coint_ols <- lm(${formula}, data = analysis_df)\nprint(summary(coint_ols))\n# Note: Standard ur.df critical values do not apply to estimated cointegration residuals; compare against MacKinnon (1991/2010) cointegration tables.\n${resolvedModelName} <- ur.df(residuals(coint_ols), type = "none", lags = ${lags}, selectlags = "Fixed")\nprint(summary(${resolvedModelName}))\ncat(sprintf("N = %d\\n", nrow(analysis_df)))\n`;
    }

    if (language === 'python') {
      const prep = buildReplicationDataPrep(prepSpec, 'python', allVariables, includeDataLoader, [
        '# Engle-Granger 2-step cointegration replication script generated from the canonical analysis specification',
      ]);
      const pyTrend = trend === 'none' ? 'n' : trend === 'trend' ? 'ct' : 'c';
      const xCols = predictors.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
      return `${prep}${sortLine}\nfrom statsmodels.tsa.stattools import coint\ny_series = analysis_df["${quoteReplicationValue(outcome)}"].astype(float).reset_index(drop=True)\nx_coint = analysis_df[[${xCols}]].astype(float).reset_index(drop=True)\ncoint_t, coint_p, coint_crit = coint(y_series, x_coint, trend="${pyTrend}", maxlag=${lags}, autolag=None)\nprint(f"Engle-Granger t-stat = {coint_t:.6f}; p-value = {coint_p:.6f}; N = {len(y_series)}")\nprint(f"MacKinnon Critical Values (1%, 5%, 10%): {coint_crit}")\n`;
    }

    const prep = buildReplicationDataPrep(prepSpec, 'stata', allVariables, includeDataLoader, [
      '* Engle-Granger 2-step cointegration replication script generated from the canonical analysis specification',
    ]);
    const egOpts = [
      `lags(${lags})`,
      trend === 'trend' ? 'trend' : trend === 'none' ? 'nocons' : '',
    ].filter(Boolean).join(' ');
    const olsConst = trend === 'none' ? ', noconstant' : '';
    return `${prep}\n${stataTsset}\n* Requires community-contributed egranger command: ssc install egranger\negranger ${outcome} ${predictors.join(' ')}, ${egOpts}\n* Built-in two-step fallback (MacKinnon cointegration critical values differ from standard dfuller tables):\n* regress ${outcome} ${predictors.join(' ')}${olsConst}\n* predict double _eg_resid, residuals\n* dfuller _eg_resid, noconstant lags(${lags})\n`;
  }

  if (estimator === 'johansen') {
    const { kLevels, kArDiff } = parseJohansenLags(spec.options);
    const resolvedModelName = modelName || 'johansen_model';

    if (language === 'r') {
      const prep = buildReplicationDataPrep(prepSpec, 'r', allVariables, includeDataLoader, [
        '# Johansen cointegration replication script generated from the canonical analysis specification',
        '# Requires urca. Install once if needed: install.packages("urca")',
      ]);
      const cols = seriesVars.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
      const ecdet = trend === 'none' ? 'none' : trend === 'trend' ? 'trend' : 'const';
      return `${prep}${sortLine}\n\nlibrary(urca)\n# Note: K specifies lag order in levels; k_ar_diff = K - 1 = ${kArDiff} in statsmodels.\nY_mat <- analysis_df[, c(${cols}), drop = FALSE]\n${resolvedModelName} <- ca.jo(Y_mat, type = "trace", ecdet = "${ecdet}", K = ${kLevels})\nprint(summary(${resolvedModelName}))\ncat(sprintf("N = %d\\n", nrow(Y_mat)))\n`;
    }

    if (language === 'python') {
      const prep = buildReplicationDataPrep(prepSpec, 'python', allVariables, includeDataLoader, [
        '# Johansen cointegration replication script generated from the canonical analysis specification',
      ]);
      const cols = seriesVars.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
      const detOrder = trend === 'none' ? -1 : trend === 'trend' ? 1 : 0;
      return `${prep}${sortLine}\nfrom statsmodels.tsa.vector_ar.vecm import coint_johansen\n# Note: statsmodels uses k_ar_diff = K - 1 (lag differences), matching R ca.jo(..., K=${kLevels}) and Stata vecrank(..., lags(${kLevels})).\nY_mat = analysis_df[[${cols}]].astype(float).to_numpy()\njohansen_res = coint_johansen(Y_mat, det_order=${detOrder}, k_ar_diff=${kArDiff})\nprint(f"N = {Y_mat.shape[0]}")\nprint("Trace Statistics:", johansen_res.lr1)\nprint("Trace Critical Values (90%, 95%, 99%):", johansen_res.cvt)\nprint("Max-Eigenvalue Statistics:", johansen_res.lr2)\nprint("Max-Eigenvalue Critical Values (90%, 95%, 99%):", johansen_res.cvm)\n`;
    }

    const prep = buildReplicationDataPrep(prepSpec, 'stata', allVariables, includeDataLoader, [
      '* Johansen cointegration replication script generated from the canonical analysis specification',
    ]);
    return `${prep}\n${stataTsset}\n* Note: Stata vecrank lags(${kLevels}) specifies lag order in levels K (corresponding to k_ar_diff = K - 1 = ${kArDiff} in statsmodels).\nvecrank ${seriesVars.join(' ')}, lags(${kLevels}) trend(${trend})\n`;
  }

  if (estimator === 'var') {
    const lags = parsePositiveInt(spec.options.lags ?? spec.options.lagOrder, 1, 'VAR lag order');
    const includeGranger = Boolean(spec.options.includeGranger);
    const irfHorizon = parseNonNegativeInt(spec.options.irfHorizon, 0, 'VAR IRF horizon');
    const resolvedModelName = modelName || 'var_model';

    if (language === 'r') {
      const prep = buildReplicationDataPrep(prepSpec, 'r', allVariables, includeDataLoader, [
        `# VAR(${lags}) replication script generated from the canonical analysis specification`,
        '# Requires vars. Install once if needed: install.packages("vars")',
      ]);
      const cols = seriesVars.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
      const rVarType = trend === 'none' ? 'none' : trend === 'trend' ? 'trend' : 'const';
      const grangerBlock = includeGranger
        ? `\nprint(causality(${resolvedModelName}, cause = "${quoteReplicationValue(seriesVars[0]!)}"))`
        : '';
      const irfBlock = irfHorizon > 0
        ? `\nirf_res <- irf(${resolvedModelName}, n.ahead = ${irfHorizon})\nprint(irf_res)`
        : '';
      return `${prep}${sortLine}\n\nlibrary(vars)\nY_df <- analysis_df[, c(${cols}), drop = FALSE]\n${resolvedModelName} <- VAR(Y_df, p = ${lags}, type = "${rVarType}")\nprint(summary(${resolvedModelName}))\ncat(sprintf("N = %d\\nAIC = %.6f\\nBIC = %.6f\\n", nrow(Y_df) - ${lags}, AIC(${resolvedModelName}), BIC(${resolvedModelName})))${grangerBlock}${irfBlock}\n`;
    }

    if (language === 'python') {
      const prep = buildReplicationDataPrep(prepSpec, 'python', allVariables, includeDataLoader, [
        `# VAR(${lags}) replication script generated from the canonical analysis specification`,
      ]);
      const cols = seriesVars.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
      const pyTrend = trend === 'none' ? 'n' : trend === 'trend' ? 'ct' : 'c';
      const grangerBlock = includeGranger
        ? `\nprint(results.test_causality("${quoteReplicationValue(seriesVars[0]!)}", ["${quoteReplicationValue(seriesVars[1]!)}"]).summary())`
        : '';
      const irfBlock = irfHorizon > 0
        ? `\nirf_res = results.irf(${irfHorizon})\nprint(irf_res.orth_irfs)`
        : '';
      return `${prep}${sortLine}\nfrom statsmodels.tsa.api import VAR\nY_df = analysis_df[[${cols}]].astype(float)\n${resolvedModelName} = VAR(Y_df)\nresults = ${resolvedModelName}.fit(maxlags=${lags}, trend="${pyTrend}")\nprint(results.summary())\nprint(f"N = {int(results.nobs)}; AIC = {results.aic:.6f}; BIC = {results.bic:.6f}")${grangerBlock}${irfBlock}\n`;
    }

    const prep = buildReplicationDataPrep(prepSpec, 'stata', allVariables, includeDataLoader, [
      `* VAR(${lags}) replication script generated from the canonical analysis specification`,
    ]);
    const varOpts = [
      `lags(1/${lags})`,
      trend === 'none' ? 'noconstant' : '',
    ].filter(Boolean).join(' ');
    const irfBlock = irfHorizon > 0
      ? `\nirf create var_irf, step(${irfHorizon}) set(_var_irf, replace)\nirf table oirf, impulse(${seriesVars[0]}) response(${seriesVars[1]})`
      : '';
    return `${prep}\n${stataTsset}\nvar ${seriesVars.join(' ')}, ${varOpts}\nestat ic\nvargranger${irfBlock}\n`;
  }

  // GARCH(p, q)
  const [garchP, garchQ] = parseGarchOrder(spec.options.garchOrder);
  const meanModel = typeof spec.options.meanModel === 'string' && spec.options.meanModel.trim().toLowerCase() === 'zero'
    ? 'zero'
    : 'constant';
  const distribution = typeof spec.options.distribution === 'string' && ['t', 'std', 'student-t', 'student_t'].includes(spec.options.distribution.trim().toLowerCase())
    ? 't'
    : 'normal';
  const resolvedModelName = modelName || 'garch_model';

  if (language === 'r') {
    const prep = buildReplicationDataPrep(prepSpec, 'r', allVariables, includeDataLoader, [
      `# GARCH(${garchP}, ${garchQ}) replication script generated from the canonical analysis specification`,
      '# Requires rugarch. Install once if needed: install.packages("rugarch")',
    ]);
    const includeMean = meanModel === 'constant' ? 'TRUE' : 'FALSE';
    const distR = distribution === 't' ? 'std' : 'norm';
    return `${prep}${sortLine}\n\nlibrary(rugarch)\ny_series <- as.numeric(analysis_df[["${quoteReplicationValue(outcome)}"]])\ngarch_spec <- ugarchspec(variance.model = list(model = "sGARCH", garchOrder = c(${garchP}, ${garchQ})), mean.model = list(armaOrder = c(0, 0), include.mean = ${includeMean}), distribution.model = "${distR}")\n${resolvedModelName} <- ugarchfit(spec = garch_spec, data = y_series)\nshow(${resolvedModelName})\ncat(sprintf("N = %d\\nLog-likelihood = %.6f\\n", length(y_series), likelihood(${resolvedModelName})))\nprint(infocriteria(${resolvedModelName}))\n`;
  }

  if (language === 'python') {
    const prep = buildReplicationDataPrep(prepSpec, 'python', allVariables, includeDataLoader, [
      `# GARCH(${garchP}, ${garchQ}) replication script generated from the canonical analysis specification`,
      '# Requires arch. Install once if needed: pip install arch',
    ]);
    const meanPy = meanModel === 'constant' ? 'Constant' : 'Zero';
    const distPy = distribution === 't' ? 't' : 'normal';
    return `${prep}${sortLine}\nfrom arch import arch_model\ny_series = analysis_df["${quoteReplicationValue(outcome)}"].astype(float).reset_index(drop=True)\n# rescale=False prevents automatic series rescaling so omega matches R rugarch and Stata arch.\n${resolvedModelName} = arch_model(y_series, vol="Garch", p=${garchP}, q=${garchQ}, mean="${meanPy}", dist="${distPy}", rescale=False)\nresults = ${resolvedModelName}.fit(disp="off")\nprint(results.summary())\nprint(f"N = {int(results.nobs)}; AIC = {results.aic:.6f}; BIC = {results.bic:.6f}; Log-likelihood = {results.llf:.6f}")\n`;
  }

  const prep = buildReplicationDataPrep(prepSpec, 'stata', allVariables, includeDataLoader, [
    `* GARCH(${garchP}, ${garchQ}) replication script generated from the canonical analysis specification`,
  ]);
  const stataArchOpts = [
    garchP > 0 ? `arch(1/${garchP})` : '',
    garchQ > 0 ? `garch(1/${garchQ})` : '',
    meanModel === 'zero' ? 'noconstant' : '',
    distribution === 't' ? 'distribution(t)' : '',
  ].filter(Boolean).join(' ');
  return `${prep}\n${stataTsset}\narch ${outcome}, ${stataArchOpts}\nestat ic\n`;
}
