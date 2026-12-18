import { createCanonicalAnalysisSpec } from '../analysisSpec';
import { auditReplicationCode, ReplicationLanguage } from '../codeAudit';
import { generatePanelReplicationCode } from '../panelCodegen';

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

describe('Panel replication code generation (FE, RE, Pooled OLS) and audit', () => {
  it('generates passing FE scripts across R, Python, and Stata for classical, robust, clustered, and two-way specs', () => {
    const feClassical = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'panel_fe',
      estimator: 'panel_fe',
      outcome: 'inv',
      predictors: ['value', 'capital'],
      datasetPath: 'Uploaded: fixtures\\grunfeld.csv',
      options: { panelId: 'firm', timeId: 'year', panelType: 'fe' },
    });

    const rClassical = generatePanelReplicationCode(feClassical, 'r');
    expect(rClassical).toContain('read.csv("fixtures/grunfeld.csv", check.names = FALSE)');
    expect(rClassical).toContain('complete.cases');
    expect(rClassical.indexOf('complete.cases')).toBeLessThan(rClassical.indexOf('pdata.frame'));
    expect(rClassical).toContain('plm(inv ~ value + capital, data = panel_df, model = "within")');
    expect(rClassical).not.toContain('cluster =');

    const pyClassical = generatePanelReplicationCode(feClassical, 'python');
    expect(pyClassical.indexOf('.dropna()')).toBeLessThan(pyClassical.indexOf('set_index'));
    expect(pyClassical).toContain('PanelOLS(Y_panel, X_panel, entity_effects=True)');
    expect(pyClassical).toContain('cov_type="unadjusted", debiased=True');

    const stataClassical = generatePanelReplicationCode(feClassical, 'stata');
    expect(stataClassical).toContain('import delimited using "fixtures/grunfeld.csv", clear varnames(1) case(preserve)');
    expect(stataClassical).toContain('keep if !missing(inv, value, capital, firm, year)');
    expect(stataClassical.indexOf('keep if !missing')).toBeLessThan(stataClassical.indexOf('xtset'));
    expect(stataClassical).toContain('capture confirm string variable firm');
    expect(stataClassical).toContain('encode firm, gen(_panel_id_num)');
    expect(stataClassical).toContain('xtreg inv value capital, fe');

    const feRobust = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'panel_fe',
      estimator: 'panel_fe',
      outcome: 'inv',
      predictors: ['value', 'capital'],
      datasetPath: 'grunfeld.csv',
      correction: 'HC3',
      options: { panelId: 'firm', timeId: 'year', panelType: 'fe' },
    });
    expect(generatePanelReplicationCode(feRobust, 'r')).toContain('plm::vcovHC(fe_model, type = "HC3")');
    expect(generatePanelReplicationCode(feRobust, 'python')).toContain('cov_type="robust", debiased=True');
    const stataRobust = generatePanelReplicationCode(feRobust, 'stata');
    expect(stataRobust).toContain('xtreg inv value capital, fe vce(robust)');
    expect(stataRobust).toContain('automatically clusters standard errors by the panel entity ID');

    const feClusteredEntity = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'panel_fe',
      estimator: 'panel_fe',
      outcome: 'inv',
      predictors: ['value', 'capital'],
      datasetPath: 'grunfeld.csv',
      clusterVar: 'firm',
      options: { panelId: 'firm', timeId: 'year', panelType: 'fe' },
    });
    expect(generatePanelReplicationCode(feClusteredEntity, 'r')).toContain('plm::vcovHC(fe_model, cluster = "group")');
    expect(generatePanelReplicationCode(feClusteredEntity, 'python')).toContain('cov_type="clustered", cluster_entity=True, debiased=True');
    expect(generatePanelReplicationCode(feClusteredEntity, 'stata')).toContain('xtreg inv value capital, fe vce(cluster firm)');

    const feTwoWayExternalCluster = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'panel_fe',
      estimator: 'panel_fe',
      outcome: 'inv',
      predictors: ['value', 'capital'],
      datasetPath: 'grunfeld.csv',
      clusterVar: 'sector',
      options: { panelId: 'firm', timeId: 'year', panelType: 'fe', timeEffects: true },
    });
    expect(generatePanelReplicationCode(feTwoWayExternalCluster, 'r')).toContain('effect = "twoways"');
    expect(generatePanelReplicationCode(feTwoWayExternalCluster, 'r')).toContain('sandwich::vcovCL');
    expect(generatePanelReplicationCode(feTwoWayExternalCluster, 'python')).toContain('entity_effects=True, time_effects=True');
    expect(generatePanelReplicationCode(feTwoWayExternalCluster, 'python')).toContain('clusters=panel_df["sector"]');
    expect(generatePanelReplicationCode(feTwoWayExternalCluster, 'stata')).toContain('xtreg inv value capital i.year, fe vce(cluster sector)');

    for (const spec of [feClassical, feRobust, feClusteredEntity, feTwoWayExternalCluster]) {
      for (const language of LANGUAGES) {
        expectAllChecksPassed(language, generatePanelReplicationCode(spec, language), spec);
      }
    }
  });

  it('generates passing RE scripts with Python intercept (add_constant) and Hausman test', () => {
    const reClassicalWithHausman = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'panel_re',
      estimator: 'panel_re',
      outcome: 'inv',
      predictors: ['value', 'capital'],
      datasetPath: 'grunfeld.csv',
      options: { panelId: 'firm', timeId: 'year', panelType: 're', includeHausman: true },
    });

    const rRe = generatePanelReplicationCode(reClassicalWithHausman, 'r');
    expect(rRe).toContain('model = "random", random.method = "swar"');
    expect(rRe).toContain('phtest(fe_model, re_model)');

    const pyRe = generatePanelReplicationCode(reClassicalWithHausman, 'python');
    expect(pyRe).toContain('sm.add_constant(panel_df[["value", "capital"]], has_constant="add")');
    expect(pyRe).toContain('RandomEffects(Y_panel, X_panel)');
    expect(pyRe).toContain('cov_type="unadjusted", debiased=True');
    expect(pyRe).toContain('Hausman');

    const stataRe = generatePanelReplicationCode(reClassicalWithHausman, 'stata');
    expect(stataRe).toContain('xtreg inv value capital, re');
    expect(stataRe).toContain('hausman fe_model re_model');

    const reRobust = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'panel_re',
      estimator: 're',
      outcome: 'inv',
      predictors: ['value', 'capital'],
      datasetPath: 'grunfeld.csv',
      robust: true,
      correction: 'HC1',
      options: { panelId: 'firm', timeId: 'year', panelType: 're' },
    });
    expect(generatePanelReplicationCode(reRobust, 'r')).toContain('plm::vcovHC(re_model, type = "HC1")');
    expect(generatePanelReplicationCode(reRobust, 'python')).toContain('cov_type="robust", debiased=True');
    expect(generatePanelReplicationCode(reRobust, 'stata')).toContain('xtreg inv value capital, re vce(robust)');

    const reClustered = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'panel_re',
      estimator: 'panel_re',
      outcome: 'inv',
      predictors: ['value', 'capital'],
      datasetPath: 'grunfeld.csv',
      clusterVar: 'firm',
      options: { panelId: 'firm', timeId: 'year', panelType: 're' },
    });
    expect(generatePanelReplicationCode(reClustered, 'r')).toContain('plm::vcovHC(re_model, cluster = "group")');
    expect(generatePanelReplicationCode(reClustered, 'python')).toContain('cov_type="clustered", cluster_entity=True, debiased=True');
    expect(generatePanelReplicationCode(reClustered, 'stata')).toContain('xtreg inv value capital, re vce(cluster firm)');

    for (const spec of [reClassicalWithHausman, reRobust, reClustered]) {
      for (const language of LANGUAGES) {
        expectAllChecksPassed(language, generatePanelReplicationCode(spec, language), spec);
      }
    }
  });

  it('generates passing Pooled OLS scripts, escapes non-syntactic R names, and handles missingCodes', () => {
    const pooledSpec = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'fe',
      estimator: 'pooled',
      outcome: 'inv',
      predictors: ['value', 'capital'],
      datasetPath: 'grunfeld.csv',
      options: { panelType: 'pooled', missingCodes: [-999] },
    });

    expect(generatePanelReplicationCode(pooledSpec, 'r')).toContain('lm(inv ~ value + capital, data = analysis_df)');
    expect(generatePanelReplicationCode(pooledSpec, 'python')).toContain('sm.OLS(Y, X, missing="raise")');
    expect(generatePanelReplicationCode(pooledSpec, 'stata')).toContain('regress inv value capital');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generatePanelReplicationCode(pooledSpec, language), pooledSpec);
    }

    const nonSyntacticFe = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'panel_fe',
      estimator: 'panel_fe',
      outcome: 'gross inv',
      predictors: ['market-value'],
      datasetPath: 'grunfeld.csv',
      options: { panelId: 'firm-id', timeId: 'year', panelType: 'fe', missingCodes: [-99] },
    });
    const rNonSyntactic = generatePanelReplicationCode(nonSyntacticFe, 'r');
    expect(rNonSyntactic).toContain('plm(`gross inv` ~ `market-value`');
    expect(rNonSyntactic).toContain('index = c("firm-id", "year")');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generatePanelReplicationCode(nonSyntacticFe, language), nonSyntacticFe);
    }
  });

  it('validates missing panelId/timeId and audits missing Python RE intercept or missing listwise drop', () => {
    const missingPanelIds = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'panel_fe',
      estimator: 'panel_fe',
      outcome: 'inv',
      predictors: ['value'],
      datasetPath: 'grunfeld.csv',
      options: { panelType: 'fe' },
    });
    expect(() => generatePanelReplicationCode(missingPanelIds, 'r')).toThrow(/panelId/i);

    const reSpec = createCanonicalAnalysisSpec({
      module: 'fe',
      family: 'panel_re',
      estimator: 'panel_re',
      outcome: 'inv',
      predictors: ['value', 'capital'],
      datasetPath: 'grunfeld.csv',
      options: { panelId: 'firm', timeId: 'year', panelType: 're' },
    });
    const pyMissingInterceptAndDropna = `
import pandas as pd
from linearmodels.panel import RandomEffects
df = pd.read_csv("grunfeld.csv")
panel_df = df.set_index(["firm", "year"])
re_model = RandomEffects(panel_df["inv"], panel_df[["value", "capital"]])
results = re_model.fit(cov_type="unadjusted", debiased=True)
`;
    const checks = auditReplicationCode({ language: 'python', code: pyMissingInterceptAndDropna, spec: reSpec });
    expect(checks.find(c => c.label === 'Python Random Effects intercept')?.passed).toBe(false);
    expect(checks.find(c => c.label === 'Consistent complete-case sample')?.passed).toBe(false);
  });
});
