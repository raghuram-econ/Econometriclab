export type ReplicationLanguage = 'r' | 'python' | 'stata';

export interface ReplicationCodeCheck {
  label: string;
  passed: boolean;
  detail: string;
}

export interface ReplicationCodeAuditInput {
  language: ReplicationLanguage;
  code: string;
  estimator: string;
  outcome?: string;
  predictors?: string[];
  robust?: boolean;
  clusterVar?: string;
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

function hasDataLoader(code: string, language: ReplicationLanguage): boolean {
  if (language === 'r') return /\b(?:read\.csv|read_csv)\s*\(/i.test(code);
  if (language === 'python') return /\bread_csv\s*\(/i.test(code);
  return /^\s*(?:import\s+delimited|use)\b/im.test(code);
}

function hasRobustInference(code: string, language: ReplicationLanguage, clusterVar?: string): boolean {
  if (clusterVar) {
    return language === 'r'
      ? /\b(?:vcovCL|cluster\s*=)/i.test(code)
      : language === 'python'
        ? /cluster(?:ed)?|cov_kwds/i.test(code)
        : /vce\s*\(\s*cluster/i.test(code);
  }
  return language === 'r'
    ? /\b(?:vcovHC|vcov\s*=\s*["']HC[0-3])/i.test(code)
    : language === 'python'
      ? /cov_type\s*=\s*["'](?:HC[0-3]|robust)/i.test(code)
      : /vce\s*\(\s*(?:robust|hc[23])/i.test(code);
}

export function auditReplicationCode(input: ReplicationCodeAuditInput): ReplicationCodeCheck[] {
  const executable = stripComments(input.code || '', input.language);
  const estimatorKey = input.estimator.toLowerCase();
  const estimatorPattern = estimatorPatterns[estimatorKey]?.[input.language];
  const predictors = (input.predictors || []).filter(Boolean);
  const requiredVariables = [input.outcome, ...predictors].filter((value): value is string => Boolean(value));
  const missingVariables = requiredVariables.filter(variable => !containsIdentifier(executable, variable));
  const checks: ReplicationCodeCheck[] = [
    {
      label: 'Estimator syntax',
      passed: Boolean(estimatorPattern?.test(executable)),
      detail: estimatorPattern ? 'Expected estimator command was found.' : `No syntax rule is defined for ${input.estimator} in ${input.language}.`,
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

  if (input.robust || input.clusterVar) {
    checks.push({
      label: input.clusterVar ? 'Clustered standard errors' : 'Robust standard errors',
      passed: hasRobustInference(executable, input.language, input.clusterVar),
      detail: hasRobustInference(executable, input.language, input.clusterVar)
        ? 'The requested inference option appears in the code.'
        : 'The requested standard-error option was not detected.',
    });
  }

  return checks;
}
