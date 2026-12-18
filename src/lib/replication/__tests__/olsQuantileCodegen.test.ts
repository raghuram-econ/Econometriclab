import { createCanonicalAnalysisSpec } from '../analysisSpec';
import { auditReplicationCode, ReplicationLanguage } from '../codeAudit';
import { generateOlsReplicationCode } from '../olsCodegen';
import { generateQuantileReplicationCode } from '../quantileCodegen';

const LANGUAGES: ReplicationLanguage[] = ['r', 'python', 'stata'];

function expectAllChecksPassed(language: ReplicationLanguage, code: string, spec: ReturnType<typeof createCanonicalAnalysisSpec>) {
  const checks = auditReplicationCode({ language, code, spec });
  const failed = checks.filter(check => !check.passed);
  expect(failed).toEqual([]);
}

describe('createCanonicalAnalysisSpec normalization and inference resolution', () => {
  it('strips "Uploaded: " prefix and normalizes Windows backslashes in datasetPath', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'ols',
      family: 'ols',
      outcome: 'wage',
      predictors: ['educ', 'exper'],
      datasetPath: 'Uploaded: C:\\Users\\researcher\\data\\wage1.csv',
    });

    expect(spec.dataset.path).toBe('C:/Users/researcher/data/wage1.csv');
    expect(spec.dataset.format).toBe('csv');
  });

  it('infers robust mode from non-empty correction when robust is omitted and prioritizes clusterVar', () => {
    const robustFromCorrection = createCanonicalAnalysisSpec({
      module: 'ols',
      family: 'ols',
      outcome: 'y',
      predictors: ['x1'],
      correction: 'HC3',
    });
    expect(robustFromCorrection.inference).toEqual({
      mode: 'robust',
      correction: 'HC3',
      cluster: undefined,
    });

    const clusteredPriority = createCanonicalAnalysisSpec({
      module: 'ols',
      family: 'ols',
      outcome: 'y',
      predictors: ['x1'],
      robust: true,
      correction: 'HC3',
      clusterVar: 'state_id',
    });
    expect(clusteredPriority.inference).toEqual({
      mode: 'clustered',
      correction: 'HC3',
      cluster: 'state_id',
    });

    const classicalSentinel = createCanonicalAnalysisSpec({
      module: 'ols',
      family: 'ols',
      outcome: 'y',
      predictors: ['x1'],
      correction: 'None',
    });
    expect(classicalSentinel.inference.mode).toBe('classical');
    expect(classicalSentinel.inference.correction).toBeUndefined();
  });
});

describe('OLS replication code generation and audit', () => {
  it('generates passing scripts across R, Python, and Stata for classical, HC1, HC3, and clustered SEs', () => {
    const specs = [
      createCanonicalAnalysisSpec({
        module: 'ols',
        family: 'ols',
        outcome: 'TOTEMP',
        predictors: ['GNP', 'UNEMP'],
        datasetPath: 'Uploaded: fixtures\\longley.csv',
      }),
      createCanonicalAnalysisSpec({
        module: 'ols',
        family: 'ols',
        outcome: 'TOTEMP',
        predictors: ['GNP', 'UNEMP'],
        datasetPath: 'fixtures/longley.csv',
        correction: 'HC1',
      }),
      createCanonicalAnalysisSpec({
        module: 'ols',
        family: 'ols',
        outcome: 'TOTEMP',
        predictors: ['GNP', 'UNEMP'],
        datasetPath: 'fixtures/longley.csv',
        correction: 'HC3',
      }),
      createCanonicalAnalysisSpec({
        module: 'ols',
        family: 'ols',
        outcome: 'invest',
        predictors: ['value', 'capital'],
        datasetPath: 'fixtures/grunfeld.csv',
        clusterVar: 'firm',
      }),
    ];

    for (const spec of specs) {
      for (const language of LANGUAGES) {
        const code = generateOlsReplicationCode(spec, language);
        expectAllChecksPassed(language, code, spec);
      }
    }
  });

  it('fixes Stata comma-separated missing filter, varnames/case(preserve), and estat ic', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'ols',
      family: 'ols',
      outcome: 'TOTEMP',
      predictors: ['GNP', 'UNEMP'],
      datasetPath: 'longley.csv',
      correction: 'HC3',
    });

    const stata = generateOlsReplicationCode(spec, 'stata');
    expect(stata).toContain('import delimited using "longley.csv", clear varnames(1) case(preserve)');
    expect(stata).toContain('keep if !missing(TOTEMP, GNP, UNEMP)');
    expect(stata).toContain('regress TOTEMP GNP UNEMP, vce(hc3)');
    expect(stata).toContain('estat ic');

    const python = generateOlsReplicationCode(spec, 'python');
    expect(python).toContain('cov_type="HC3", use_t=True');

    const r = generateOlsReplicationCode(spec, 'r');
    expect(r).toContain('hc_type <- "HC3"');
    expect(r).toContain('vcov_hc <-');
    expect(r).toContain('AIC (comparable)');
  });

  it('handles custom missingCodes and escapes non-syntactic R column names with backticks', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'ols',
      family: 'ols',
      outcome: 'gross income',
      predictors: ['tax-rate', 'hours_worked'],
      datasetPath: 'Uploaded: C:\\data\\survey.csv',
      correction: 'HC1',
      options: { missingCodes: [-999, -888] },
    });

    const r = generateOlsReplicationCode(spec, 'r');
    expect(r).toContain('read.csv("C:/data/survey.csv", check.names = FALSE)');
    expect(r).toContain('c(-999, -888)');
    expect(r).toContain('lm(`gross income` ~ `tax-rate` + hours_worked, data = analysis_df)');

    const python = generateOlsReplicationCode(spec, 'python');
    expect(python).toContain('df.replace([-999, -888], np.nan, inplace=True)');

    const stata = generateOlsReplicationCode(spec, 'stata');
    expect(stata).toContain('mvdecode _all, mv(-999 -888)');
    expect(stata).toContain('keep if !missing(gross income, tax-rate, hours_worked)');

    for (const language of LANGUAGES) {
      const code = generateOlsReplicationCode(spec, language);
      expectAllChecksPassed(language, code, spec);
    }
  });
});

