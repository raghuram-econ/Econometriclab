import { createCanonicalAnalysisSpec } from '../analysisSpec';
import { generateLimitedCountReplicationCode } from '../limitedCountCodegen';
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

describe('Limited Dependent and Count replication code generation and audit', () => {
  it('generates passing Logit and Probit scripts with AMEs, pseudo-R2, binaryMap, and cluster SEs', () => {
    const logitSpec = createCanonicalAnalysisSpec({
      module: 'limited',
      family: 'limited',
      estimator: 'logit',
      outcome: 'lfp',
      predictors: ['educ', 'exper', 'kidslt6'],
      datasetPath: 'Uploaded: fixtures\\mroz.csv',
      clusterVar: 'state_id',
      options: {
        binaryMap: { zero: 'no', one: 'yes' },
        missingCodes: [-999],
      },
    });

    const logitR = generateLimitedCountReplicationCode(logitSpec, 'r');
    expect(logitR).toContain('read.csv("fixtures/mroz.csv", check.names = FALSE)');
    expect(logitR).toContain('family = binomial(link = "logit")');
    expect(logitR).toContain('vcovCL');
    expect(logitR).toContain('mean(p_hat * (1 - p_hat))');

    const logitPy = generateLimitedCountReplicationCode(logitSpec, 'python');
    expect(logitPy).toContain('sm.Logit(Y, X, missing="raise")');
    expect(logitPy).toContain('get_margeff(at="overall")');
    expect(logitPy).toContain('cov_type="cluster"');

    const logitStata = generateLimitedCountReplicationCode(logitSpec, 'stata');
    expect(logitStata).toContain('import delimited using "fixtures/mroz.csv", clear varnames(1) case(preserve)');
    expect(logitStata).toContain('keep if !missing(lfp, educ, exper, kidslt6, state_id)');
    expect(logitStata).toContain('logit lfp educ exper kidslt6, vce(cluster state_id)');
    expect(logitStata).toContain('margins, dydx(*)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateLimitedCountReplicationCode(logitSpec, language), logitSpec);
    }

    const probitSpec = createCanonicalAnalysisSpec({
      module: 'glm',
      family: 'glm',
      estimator: 'probit',
      outcome: 'inlf',
      predictors: ['educ', 'age'],
      datasetPath: 'mroz.csv',
      robust: true,
      correction: 'HC1',
    });
    expect(generateLimitedCountReplicationCode(probitSpec, 'r')).toContain('family = binomial(link = "probit")');
    expect(generateLimitedCountReplicationCode(probitSpec, 'python')).toContain('sm.Probit(Y, X, missing="raise")');
    expect(generateLimitedCountReplicationCode(probitSpec, 'stata')).toContain('probit inlf educ age, vce(robust)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateLimitedCountReplicationCode(probitSpec, language), probitSpec);
    }
  });

  it('generates passing Proportional-Odds Ordered Logit scripts across R, Python, and Stata', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'limited',
      family: 'limited',
      estimator: 'ordered',
      outcome: 'credit_tier',
      predictors: ['income-gap', 'debt_ratio'],
      datasetPath: 'ordered_logit_reference.csv',
      options: { categories: [1, 2, 3, 4] },
    });

    const r = generateLimitedCountReplicationCode(spec, 'r');
    expect(r).toContain('ordered(analysis_df[["credit_tier"]], levels = c(1, 2, 3, 4))');
    expect(r).toContain('clm(credit_tier ~ `income-gap` + debt_ratio, data = analysis_df, link = "logit")');

    const py = generateLimitedCountReplicationCode(spec, 'python');
    expect(py).toContain('OrderedModel(y_ordered, analysis_df[["income-gap", "debt_ratio"]], distr="logit")');
    expect(py).toContain('transform_threshold_params');

    const stata = generateLimitedCountReplicationCode(spec, 'stata');
    expect(stata).toContain('ologit credit_tier income-gap debt_ratio');
    expect(stata).toContain('estat ic');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateLimitedCountReplicationCode(spec, language), spec);
    }
  });

  it('generates passing Type I Tobit scripts with custom left-censoring cutoff', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'limited',
      family: 'limited',
      estimator: 'tobit',
      outcome: 'hours',
      predictors: ['educ', 'age'],
      datasetPath: 'mroz.csv',
      options: { cutoff: 100 },
    });

    expect(generateLimitedCountReplicationCode(spec, 'r')).toContain('tobit(hours ~ educ + age, left = 100, data = analysis_df)');
    const py = generateLimitedCountReplicationCode(spec, 'python');
    expect(py).toContain('cutoff = 100');
    expect(py).toContain('def tobit_neg_loglik(theta):');
    expect(generateLimitedCountReplicationCode(spec, 'stata')).toContain('tobit hours educ age, ll(100)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateLimitedCountReplicationCode(spec, language), spec);
    }
  });

  it('generates passing Poisson and Negative Binomial count scripts with IRRs', () => {
    const poissonSpec = createCanonicalAnalysisSpec({
      module: 'glm',
      family: 'glm',
      estimator: 'poisson',
      outcome: 'y',
      predictors: ['x1', 'x2'],
      datasetPath: 'poisson_series.csv',
    });

    expect(generateLimitedCountReplicationCode(poissonSpec, 'r')).toContain('family = poisson(link = "log")');
    expect(generateLimitedCountReplicationCode(poissonSpec, 'python')).toContain('family=sm.families.Poisson()');
    expect(generateLimitedCountReplicationCode(poissonSpec, 'stata')).toContain('poisson y x1 x2');
    expect(generateLimitedCountReplicationCode(poissonSpec, 'stata')).toContain('poisson, irr');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateLimitedCountReplicationCode(poissonSpec, language), poissonSpec);
    }

    const negbinSpec = createCanonicalAnalysisSpec({
      module: 'glm',
      family: 'glm',
      estimator: 'negbin',
      outcome: 'y',
      predictors: ['x1', 'x2'],
      datasetPath: 'negbin_series.csv',
    });

    expect(generateLimitedCountReplicationCode(negbinSpec, 'r')).toContain('glm.nb(y ~ x1 + x2, data = analysis_df)');
    expect(generateLimitedCountReplicationCode(negbinSpec, 'r')).toContain('alpha (= 1/theta)');
    expect(generateLimitedCountReplicationCode(negbinSpec, 'python')).toContain('sm.NegativeBinomial(Y, X, missing="raise")');
    expect(generateLimitedCountReplicationCode(negbinSpec, 'stata')).toContain('nbreg y x1 x2');
    expect(generateLimitedCountReplicationCode(negbinSpec, 'stata')).toContain('nbreg, irr');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateLimitedCountReplicationCode(negbinSpec, language), negbinSpec);
    }
  });

  it('generates passing Heckman two-step scripts that preserve unselected rows in Stage 1', () => {
    const spec = createCanonicalAnalysisSpec({
      module: 'heckman',
      family: 'heckman',
      estimator: 'heckman',
      outcome: 'wage',
      predictors: ['educ', 'exper'],
      datasetPath: 'master.csv',
      options: {
        selection: 'employment',
        outcomeCovariates: ['educ', 'exper'],
        exclusions: ['distance_to_college', 'urban'],
      },
    });

    const r = generateLimitedCountReplicationCode(spec, 'r');
    expect(r).toContain('sel_vars <- c("employment", "educ", "exper", "distance_to_college", "urban")');
    expect(r).toContain('heckit(selection = selected_flag ~ educ + exper + distance_to_college + urban, outcome = wage ~ educ + exper');

    const py = generateLimitedCountReplicationCode(spec, 'python');
    expect(py).toContain('selection_df = df.dropna(subset=selection_cols).copy()');
    expect(py).toContain('inverse_mills');
    expect(py).toContain('Murphy-Topel');

    const stata = generateLimitedCountReplicationCode(spec, 'stata');
    expect(stata).toContain('keep if !missing(employment, educ, exper, distance_to_college, urban)');
    expect(stata).not.toContain('keep if !missing(wage');
    expect(stata).toContain('heckman wage educ exper, select(employment = educ exper distance_to_college urban) twostep');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateLimitedCountReplicationCode(spec, language), spec);
    }
  });

  it('catches OrderedModel constant injection and Tobit cutoff mismatches in auditReplicationCode', () => {
    const orderedSpec = createCanonicalAnalysisSpec({
      module: 'limited',
      family: 'limited',
      estimator: 'ordered',
      outcome: 'y',
      predictors: ['x1'],
      datasetPath: 'ordered.csv',
    });
    const badPyOrdered = `
import pandas as pd
import statsmodels.api as sm
from statsmodels.miscmodels.ordinal_model import OrderedModel
df = pd.read_csv("ordered.csv").dropna()
X = sm.add_constant(df[["x1"]])
res = OrderedModel(df["y"], X, distr="logit").fit()
`;
    const auditOrd = auditReplicationCode({ language: 'python', code: badPyOrdered, spec: orderedSpec });
    expect(auditOrd.find(c => c.label === 'Python OrderedModel no-constant check')?.passed).toBe(false);

    const tobitSpec = createCanonicalAnalysisSpec({
      module: 'limited',
      family: 'limited',
      estimator: 'tobit',
      outcome: 'y',
      predictors: ['x1'],
      datasetPath: 'tobit.csv',
      options: { cutoff: 50 },
    });
    const badStataTobit = `
import delimited using "tobit.csv", clear varnames(1) case(preserve)
keep if !missing(y, x1)
tobit y x1, ll(0)
`;
    const auditTob = auditReplicationCode({ language: 'stata', code: badStataTobit, spec: tobitSpec });
    expect(auditTob.find(c => c.label === 'Tobit censoring cutoff')?.passed).toBe(false);
  });
});
