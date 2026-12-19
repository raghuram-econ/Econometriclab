import { createCanonicalAnalysisSpec } from '../analysisSpec';
import { generateAdvancedTimeSeriesCode } from '../advancedTimeSeriesCodegen';
import { auditReplicationCode, ReplicationLanguage } from '../codeAudit';

const LANGUAGES: ReplicationLanguage[] = ['r', 'python', 'stata'];

function expectAllChecksPassed(
  language: ReplicationLanguage,
  code: string,
  spec: ReturnType<typeof createCanonicalAnalysisSpec>,
) {
  const checks = auditReplicationCode({ language, code, spec });
  const failed = checks.filter(check => !check.passed);
  expect(failed).toEqual([]);
}

describe('Advanced Time Series replication code generation and audit', () => {
  it('generates passing ADF, KPSS, and Phillips-Perron unit-root scripts across R, Python, and Stata', () => {
    const adfSpec = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'unit_root',
      estimator: 'unit_root',
      outcome: 'cpi',
      datasetPath: 'Uploaded: fixtures\\macro.csv',
      options: {
        testType: 'adf',
        lags: 2,
        trend: 'constant',
        timeId: 'date',
        missingCodes: [-999],
      },
    });

    const adfR = generateAdvancedTimeSeriesCode(adfSpec, 'r');
    expect(adfR).toContain('read.csv("fixtures/macro.csv", check.names = FALSE)');
    expect(adfR).toContain('complete.cases');
    expect(adfR).toContain('analysis_df <- analysis_df[order(analysis_df[["date"]]), , drop = FALSE]');
    expect(adfR).toContain('ur.df(y_series, type = "drift", lags = 2, selectlags = "Fixed")');

    const adfPy = generateAdvancedTimeSeriesCode(adfSpec, 'python');
    expect(adfPy).toContain('.dropna()');
    expect(adfPy).toContain('sort_values("date")');
    expect(adfPy).toContain('adfuller(y_series, maxlag=2, regression="c", autolag=None)');

    const adfStata = generateAdvancedTimeSeriesCode(adfSpec, 'stata');
    expect(adfStata).toContain('import delimited using "fixtures/macro.csv", clear varnames(1) case(preserve)');
    expect(adfStata).toContain('mvdecode _all, mv(-999)');
    expect(adfStata).toContain('keep if !missing(cpi, date)');
    expect(adfStata).toContain('tsset _t');
    expect(adfStata).toContain('dfuller cpi, lags(2)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateAdvancedTimeSeriesCode(adfSpec, language), adfSpec);
    }

    const kpssSpec = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'unit_root',
      estimator: 'unit_root',
      outcome: 'gdp',
      datasetPath: 'kpss_pp_series.csv',
      options: { testType: 'kpss', lags: 3, trend: 'trend' },
    });
    expect(generateAdvancedTimeSeriesCode(kpssSpec, 'r')).toContain('ur.kpss(y_series, type = "tau", use.lag = 3)');
    expect(generateAdvancedTimeSeriesCode(kpssSpec, 'python')).toContain('kpss(y_series, regression="ct", nlags=3)');
    const kpssStata = generateAdvancedTimeSeriesCode(kpssSpec, 'stata');
    expect(kpssStata).toContain('ssc install kpss');
    expect(kpssStata).toContain('kpss gdp, maxlag(3)');
    expect(kpssStata).not.toContain('notrend');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateAdvancedTimeSeriesCode(kpssSpec, language), kpssSpec);
    }

    const ppSpec = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'unit_root',
      estimator: 'unit_root',
      outcome: 'spread',
      datasetPath: 'kpss_pp_series.csv',
      options: { testType: 'pp', lags: 2, trend: 'none' },
    });
    expect(generateAdvancedTimeSeriesCode(ppSpec, 'r')).toContain('ur.pp(y_series, type = "Z-tau", model = "constant", use.lag = 2)');
    expect(generateAdvancedTimeSeriesCode(ppSpec, 'python')).toContain('PhillipsPerron(y_series, trend="n", lags=2)');
    expect(generateAdvancedTimeSeriesCode(ppSpec, 'stata')).toContain('pperron spread, noconstant lags(2)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateAdvancedTimeSeriesCode(ppSpec, language), ppSpec);
    }
  });

  it('generates passing Engle-Granger cointegration scripts with non-syntactic column names', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'cointegration',
      estimator: 'cointegration',
      outcome: 'real-gdp',
      predictors: ['cons-rate'],
      datasetPath: 'macro.csv',
      options: {
        lags: 2,
        trend: 'constant',
        seriesVars: ['real-gdp', 'cons-rate'],
      },
    });

    const r = generateAdvancedTimeSeriesCode(spec, 'r');
    expect(r).toContain('lm(`real-gdp` ~ `cons-rate`, data = analysis_df)');
    expect(r).toContain('MacKinnon');
    expect(r).toContain('ur.df(residuals(coint_ols), type = "none", lags = 2, selectlags = "Fixed")');

    const py = generateAdvancedTimeSeriesCode(spec, 'python');
    expect(py).toContain('coint(y_series, x_coint, trend="c", maxlag=2, autolag=None)');

    const stata = generateAdvancedTimeSeriesCode(spec, 'stata');
    expect(stata).toContain('ssc install egranger');
    expect(stata).toContain('egranger real-gdp cons-rate, lags(2)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateAdvancedTimeSeriesCode(spec, language), spec);
    }
  });

  it('reconciles Johansen lag conventions (K levels vs Python k_ar_diff = K - 1)', () => {
    const specK2 = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'johansen',
      estimator: 'johansen',
      outcome: 'y1',
      predictors: ['y2', 'y3'],
      datasetPath: 'var_series.csv',
      options: {
        seriesVars: ['y1', 'y2', 'y3'],
        lags: 2,
        trend: 'trend',
      },
    });

    expect(generateAdvancedTimeSeriesCode(specK2, 'r')).toContain('ca.jo(Y_mat, type = "trace", ecdet = "trend", K = 2)');
    expect(generateAdvancedTimeSeriesCode(specK2, 'python')).toContain('coint_johansen(Y_mat, det_order=1, k_ar_diff=1)');
    expect(generateAdvancedTimeSeriesCode(specK2, 'stata')).toContain('vecrank y1 y2 y3, lags(2) trend(trend)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateAdvancedTimeSeriesCode(specK2, language), specK2);
    }

    const specFromUiDiff = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'johansen',
      estimator: 'johansen',
      outcome: 'y1',
      predictors: ['y2'],
      datasetPath: 'var_series.csv',
      options: {
        seriesVars: ['y1', 'y2'],
        kArDiff: 2,
        trend: 'constant',
      },
    });
    expect(generateAdvancedTimeSeriesCode(specFromUiDiff, 'r')).toContain('K = 3');
    expect(generateAdvancedTimeSeriesCode(specFromUiDiff, 'python')).toContain('k_ar_diff=2');
    expect(generateAdvancedTimeSeriesCode(specFromUiDiff, 'stata')).toContain('lags(3)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateAdvancedTimeSeriesCode(specFromUiDiff, language), specFromUiDiff);
    }
  });

  it('generates passing VAR(2) scripts with Granger causality, IRF, and timeId sorting', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'var',
      estimator: 'var',
      outcome: 'inflation',
      predictors: ['unemployment'],
      datasetPath: 'var_series.csv',
      options: {
        seriesVars: ['inflation', 'unemployment'],
        lags: 2,
        trend: 'constant',
        timeId: 'quarter',
        includeGranger: true,
        irfHorizon: 8,
      },
    });

    const r = generateAdvancedTimeSeriesCode(spec, 'r');
    expect(r).toContain('VAR(Y_df, p = 2, type = "const")');
    expect(r).toContain('causality(var_model, cause = "inflation")');
    expect(r).toContain('irf(var_model, n.ahead = 8)');

    const py = generateAdvancedTimeSeriesCode(spec, 'python');
    expect(py).toContain('var_model.fit(maxlags=2, trend="c")');
    expect(py).toContain('results.test_causality("inflation", ["unemployment"])');
    expect(py).toContain('results.irf(8)');

    const stata = generateAdvancedTimeSeriesCode(spec, 'stata');
    expect(stata).toContain('sort quarter');
    expect(stata).toContain('var inflation unemployment, lags(1/2)');
    expect(stata).toContain('estat ic');
    expect(stata).toContain('vargranger');
    expect(stata).toContain('irf create var_irf, step(8)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateAdvancedTimeSeriesCode(spec, language), spec);
    }
  });

  it('generates passing GARCH(1,1) scripts for normal and Student-t errors with rescale=False', () => {
    const normalSpec = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'garch',
      estimator: 'garch',
      outcome: 'returns',
      datasetPath: 'garch_series.csv',
      options: {
        garchOrder: [1, 1],
        meanModel: 'constant',
        distribution: 'normal',
      },
    });

    expect(generateAdvancedTimeSeriesCode(normalSpec, 'r')).toContain('garchOrder = c(1, 1)');
    expect(generateAdvancedTimeSeriesCode(normalSpec, 'r')).toContain('distribution.model = "norm"');
    expect(generateAdvancedTimeSeriesCode(normalSpec, 'python')).toContain(
      'arch_model(y_series, vol="Garch", p=1, q=1, mean="Constant", dist="normal", rescale=False)',
    );
    expect(generateAdvancedTimeSeriesCode(normalSpec, 'stata')).toContain('arch returns, arch(1/1) garch(1/1)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateAdvancedTimeSeriesCode(normalSpec, language), normalSpec);
    }

    const tSpec = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'garch',
      estimator: 'garch',
      outcome: 'returns',
      datasetPath: 'garch_series.csv',
      options: {
        garchOrder: [1, 1],
        meanModel: 'zero',
        distribution: 't',
      },
    });

    const tR = generateAdvancedTimeSeriesCode(tSpec, 'r');
    expect(tR).toContain('include.mean = FALSE');
    expect(tR).toContain('distribution.model = "std"');

    const tPy = generateAdvancedTimeSeriesCode(tSpec, 'python');
    expect(tPy).toContain('mean="Zero", dist="t", rescale=False');

    const tStata = generateAdvancedTimeSeriesCode(tSpec, 'stata');
    expect(tStata).toContain('arch returns, arch(1/1) garch(1/1) noconstant distribution(t)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateAdvancedTimeSeriesCode(tSpec, language), tSpec);
    }
  });

  it('validates inputs cleanly and catches audit mismatches', () => {
    expect(() =>
      generateAdvancedTimeSeriesCode(
        createCanonicalAnalysisSpec({
          module: 'adv-timeseries',
          family: 'var',
          estimator: 'var',
          outcome: 'y1',
          options: { seriesVars: ['y1'], lags: 1 },
        }),
        'r',
      ),
    ).toThrow(/at least 2/i);

    expect(() =>
      generateAdvancedTimeSeriesCode(
        createCanonicalAnalysisSpec({
          module: 'adv-timeseries',
          family: 'johansen',
          estimator: 'johansen',
          outcome: 'y1',
          predictors: ['y2'],
          options: { seriesVars: ['y1', 'y2'], lags: 1 },
        }),
        'python',
      ),
    ).toThrow(/>= 2/i);

    expect(() =>
      generateAdvancedTimeSeriesCode(
        createCanonicalAnalysisSpec({
          module: 'adv-timeseries',
          family: 'garch',
          estimator: 'garch',
          outcome: 'r',
          options: { garchOrder: [0, 0] },
        }),
        'python',
      ),
    ).toThrow(/p \+ q >= 1/i);

    const garchSpec = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'garch',
      estimator: 'garch',
      outcome: 'returns',
      datasetPath: 'garch_series.csv',
      options: { garchOrder: [1, 1] },
    });
    const badPyGarch = `
import pandas as pd
from arch import arch_model
df = pd.read_csv("garch_series.csv")
analysis_df = df[["returns"]].dropna().copy()
res = arch_model(analysis_df["returns"], vol="Garch", p=1, q=1, mean="Constant", dist="normal").fit(disp="off")
`;
    const garchAudit = auditReplicationCode({ language: 'python', code: badPyGarch, spec: garchSpec });
    expect(garchAudit.find(c => c.label === 'Python GARCH rescale=False')?.passed).toBe(false);

    const johansenSpec = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'johansen',
      estimator: 'johansen',
      outcome: 'y1',
      predictors: ['y2'],
      datasetPath: 'var_series.csv',
      options: { seriesVars: ['y1', 'y2'], lags: 2 },
    });
    const badPyJohansen = `
import pandas as pd
from statsmodels.tsa.vector_ar.vecm import coint_johansen
df = pd.read_csv("var_series.csv")
analysis_df = df[["y1", "y2"]].dropna().copy()
res = coint_johansen(analysis_df[["y1", "y2"]].to_numpy(), det_order=0, k_ar_diff=2)
`;
    const johansenAudit = auditReplicationCode({ language: 'python', code: badPyJohansen, spec: johansenSpec });
    expect(johansenAudit.find(c => c.label === 'Johansen lag convention parity')?.passed).toBe(false);

    const badStataVar = `
import delimited using "var_series.csv", clear varnames(1) case(preserve)
keep if !missing(y1, y2)
* tsset _t
var y1 y2, lags(1/2)
`;
    const varSpec = createCanonicalAnalysisSpec({
      module: 'adv-timeseries',
      family: 'var',
      estimator: 'var',
      outcome: 'y1',
      predictors: ['y2'],
      datasetPath: 'var_series.csv',
      options: { seriesVars: ['y1', 'y2'], lags: 2 },
    });
    const varAudit = auditReplicationCode({ language: 'stata', code: badStataVar, spec: varSpec });
    expect(varAudit.find(c => c.label === 'Stata active tsset')?.passed).toBe(false);
  });
});