describe('Quantile regression code generation and audit', () => {
  it.each([0.25, 0.5, 0.75])('generates passing scripts for tau = %s across R, Python, and Stata', (tau) => {
    const spec = createCanonicalAnalysisSpec({
      module: 'ols',
      family: 'quantile',
      estimator: 'quantile',
      outcome: 'foodexp',
      predictors: ['income'],
      datasetPath: 'Uploaded: fixtures\\engel.csv',
      options: { tau, missingCodes: [-99] },
    });

    const r = generateQuantileReplicationCode(spec, 'r');
    expect(r).toContain('complete.cases');
    expect(r).toContain(`quantreg::rq(foodexp ~ income, tau = ${tau}, data = analysis_df)`);
    expect(r).toContain('se = "nid"');
    expect(r).toContain('1 - qr_model$rho / null_qr_model$rho');

    const python = generateQuantileReplicationCode(spec, 'python');
    expect(python).toContain('.dropna()');
    expect(python).toContain(`sm.QuantReg(Y, X)`);
    expect(python).toContain(`fit(q=${tau}, vcov="robust", max_iter=2000, p_tol=1e-8)`);
    expect(python).toContain('results.prsquared');

    const stata = generateQuantileReplicationCode(spec, 'stata');
    expect(stata).toContain('import delimited using "fixtures/engel.csv", clear varnames(1) case(preserve)');
    expect(stata).toContain('mvdecode _all, mv(-99)');
    expect(stata).toContain('keep if !missing(foodexp, income)');
    expect(stata).toContain(`qreg foodexp income, quantile(${tau}) vce(robust)`);

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateQuantileReplicationCode(spec, language), spec);
    }
  });

  it('supports seeded bootstrap quantile SEs and backtick-escaped R column names', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'ols',
      family: 'quantile',
      estimator: 'quantile',
      outcome: 'food exp',
      predictors: ['net-income'],
      datasetPath: 'engel.csv',
      options: { tau: 0.5, quantileSe: 'boot', bootstrapReps: 500, seed: 123 },
    });

    const r = generateQuantileReplicationCode(spec, 'r');
    expect(r).toContain('set.seed(123)');
    expect(r).toContain('summary(qr_model, se = "boot", R = 500)');
    expect(r).toContain('quantreg::rq(`food exp` ~ `net-income`, tau = 0.5, data = analysis_df)');

    const stata = generateQuantileReplicationCode(spec, 'stata');
    expect(stata).toContain('set seed 123');
    expect(stata).toContain('bsqreg food exp net-income, quantile(0.5) reps(500)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateQuantileReplicationCode(spec, language), spec);
    }
  });
});

describe('codeAudit accuracy and inline comment stripping', () => {
  it('reports a clear failure detail when expected estimator syntax is missing or only in inline comments', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'ols',
      family: 'ols',
      outcome: 'y',
      predictors: ['x1'],
      datasetPath: 'data.csv',
    });

    const rWithCommentedEstimator = `
df <- read.csv("data.csv", check.names = FALSE)
analysis_df <- df[complete.cases(df[, c("y", "x1")]), ]
x <- 1 # lm(y ~ x1, data = analysis_df)
`;
    const rChecks = auditReplicationCode({ language: 'r', code: rWithCommentedEstimator, spec });
    const estimatorCheck = rChecks.find(c => c.label === 'Estimator syntax');
    expect(estimatorCheck?.passed).toBe(false);
    expect(estimatorCheck?.detail).not.toBe('Expected estimator command was found.');

    const stataWithInlineAndBlockComments = `
import delimited using "data.csv", clear varnames(1) case(preserve)
/* block comment */ keep if !missing(y, x1) // inline comment
regress y x1 // inline comment
`;
    expectAllChecksPassed('stata', stataWithInlineAndBlockComments, spec);
  });

  it('requires listwise filtering for both OLS and Quantile scripts', () => {
    const qSpec = createCanonicalAnalysisSpec({
      module: 'ols',
      family: 'quantile',
      estimator: 'quantile',
      outcome: 'y',
      predictors: ['x1'],
      datasetPath: 'data.csv',
      options: { tau: 0.5 },
    });

    const pyWithoutDropna = `
import pandas as pd
import statsmodels.api as sm
df = pd.read_csv("data.csv")
Y = df["y"]
X = sm.add_constant(df[["x1"]])
res = sm.QuantReg(Y, X).fit(q=0.5, vcov="robust")
`;
    const checks = auditReplicationCode({ language: 'python', code: pyWithoutDropna, spec: qSpec });
    const sampleCheck = checks.find(c => c.label === 'Consistent complete-case sample');
    expect(sampleCheck?.passed).toBe(false);
  });
});
