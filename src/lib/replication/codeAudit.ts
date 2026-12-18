export type ReplicationLanguage = 'r' | 'python' | 'stata';
import { CanonicalAnalysisSpec } from './analysisSpec';

export interface ReplicationCodeCheck {
  label: string;
  passed: boolean;
  detail: string;
}

export interface ReplicationCodeAuditInput {
  language: ReplicationLanguage;
  code: string;
  spec: CanonicalAnalysisSpec;
}

const estimatorPatterns: Record<string, Record<ReplicationLanguage, RegExp>> = {
  ols: {
    r: /\blm\s*\(/i,
    python: /\b(?:sm\.)?OLS\s*\(/i,
    stata: /^\s*regress\s+/im,
  },
  quantile: {
    r: /\brq\s*\(/i,
    python: /\bquantreg\s*\(/i,
    stata: /^\s*(?:qreg|bsqreg)\s+/im,
  },
  fe: {
    r: /\b(?:feols|plm)\s*\(/i,
    python: /\bPanelOLS\s*\(/i,
    stata: /^\s*xtreg\s+.*?,\s*fe\b/im,
  },
  panel_fe: {
    r: /\b(?:feols|plm)\s*\(/i,
    python: /\bPanelOLS\s*\(/i,
    stata: /^\s*xtreg\s+.*?,\s*fe\b/im,
  },
  panel_re: {
    r: /\bplm\s*\(/i,
    python: /\bRandomEffects\s*\(/i,
    stata: /^\s*xtreg\s+.*?,\s*re\b/im,
  },
  arima: {
    r: /\b(?:Arima|arima)\s*\(/i,
    python: /\bARIMA\s*\(/i,
    stata: /^\s*arima\s+/im,
  },
  logit: {
    r: /\b(?:glm\s*\([^\n]*binomial|Logit)\b/i,
    python: /\b(?:sm\.)?Logit\s*\(/i,
    stata: /^\s*logit\s+/im,
  },
  probit: {
    r: /\b(?:probit|glm\s*\([^\n]*probit)\b/i,
    python: /\b(?:sm\.)?Probit\s*\(/i,
    stata: /^\s*probit\s+/im,
  },
  iv: {
    r: /\b(?:ivreg|ivreg2|feols)\s*\(/i,
    python: /\bIV2SLS\s*\(/i,
    stata: /^\s*ivregress\s+2sls\s+/im,
  },
  did: {
    r: /\b(?:lm|feols)\s*\(/i,
    python: /\b(?:OLS|PanelOLS|did)\b/i,
    stata: /^\s*(?:regress|xtreg)\s+/im,
  },
  rd: {
    r: /\b(?:rdrobust|lm)\s*\(/i,
    python: /\brdrobust\s*\(/i,
    stata: /^\s*(?:rdrobust|regress)\s+/im,
  },
  gmm: {
    r: /\bpgmm\s*\(/i,
    python: /\b(?:ArellanoBond|DynamicPanelGMM)\b/i,
    stata: /^\s*(?:xtabond2|xtabond)\s+/im,
  },
  poisson: {
    r: /\bglm\s*\([^\n]*poisson/i,
    python: /\b(?:Poisson|families\.Poisson)\s*\(/i,
    stata: /^\s*poisson\s+/im,
  },
  negbin: {
    r: /\b(?:glm\.nb|NegativeBinomial)\s*\(/i,
    python: /\bNegativeBinomial\s*\(/i,
    stata: /^\s*nbreg\s+/im,
  },
  tobit: {
    r: /\btobit\s*\(/i,
    python: /\b(?:Tobit|GenericLikelihoodModel)\b/i,
    stata: /^\s*tobit\s+/im,
  },
  ordered: {
    r: /\b(?:clm|polr)\s*\(/i,
    python: /\bOrderedModel\s*\(/i,
    stata: /^\s*ologit\s+/im,
  },
  survival_cox: {
    r: /\bcoxph\s*\(/i,
    python: /\bCoxPHFitter\s*\(/i,
    stata: /^\s*stcox\s+/im,
  },
  var: {
    r: /\bVAR\s*\(/i,
    python: /\bVAR\s*\(/i,
    stata: /^\s*var\s+/im,
  },
  garch: {
    r: /\bugarchfit\s*\(/i,
    python: /\barch_model\s*\(/i,
    stata: /^\s*arch\s+/im,
  },
  pca: {
    r: /\b(?:prcomp|princomp|eigen)\s*\(/i,
    python: /\b(?:PCA|eigh)\s*\(/i,
    stata: /^\s*pca\s+/im,
  },
  descriptive: {
    r: /\b(?:summary|describe|cor)\s*\(/i,
    python: /\.(?:describe|corr)\s*\(/i,
    stata: /^\s*(?:summarize|describe|pwcorr)\b/im,
  },
  ridge: {
    r: /\bglmnet\s*\(/i,
    python: /\bRidge\s*\(/i,
    stata: /^\s*(?:elasticnet|lasso)\s+/im,
  },
  lasso: {
    r: /\bglmnet\s*\(/i,
    python: /\bLasso\s*\(/i,
    stata: /^\s*(?:lasso|elasticnet)\s+/im,
  },
  elasticnet: {
    r: /\bglmnet\s*\(/i,
    python: /\bElasticNet\s*\(/i,
    stata: /^\s*elasticnet\s+/im,
  },
  kaplan_meier: {
    r: /\bsurvfit\s*\(/i,
    python: /\bKaplanMeierFitter\s*\(/i,
    stata: /^\s*(?:stset|sts)\b/im,
  },
  matching: {
    r: /\bmatchit\s*\(/i,
    python: /\b(?:NearestNeighbors|Logit)\s*\(/i,
    stata: /^\s*(?:psmatch2|teffects)\b/im,
  },
  heckman: {
    r: /\bheckit\s*\(/i,
    python: /\b(?:Probit|heckman)\s*\(/i,
    stata: /^\s*heckman\s+/im,
  },
  diagnostic: {
    r: /\b(?:jarque\.bera|ur\.df|adf\.test|kpss\.test|pp\.test|dwtest|resettest|bptest)\s*\(/i,
    python: /\b(?:jarque_bera|adfuller|kpss|PhillipsPerron|durbin_watson|linear_reset)\s*\(/i,
    stata: /^\s*(?:sktest|swilk|dfuller|pperron|regress|estat)\b/im,
  },
};

function stripComments(code: string, language: ReplicationLanguage): string {
  const commentPattern = language === 'stata' ? /^\s*\*.*$/gm : /^\s*#.*$/gm;
  return code.replace(commentPattern, '');
}

function containsIdentifier(code: string, identifier: string): boolean {
  if (!identifier) return true;
  const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w.])${escaped}([^\\w.]|$)`, 'i').test(code);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasDataLoader(code: string, language: ReplicationLanguage): boolean {
  if (language === 'r') return /\b(?:read\.csv|read_csv)\s*\(/i.test(code);
  if (language === 'python') return /\bread_csv\s*\(/i.test(code);
  return /^\s*(?:import\s+delimited|use)\b/im.test(code);
}

function hasListwiseDrop(code: string, language: ReplicationLanguage): boolean {
  if (language === 'r') return /\b(?:complete\.cases|na\.omit|drop_na)\s*\(/i.test(code);
  if (language === 'python') return /\.dropna\s*\(/i.test(code);
  return /^\s*keep\s+if\s+!missing\s*\(/im.test(code);
}

function hasRobustInference(code: string, language: ReplicationLanguage, spec: CanonicalAnalysisSpec): boolean {
  const clusterVar = spec.inference.cluster;
  if (clusterVar) {
    const escapedCluster = escapeRegExp(clusterVar);
    return language === 'r'
      ? new RegExp(`\\bvcovCL\\s*\\([\\s\\S]{0,250}cluster\\s*=\\s*(?:~\\s*)?[^\\n]*?["']?${escapedCluster}["']?`, 'i').test(code)
      : language === 'python'
        ? new RegExp(`cov_kwds\\s*=\\s*\\{[^}]*groups[^}]*["']${escapedCluster}["']`, 'i').test(code)
        : new RegExp(`vce\\s*\\(\\s*cluster\\s+${escapedCluster}\\s*\\)`, 'i').test(code);
  }
  const correction = (spec.inference.correction || 'HC1').toUpperCase();
  if (language === 'r') {
    const escaped = escapeRegExp(correction);
    const packageBased = new RegExp(`vcovHC\\s*\\([\\s\\S]{0,180}type\\s*=\\s*["']${escaped}["']`, 'i').test(code);
    const baseRImplementation = new RegExp(`hc_type\\s*<-\\s*["']${escaped}["']`, 'i').test(code)
      && /vcov_hc\s*<-/i.test(code);
    return packageBased || baseRImplementation;
  }
  if (language === 'python') {
    const escaped = escapeRegExp(correction);
    return new RegExp(`cov_type\\s*=\\s*["']${escaped}["']`, 'i').test(code);
  }
  if (correction === 'HC0') return false; // Stata's vce(robust) is HC1-style, not HC0.
  const stataVce = correction === 'HC1' ? 'robust' : correction.toLowerCase();
  return new RegExp(`vce\\s*\\(\\s*${stataVce}\\s*\\)`, 'i').test(code);
}

export function auditReplicationCode(input: ReplicationCodeAuditInput): ReplicationCodeCheck[] {
  const executable = stripComments(input.code || '', input.language);
  const estimatorKey = input.spec.estimator.toLowerCase();
  const estimatorPattern = estimatorPatterns[estimatorKey]?.[input.language];
  const requiredVariables = [input.spec.outcome, ...input.spec.predictors].filter(Boolean);
  const missingVariables = requiredVariables.filter(variable => !containsIdentifier(executable, variable));
  const checks: ReplicationCodeCheck[] = [
    {
      label: 'Estimator syntax',
      passed: Boolean(estimatorPattern?.test(executable)),
      detail: estimatorPattern ? 'Expected estimator command was found.' : `No syntax rule is defined for ${input.spec.estimator} in ${input.language}.`,
    },
    {
      label: 'Selected variables',
      passed: requiredVariables.length > 0 && missingVariables.length === 0,
      detail: requiredVariables.length === 0
        ? 'No outcome or predictor variables were supplied for checking.'
        : missingVariables.length === 0
          ? 'Outcome and selected predictors appear in executable code.'
          : `Not found in executable code: ${missingVariables.join(', ')}.`,
    },
    {
      label: 'Dataset loading',
      passed: hasDataLoader(executable, input.language),
      detail: hasDataLoader(executable, input.language)
        ? 'A supported data-loading command was found.'
        : 'No standard CSV data-loading command was found; check how the data is loaded.',
    },
  ];

  if (input.spec.inference.mode !== 'classical') {
    const clusterVar = input.spec.inference.cluster;
    const inferencePassed = hasRobustInference(executable, input.language, input.spec);
    checks.push({
      label: clusterVar ? 'Clustered standard errors' : 'Robust standard errors',
      passed: inferencePassed,
      detail: inferencePassed
        ? 'The requested inference option appears in the code.'
        : 'The requested standard-error option was not detected.',
    });
  }

  if (estimatorKey === 'ols') {
    const listwisePassed = hasListwiseDrop(executable, input.language);
    checks.push({
      label: 'Consistent complete-case sample',
      passed: listwisePassed,
      detail: listwisePassed
        ? 'The script explicitly applies a complete-case filter before estimation.'
        : 'Add an explicit listwise filter so R, Python, and Stata use the same observations.',
    });
  }

  if (input.language === 'python' && estimatorKey === 'ols' && input.spec.inference.mode !== 'classical') {
    const useTSet = /\buse_t\s*=\s*True\b/i.test(executable);
    checks.push({
      label: 'Python t-statistic parity',
      passed: useTSet,
      detail: useTSet
        ? 'Robust OLS requests t-based inference to align with R and Stata conventions.'
        : 'Add use_t=True when fitting robust OLS so inference uses t-based p-values.',
    });
  }

  return checks;
}
