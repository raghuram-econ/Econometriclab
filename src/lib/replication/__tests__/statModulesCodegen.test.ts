import { createCanonicalAnalysisSpec } from '../analysisSpec';
import { generateStatModuleReplicationCode } from '../statModulesCodegen';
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

describe('Regularization, Survival, PCA, and Statistical Tests codegen and audit', () => {
  it('generates passing Ridge, LASSO, and Elastic Net scripts with glmnet Ridge lambda scaling', () => {
    const ridgeSpec = createCanonicalAnalysisSpec({
      module: 'regularization',
      family: 'ridge',
      estimator: 'ridge',
      outcome: 'y',
      predictors: ['x1', 'x2', 'x3', 'x4'],
      datasetPath: 'Uploaded: fixtures\\penalized_series.csv',
      options: { lambda: 5.0, alpha: 0 },
    });
    expect(generateStatModuleReplicationCode(ridgeSpec, 'r')).toContain('lambda = 5 / nrow(analysis_df)');
    expect(generateStatModuleReplicationCode(ridgeSpec, 'r')).toContain('standardize = FALSE');
    expect(generateStatModuleReplicationCode(ridgeSpec, 'python')).toContain('Ridge(alpha=5)');
    for (const lang of LANGUAGES) {
      expectAllChecksPassed(lang, generateStatModuleReplicationCode(ridgeSpec, lang), ridgeSpec);
    }

    const lassoSpec = createCanonicalAnalysisSpec({
      module: 'regularization',
      family: 'lasso',
      estimator: 'lasso',
      outcome: 'y',
      predictors: ['x1', 'x2'],
      datasetPath: 'penalized_series.csv',
      options: { lambda: 0.3, alpha: 1 },
    });
    expect(generateStatModuleReplicationCode(lassoSpec, 'r')).toContain('standardize = TRUE');
    expect(generateStatModuleReplicationCode(lassoSpec, 'python')).toContain('StandardScaler()');
    for (const lang of LANGUAGES) {
      expectAllChecksPassed(lang, generateStatModuleReplicationCode(lassoSpec, lang), lassoSpec);
    }

    const enSpec = createCanonicalAnalysisSpec({
      module: 'regularization',
      family: 'elasticnet',
      estimator: 'elasticnet',
      outcome: 'y',
      predictors: ['x1', 'x2'],
      datasetPath: 'penalized_series.csv',
      options: { lambda: 0.3, alpha: 0.5 },
    });
    for (const lang of LANGUAGES) {
      expectAllChecksPassed(lang, generateStatModuleReplicationCode(enSpec, lang), enSpec);
    }
  });

  it('generates passing Kaplan-Meier and Cox PH scripts across R, Python, and Stata', () => {
    const kmSpec = createCanonicalAnalysisSpec({
      module: 'survival',
      family: 'kaplan_meier',
      estimator: 'kaplan_meier',
      outcome: 'exper',
      predictors: ['employment'],
      datasetPath: 'master.csv',
      options: { timeVar: 'exper', eventVar: 'employment', groupVar: 'training' },
    });
    for (const lang of LANGUAGES) {
      expectAllChecksPassed(lang, generateStatModuleReplicationCode(kmSpec, lang), kmSpec);
    }

    const coxSpec = createCanonicalAnalysisSpec({
      module: 'survival',
      family: 'survival_cox',
      estimator: 'survival_cox',
      outcome: 'exper',
      predictors: ['employment', 'educ', 'age'],
      datasetPath: 'master.csv',
      options: { timeVar: 'exper', eventVar: 'employment', covariates: ['educ', 'age'] },
    });
    expect(generateStatModuleReplicationCode(coxSpec, 'r')).toContain('ties = "efron"');
    expect(generateStatModuleReplicationCode(coxSpec, 'stata')).toContain('efron');
    for (const lang of LANGUAGES) {
      expectAllChecksPassed(lang, generateStatModuleReplicationCode(coxSpec, lang), coxSpec);
    }
  });

  it('generates passing PCA scripts with factor loadings', () => {
    const pcaSpec = createCanonicalAnalysisSpec({
      module: 'factor',
      family: 'pca',
      estimator: 'pca',
      outcome: 'wage',
      predictors: ['educ', 'exper', 'age'],
      datasetPath: 'master.csv',
      options: { variables: ['wage', 'educ', 'exper', 'age'] },
    });
    expect(generateStatModuleReplicationCode(pcaSpec, 'r')).toContain('diag(sqrt(pmax(values, 0)))');
    expect(generateStatModuleReplicationCode(pcaSpec, 'python')).toContain('np.sqrt(np.maximum(values, 0))');
    for (const lang of LANGUAGES) {
      expectAllChecksPassed(lang, generateStatModuleReplicationCode(pcaSpec, lang), pcaSpec);
    }
  });

  it('generates passing JB, DW, Ramsey RESET, ANOVA, Two-way ANOVA, and Chi-square scripts', () => {
    const specs = [
      createCanonicalAnalysisSpec({
        module: 'stat-tests',
        family: 'jarque_bera',
        estimator: 'jarque_bera',
        outcome: 'wage',
        predictors: [],
        datasetPath: 'master.csv',
      }),
      createCanonicalAnalysisSpec({
        module: 'stat-tests',
        family: 'durbin_watson',
        estimator: 'durbin_watson',
        outcome: 'wage',
        predictors: ['educ'],
        datasetPath: 'master.csv',
      }),
      createCanonicalAnalysisSpec({
        module: 'stat-tests',
        family: 'ramsey_reset',
        estimator: 'ramsey_reset',
        outcome: 'wage',
        predictors: ['educ'],
        datasetPath: 'master.csv',
      }),
      createCanonicalAnalysisSpec({
        module: 'stat-tests',
        family: 'anova',
        estimator: 'anova',
        outcome: 'wage',
        predictors: ['training'],
        datasetPath: 'master.csv',
        options: { factor: 'training' },
      }),
      createCanonicalAnalysisSpec({
        module: 'stat-tests',
        family: 'two_way_anova',
        estimator: 'two_way_anova',
        outcome: 'wage',
        predictors: ['training', 'female'],
        datasetPath: 'master.csv',
        options: { factorA: 'training', factorB: 'female' },
      }),
      createCanonicalAnalysisSpec({
        module: 'stat-tests',
        family: 'chi_square',
        estimator: 'chi_square',
        outcome: 'training',
        predictors: ['female'],
        datasetPath: 'master.csv',
        options: { rowVariable: 'training', columnVariable: 'female' },
      }),
    ];

    for (const spec of specs) {
      for (const lang of LANGUAGES) {
        expectAllChecksPassed(lang, generateStatModuleReplicationCode(spec, lang), spec);
      }
    }
  });
});
