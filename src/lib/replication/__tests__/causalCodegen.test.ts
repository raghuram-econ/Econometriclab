import { createCanonicalAnalysisSpec } from '../analysisSpec';
import { generateCausalReplicationCode } from '../causalCodegen';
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

describe('Causal Inference & Treatment Effects replication codegen and audit', () => {
  it('generates passing IV / 2SLS scripts across classical, robust, and clustered modes', () => {
    const classicalSpec = createCanonicalAnalysisSpec({
      module: 'causal',
      family: 'causal',
      estimator: 'iv',
      outcome: 'hearnw',
      predictors: ['educw', 'exper'],
      datasetPath: 'Uploaded: fixtures\\mroz_iv.csv',
      options: {
        ivEndogenous: 'educw',
        ivControls: ['exper'],
        ivInstrument: 'educwm',
        instruments: ['educwm'],
        missingCodes: [-999],
      },
    });

    const rClassical = generateCausalReplicationCode(classicalSpec, 'r');
    expect(rClassical).toContain('read.csv("fixtures/mroz_iv.csv", check.names = FALSE)');
    expect(rClassical).toContain('ivreg(hearnw ~ educw + exper | educwm + exper, data = analysis_df)');
    expect(rClassical).toContain('summary(causal_model, diagnostics = TRUE)');

    const pyClassical = generateCausalReplicationCode(classicalSpec, 'python');
    expect(pyClassical).toContain('IV2SLS(');
    expect(pyClassical).toContain('cov_type="unadjusted", debiased=True');

    const stataClassical = generateCausalReplicationCode(classicalSpec, 'stata');
    expect(stataClassical).toContain('import delimited using "fixtures/mroz_iv.csv", clear varnames(1) case(preserve)');
    expect(stataClassical).toContain('keep if !missing(hearnw, educw, exper, educwm)');
    expect(stataClassical).toContain('ivregress 2sls hearnw exper (educw = educwm)');

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(classicalSpec, language), classicalSpec);
    }

    const clusterSpec = createCanonicalAnalysisSpec({
      module: 'causal',
      family: 'causal',
      estimator: 'iv',
      outcome: 'lwage',
      predictors: ['educ', 'exper'],
      datasetPath: 'card.csv',
      clusterVar: 'region',
      options: {
        ivEndogenous: 'educ',
        ivControls: ['exper'],
        instruments: ['nearc4'],
      },
    });

    expect(generateCausalReplicationCode(clusterSpec, 'r')).toContain('vcovCL');
    expect(generateCausalReplicationCode(clusterSpec, 'python')).toContain('cov_type="clustered"');
    expect(generateCausalReplicationCode(clusterSpec, 'python')).toContain('debiased=True');
    expect(generateCausalReplicationCode(clusterSpec, 'stata')).toContain('vce(cluster region)');
    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(clusterSpec, language), clusterSpec);
    }
  });

  it('generates passing Simple 2x2 DiD scripts with HC1 and clustered SEs', () => {
    const didHc1Spec = createCanonicalAnalysisSpec({
      module: 'causal',
      family: 'causal',
      estimator: 'did',
      outcome: 'y',
      predictors: ['x'],
      datasetPath: 'did_synthetic.csv',
      robust: true,
      correction: 'HC1',
      options: {
        didTreatment: 'treated',
        didTime: 'post',
        didControls: ['x'],
      },
    });

    expect(generateCausalReplicationCode(didHc1Spec, 'r')).toContain('vcovHC(causal_model, type = "HC1")');
    expect(generateCausalReplicationCode(didHc1Spec, 'python')).toContain('cov_type="HC1", use_t=True');
    expect(generateCausalReplicationCode(didHc1Spec, 'stata')).toContain('regress y treated post treated_post x, vce(robust)');
    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(didHc1Spec, language), didHc1Spec);
    }

    const didClusterSpec = createCanonicalAnalysisSpec({
      module: 'causal',
      family: 'causal',
      estimator: 'did',
      outcome: 'y',
      predictors: ['x'],
      datasetPath: 'did_synthetic.csv',
      clusterVar: 'unit',
      options: {
        didTreatment: 'treated',
        didTime: 'post',
        didControls: ['x'],
      },
    });

    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(didClusterSpec, language), didClusterSpec);
    }
  });

  it('generates passing Staggered DiD (Callaway-Sant\'Anna) scripts for both control groups', () => {
    for (const cg of ['nevertreated', 'notyettreated'] as const) {
      const spec = createCanonicalAnalysisSpec({
        module: 'causal',
        family: 'causal',
        estimator: 'staggered_did',
        outcome: 'y',
        predictors: [],
        datasetPath: 'staggered_did_panel.csv',
        options: {
          sdidId: 'id',
          sdidTime: 'year',
          sdidGroup: 'g',
          sdidControlGroup: cg,
        },
      });

      expect(generateCausalReplicationCode(spec, 'r')).toContain(`control_group = "${cg}"`);
      expect(generateCausalReplicationCode(spec, 'python')).toContain(`control_group=["${cg}"]`);
      if (cg === 'notyettreated') {
        expect(generateCausalReplicationCode(spec, 'stata')).toContain('notyet');
      } else {
        expect(generateCausalReplicationCode(spec, 'stata')).not.toContain('notyet');
      }
      for (const language of LANGUAGES) {
        expectAllChecksPassed(language, generateCausalReplicationCode(spec, language), spec);
      }
    }
  });

  it('generates passing Sharp/Fuzzy RD scripts across browser and rdrobust engines', () => {
    const sharpBrowser = createCanonicalAnalysisSpec({
      module: 'causal',
      family: 'causal',
      estimator: 'rd',
      outcome: 'score',
      predictors: [],
      datasetPath: 'rd_sample.csv',
      options: {
        rdRunning: 'test_x',
        rdDesign: 'sharp',
        rdEngine: 'browser',
        rdCutoff: 50,
        rdBandwidth: 10,
        rdPolynomial: 'quadratic',
      },
    });
    expect(generateCausalReplicationCode(sharpBrowser, 'r')).toContain('r_centered_sq');
    expect(generateCausalReplicationCode(sharpBrowser, 'python')).toContain('r_centered_sq');
    expect(generateCausalReplicationCode(sharpBrowser, 'stata')).toContain('r_centered_sq');
    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(sharpBrowser, language), sharpBrowser);
    }

    const fuzzyBrowser = createCanonicalAnalysisSpec({
      module: 'causal',
      family: 'causal',
      estimator: 'rd',
      outcome: 'score',
      predictors: [],
      datasetPath: 'rd_fuzzy.csv',
      options: {
        rdRunning: 'income',
        rdTreatment: 'enrolled',
        rdDesign: 'fuzzy',
        rdEngine: 'browser',
        rdCutoff: 0,
        rdBandwidth: 1.5,
      },
    });
    expect(generateCausalReplicationCode(fuzzyBrowser, 'r')).toContain('ivreg(score ~ enrolled + x_tilde | d_above + x_tilde');
    expect(generateCausalReplicationCode(fuzzyBrowser, 'python')).toContain('IV2SLS(');
    expect(generateCausalReplicationCode(fuzzyBrowser, 'stata')).toContain('ivregress 2sls score x_tilde (enrolled = d_above)');
    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(fuzzyBrowser, language), fuzzyBrowser);
    }

    const fuzzyRdrobust = createCanonicalAnalysisSpec({
      module: 'causal',
      family: 'causal',
      estimator: 'rd',
      outcome: 'score',
      predictors: [],
      datasetPath: 'rd_fuzzy.csv',
      options: {
        rdRunning: 'income',
        rdTreatment: 'enrolled',
        rdDesign: 'fuzzy',
        rdEngine: 'python',
        rdCutoff: 0,
      },
    });
    expect(generateCausalReplicationCode(fuzzyRdrobust, 'r')).toContain('rdrobust(');
    expect(generateCausalReplicationCode(fuzzyRdrobust, 'r')).toContain('fuzzy =');
    expect(generateCausalReplicationCode(fuzzyRdrobust, 'python')).toContain('fuzzy=');
    expect(generateCausalReplicationCode(fuzzyRdrobust, 'stata')).toContain('fuzzy(enrolled)');
    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(fuzzyRdrobust, language), fuzzyRdrobust);
    }
  });

  it('generates passing Difference and System Dynamic Panel GMM scripts', () => {
    const diffGmm = createCanonicalAnalysisSpec({
      module: 'causal',
      family: 'causal',
      estimator: 'gmm',
      outcome: 'n',
      predictors: ['w', 'k'],
      datasetPath: 'abdata.csv',
      options: {
        gmmType: 'difference',
        gmmEntity: 'id',
        gmmTime: 'year',
      },
    });
    expect(generateCausalReplicationCode(diffGmm, 'python')).toContain('IVGMM(');
    expect(generateCausalReplicationCode(diffGmm, 'stata')).toContain('ivregress gmm dy');
    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(diffGmm, language), diffGmm);
    }

    const sysGmm = createCanonicalAnalysisSpec({
      module: 'causal',
      family: 'causal',
      estimator: 'gmm',
      outcome: 'n',
      predictors: ['w', 'k'],
      datasetPath: 'abdata.csv',
      options: {
        gmmType: 'system',
        gmmEntity: 'id',
        gmmTime: 'year',
      },
    });
    expect(generateCausalReplicationCode(sysGmm, 'r')).toContain('effect = "individual"');
    expect(generateCausalReplicationCode(sysGmm, 'python')).toContain('regression.abond');
    expect(generateCausalReplicationCode(sysGmm, 'stata')).toContain('xtabond2 n L.n w k, gmm(n, lag(2 .)) iv(w k) system onestep');
    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(sysGmm, language), sysGmm);
    }
  });

  it('generates passing Synthetic Control and Propensity Score Matching scripts', () => {
    const synthSpec = createCanonicalAnalysisSpec({
      module: 'causal',
      family: 'causal',
      estimator: 'synthetic_control',
      outcome: 'outcome',
      predictors: [],
      datasetPath: 'synthetic_control_panel.csv',
      options: {
        scUnitVar: 'unit',
        scTimeVar: 'year',
        scTreatedUnit: 'Treated',
        controlUnits: ['D1', 'D2', 'D3', 'D4', 'D5'],
        scPreStart: 2000,
        scPreEnd: 2009,
        scPostEnd: 2014,
      },
    });
    expect(generateCausalReplicationCode(synthSpec, 'r')).toContain('time.plot = 2000:2014');
    expect(generateCausalReplicationCode(synthSpec, 'python')).toContain('time_optimize_ssr=range(2000, 2009 + 1)');
    expect(generateCausalReplicationCode(synthSpec, 'stata')).toContain('trperiod(2010)');
    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(synthSpec, language), synthSpec);
    }

    const matchingSpec = createCanonicalAnalysisSpec({
      module: 'treatment',
      family: 'matching',
      estimator: 'matching',
      outcome: 'wage',
      predictors: ['educ', 'age-gap'],
      datasetPath: 'psm_master.csv',
      options: {
        treatment: 'training',
        covariates: ['educ', 'age-gap'],
      },
    });
    expect(generateCausalReplicationCode(matchingSpec, 'r')).toContain('matchit(._treat ~ educ + `age-gap`');
    expect(generateCausalReplicationCode(matchingSpec, 'python')).toContain('NearestNeighbors(n_neighbors=1)');
    expect(generateCausalReplicationCode(matchingSpec, 'stata')).toContain('psmatch2 _treat educ age-gap, outcome(wage)');
    for (const language of LANGUAGES) {
      expectAllChecksPassed(language, generateCausalReplicationCode(matchingSpec, language), matchingSpec);
    }
  });
});
