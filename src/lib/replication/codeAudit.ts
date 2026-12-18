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
  if (language === 'stata') {
    let out = '';
    let i = 0;
    let inDouble = false;
    let atLineStart = true;

    while (i < code.length) {
      const ch = code[i]!;
      const next = code[i + 1];

      if (ch === '\n') {
        out += ch;
        atLineStart = true;
        inDouble = false;
        i++;
        continue;
      }

      if (!inDouble) {
        if (ch === '/' && next === '*') {
          i += 2;
          while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) {
            if (code[i] === '\n') {
              out += '\n';
              atLineStart = true;
            }
            i++;
          }
          i += 2;
          continue;
        }
        if ((ch === '/' && next === '/') || (atLineStart && ch === '*')) {
          while (i < code.length && code[i] !== '\n') i++;
          continue;
        }
      }

      if (ch === '"') inDouble = !inDouble;
      if (atLineStart && ch !== ' ' && ch !== '\t' && ch !== '\r') atLineStart = false;
      out += ch;
      i++;
    }
    return out;
  }

  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < code.length) {
    const ch = code[i]!;
    if (ch === '\n') {
      out += ch;
      quote = null;
      i++;
      continue;
    }
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < code.length && code[i + 1] !== '\n') {
        out += code[i + 1]!;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || (language === 'r' && ch === '`')) {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '#') {
      while (i < code.length && code[i] !== '\n') i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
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

function hasQuantileTau(code: string, language: ReplicationLanguage, expectedTau: number): boolean {
  const pattern = language === 'r'
    ? /\btau\s*=\s*([0-9]*\.?[0-9]+)/i
    : language === 'python'
      ? /\bq\s*=\s*([0-9]*\.?[0-9]+)/i
      : /\bquantile\s*\(\s*([0-9]*\.?[0-9]+)\s*\)/i;
  const match = code.match(pattern);
  if (!match || !match[1]) return false;
  const parsed = Number.parseFloat(match[1]);
  return Number.isFinite(parsed) && Math.abs(parsed - expectedTau) < 1e-6;
}

function hasQuantileSe(code: string, language: ReplicationLanguage, quantileSe: string): boolean {
  const isBootstrap = quantileSe === 'boot' || quantileSe === 'bootstrap';
  if (language === 'r') {
    if (isBootstrap) {
      return /\bse\s*=\s*["']boot["']/i.test(code) && /\bset\.seed\s*\(/i.test(code);
    }
    return /\bse\s*=\s*["'](?:nid|boot|iid|ker|rank)["']/i.test(code);
  }
  if (language === 'python') {
    if (quantileSe === 'iid' || quantileSe === 'rank') {
      return /\bvcov\s*=\s*["']iid["']/i.test(code);
    }
    return /\bvcov\s*=\s*["'](?:robust|iid)["']/i.test(code);
  }
  if (isBootstrap) {
    return /^\s*bsqreg\s+/im.test(code) && /^\s*set\s+seed\s+/im.test(code);
  }
  return /^\s*(?:qreg|bsqreg)\s+/im.test(code);
}

export function auditReplicationCode(input: ReplicationCodeAuditInput): ReplicationCodeCheck[] {
  const executable = stripComments(input.code || '', input.language);
  const estimatorKey = input.spec.estimator.toLowerCase();
  const estimatorPattern = estimatorPatterns[estimatorKey]?.[input.language];
  const estimatorPassed = Boolean(estimatorPattern?.test(executable));
  const requiredVariables = [input.spec.outcome, ...input.spec.predictors].filter(Boolean);
  const missingVariables = requiredVariables.filter(variable => !containsIdentifier(executable, variable));
  const checks: ReplicationCodeCheck[] = [
    {
      label: 'Estimator syntax',
      passed: estimatorPassed,
      detail: !estimatorPattern
        ? `No syntax rule is defined for ${input.spec.estimator} in ${input.language}.`
        : estimatorPassed
          ? 'Expected estimator command was found.'
          : `Expected ${input.spec.estimator} command for ${input.language} was not found.`,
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

  if (input.spec.inference.mode !== 'classical' && estimatorKey !== 'quantile') {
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

  if (estimatorKey === 'ols' || estimatorKey === 'quantile') {
    const listwisePassed = hasListwiseDrop(executable, input.language);
    checks.push({
      label: 'Consistent complete-case sample',
      passed: listwisePassed,
      detail: listwisePassed
        ? 'The script explicitly applies a complete-case filter before estimation.'
        : 'Add an explicit listwise filter so R, Python, and Stata use the same observations.',
    });
  }

  if (estimatorKey === 'quantile') {
    const rawTau = input.spec.options.tau;
    const expectedTau = typeof rawTau === 'number' && Number.isFinite(rawTau) && rawTau > 0 && rawTau < 1
      ? rawTau
      : 0.5;
    const tauPassed = hasQuantileTau(executable, input.language, expectedTau);
    checks.push({
      label: 'Quantile specification',
      passed: tauPassed,
      detail: tauPassed
        ? `Targets quantile tau = ${expectedTau}.`
        : `Expected quantile tau = ${expectedTau} option was not detected.`,
    });

    const quantileSe = typeof input.spec.options.quantileSe === 'string'
      ? input.spec.options.quantileSe.trim().toLowerCase()
      : 'robust';
    const sePassed = hasQuantileSe(executable, input.language, quantileSe);
    checks.push({
      label: 'Quantile standard errors',
      passed: sePassed,
      detail: sePassed
        ? 'Quantile standard-error option matches the target language convention.'
        : 'Expected quantile standard-error option was not detected.',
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
