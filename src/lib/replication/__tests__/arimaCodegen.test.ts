import { createCanonicalAnalysisSpec } from '../analysisSpec';
import { generateArimaReplicationCode } from '../arimaCodegen';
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

describe('ARIMA replication code generation and audit', () => {
  it('generates passing scripts for ARIMA(1,0,0) with constant/mean parity note and h-step forecast', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'arima',
      family: 'arima',
      estimator: 'arima',
      outcome: 'gdp_growth',
      datasetPath: 'Uploaded: fixtures\\macro.csv',
      options: { orders: [1, 0, 0], horizon: 12 },
    });

    const r = generateArimaReplicationCode(spec, 'r');
    expect(r).toContain('read.csv("fixtures/macro.csv", check.names = FALSE)');
    expect(r).toContain('complete.cases');
    expect(r).toContain('forecast::Arima(y_ts, order = c(1, 0, 0), include.mean = TRUE, method = "ML")');
    expect(r).toContain('forecast(arima_model, h = 12, level = c(95))');
    expect(r).toContain('Box.test');
    expect(r).toContain('structural mean');

    const py = generateArimaReplicationCode(spec, 'python');
    expect(py).toContain('.dropna()');
    expect(py).toContain('ARIMA(y_series, order=(1, 0, 0), trend="c")');
    expect(py).toContain('results.get_forecast(steps=12)');
    expect(py).toContain('summary_frame(alpha=0.05)');
    expect(py).toContain('acorr_ljungbox');

    const stata = generateArimaReplicationCode(spec, 'stata');
    expect(stata).toContain('import delimited using "fixtures/macro.csv", clear varnames(1) case(preserve)');
    expect(stata).toContain('keep if !missing(gdp_growth)');
    expect(stata).toContain('tsset _t');
    expect(stata).toContain('arima gdp_growth, arima(1,0,0)');
    expect(stata).not.toContain('noconstant');
    expect(stata).toContain('tsappend, add(12)');
    expect(stata).toContain('predict y_forecast, y');
    expect(stata).toContain('wntestq');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateArimaReplicationCode(spec, language), spec);
    }
  });

  it('reconciles d >= 1 no-drift default across R, Python, and Stata for ARIMA(1,1,1)', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'arima',
      family: 'arima',
      estimator: 'arima',
      outcome: 'cpi',
      datasetPath: 'cpi_series.csv',
      options: { orders: [1, 1, 1], horizon: 12 },
    });

    const r = generateArimaReplicationCode(spec, 'r');
    expect(r).toContain('order = c(1, 1, 1), include.drift = FALSE, method = "ML"');

    const py = generateArimaReplicationCode(spec, 'python');
    expect(py).toContain('order=(1, 1, 1), trend="n"');

    const stata = generateArimaReplicationCode(spec, 'stata');
    expect(stata).toContain('arima cpi, arima(1,1,1), noconstant');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateArimaReplicationCode(spec, language), spec);
    }
  });

  it('supports ARIMA(2,1,0) with timeId sorting, drift, custom missingCodes, and non-syntactic column names', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'arima',
      family: 'arima',
      estimator: 'arima',
      outcome: 'real-gdp',
      datasetPath: 'C:\\data\\quarterly.csv',
      options: {
        orders: [2, 1, 0],
        horizon: 12,
        timeId: 'quarter',
        includeDrift: true,
        missingCodes: [-999, -888],
      },
    });

    const r = generateArimaReplicationCode(spec, 'r');
    expect(r).toContain('analysis_df <- analysis_df[order(analysis_df[["quarter"]]), , drop = FALSE]');
    expect(r).toContain('analysis_df[["real-gdp"]]');
    expect(r).toContain('order = c(2, 1, 0), include.drift = TRUE, method = "ML"');
    expect(r).toContain('c(-999, -888)');

    const py = generateArimaReplicationCode(spec, 'python');
    expect(py).toContain('df.replace([-999, -888], np.nan, inplace=True)');
    expect(py).toContain('analysis_df = analysis_df.sort_values("quarter").reset_index(drop=True)');
    expect(py).toContain('order=(2, 1, 0), trend="t"');

    const stata = generateArimaReplicationCode(spec, 'stata');
    expect(stata).toContain('mvdecode _all, mv(-999 -888)');
    expect(stata).toContain('keep if !missing(real-gdp, quarter)');
    expect(stata).toContain('sort quarter');
    expect(stata).toContain('arima real-gdp, arima(2,1,0)');
    expect(stata).not.toContain('noconstant');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateArimaReplicationCode(spec, language), spec);
    }
  });

  it('validates orders/horizon and catches commented tsset, wrong order, or missing forecast in audit', () => {
    const invalidOrders = createCanonicalAnalysisSpec({
      module: 'arima',
      family: 'arima',
      estimator: 'arima',
      outcome: 'y',
      datasetPath: 'data.csv',
      options: { orders: [1, -1, 0] },
    });
    expect(() => generateArimaReplicationCode(invalidOrders, 'r')).toThrow(/non-negative integers/i);

    const spec = createCanonicalAnalysisSpec({
      module: 'arima',
      family: 'arima',
      estimator: 'arima',
      outcome: 'y',
      datasetPath: 'data.csv',
      options: { orders: [2, 1, 0], horizon: 12 },
    });

    const badStata = `
import delimited using "data.csv", clear varnames(1) case(preserve)
keep if !missing(y)
* tsset time_var
arima y, arima(1,1,0)
`;
    const stataChecks = auditReplicationCode({ language: 'stata', code: badStata, spec });
    expect(stataChecks.find(c => c.label === 'ARIMA (p, d, q) order')?.passed).toBe(false);
    expect(stataChecks.find(c => c.label === 'Stata active tsset')?.passed).toBe(false);
    expect(stataChecks.find(c => c.label === 'Out-of-sample forecast')?.passed).toBe(false);

    const pyWithoutForecast = `
import pandas as pd
from statsmodels.tsa.arima.model import ARIMA
df = pd.read_csv("data.csv")
analysis_df = df[["y"]].dropna().copy()
res = ARIMA(analysis_df["y"], order=(2, 1, 0), trend="n").fit()
`;
    const pyChecks = auditReplicationCode({ language: 'python', code: pyWithoutForecast, spec });
    expect(pyChecks.find(c => c.label === 'Out-of-sample forecast')?.passed).toBe(false);
  });
});
