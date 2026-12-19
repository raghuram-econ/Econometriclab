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
  re: {
    r: /\bplm\s*\(/i,
    python: /\bRandomEffects\s*\(/i,
    stata: /^\s*xtreg\s+.*?,\s*re\b/im,
  },
  pooled: {
    r: /\blm\s*\(/i,
    python: /\b(?:sm\.)?OLS\s*\(/i,
    stata: /^\s*regress\s+/im,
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
    python: /\b(?:(?:sm\.)?OLS|PanelOLS|did)\b/i,
    stata: /^\s*(?:regress|xtreg)\s+/im,
  },
  staggered_did: {
    r: /\batt_gt\s*\(/i,
    python: /\bATTgt\s*\(/i,
    stata: /^\s*csdid\s+/im,
  },
  rd: {
    r: /\b(?:rdrobust|ivreg|lm|feols)\s*\(/i,
    python: /\b(?:rdrobust|IV2SLS|(?:sm\.)?OLS)\s*\(/i,
    stata: /^\s*(?:rdrobust|ivregress\s+2sls|regress)\s+/im,
  },
  gmm: {
    r: /\b(?:pgmm|ivreg)\s*\(/i,
    python: /\b(?:regression\.abond|IVGMM|ArellanoBond|DynamicPanelGMM)\b/i,
    stata: /^\s*(?:xtabond2|xtabond|ivregress\s+gmm)\s+/im,
  },
  synthetic_control: {
    r: /\bsynth\s*\(/i,
    python: /\bSynth\s*\(/i,
    stata: /^\s*synth\s+/im,
  },
  synth: {
    r: /\bsynth\s*\(/i,
    python: /\bSynth\s*\(/i,
    stata: /^\s*synth\s+/im,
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
    python: /\b(?:Tobit|tobit_neg_loglik|GenericLikelihoodModel)\b/i,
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
  unit_root: {
    r: /\b(?:ur\.df|ur\.kpss|ur\.pp|adf\.test|kpss\.test|pp\.test)\s*\(/i,
    python: /\b(?:adfuller|kpss|PhillipsPerron)\s*\(/i,
    stata: /^\s*(?:dfuller|kpss|pperron)\s+/im,
  },
  adf: {
    r: /\b(?:ur\.df|adf\.test)\s*\(/i,
    python: /\badfuller\s*\(/i,
    stata: /^\s*dfuller\s+/im,
  },
  kpss: {
    r: /\b(?:ur\.kpss|kpss\.test)\s*\(/i,
    python: /\bkpss\s*\(/i,
    stata: /^\s*kpss\s+/im,
  },
  pp: {
    r: /\b(?:ur\.pp|pp\.test)\s*\(/i,
    python: /\bPhillipsPerron\s*\(/i,
    stata: /^\s*pperron\s+/im,
  },
  cointegration: {
    r: /\b(?:ur\.df\s*\(\s*residuals|ca\.po)\b/i,
    python: /\bcoint\s*\(/i,
    stata: /^\s*egranger\s+/im,
  },
  johansen: {
    r: /\bca\.jo\s*\(/i,
    python: /\bcoint_johansen\s*\(/i,
    stata: /^\s*vecrank\s+/im,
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
    python: /\bProbit\s*\([\s\S]*\binverse_mills\b|\bheckman\b/i,
    stata: /^\s*heckman\s+/im,
  },
  diagnostic: {
    r: /\b(?:jarque\.bera|ur\.df|adf\.test|kpss\.test|pp\.test|dwtest|resettest|bptest)\s*\(/i,
    python: /\b(?:jarque_bera|adfuller|kpss|PhillipsPerron|durbin_watson|linear_reset)\s*\(/i,
    stata: /^\s*(?:sktest|swilk|dfuller|pperron|regress|estat)\b/im,
  },
  jarque_bera: {
    r: /\bjarque\.bera\.test\s*\(/i,
    python: /\bjarque_bera\s*\(/i,
    stata: /^\s*sktest\s+/im,
  },
  durbin_watson: {
    r: /\b(?:dwtest|sum\s*\(\s*diff)\s*\(/i,
    python: /\bdurbin_watson\s*\(/i,
    stata: /^\s*estat\s+dwatson\b/im,
  },
  ramsey_reset: {
    r: /\bresettest\s*\(/i,
    python: /\blinear_reset\s*\(/i,
    stata: /^\s*estat\s+ovtest\b/im,
  },
  anova: {
    r: /\baov\s*\(/i,
    python: /\bf_oneway\s*\(/i,
    stata: /^\s*oneway\s+/im,
  },
  two_way_anova: {
    r: /\bAnova\s*\(/i,
    python: /\banova_lm\s*\(/i,
    stata: /^\s*anova\s+/im,
  },
  chi_square: {
    r: /\bchisq\.test\s*\(/i,
    python: /\bchi2_contingency\s*\(/i,
    stata: /^\s*tabulate\b[^\n]*\bchi2\b/im,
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

const PANEL_ESTIMATORS = new Set(['fe', 'panel_fe', 're', 'panel_re']);
const PANEL_OR_POOLED_ESTIMATORS = new Set(['fe', 'panel_fe', 're', 'panel_re', 'pooled']);
const ADV_TS_ESTIMATORS = new Set(['unit_root', 'adf', 'kpss', 'pp', 'cointegration', 'johansen', 'var', 'garch']);
const LIMITED_COUNT_ESTIMATORS = new Set(['logit', 'probit', 'ordered', 'tobit', 'poisson', 'negbin', 'heckman']);
const CAUSAL_ESTIMATORS = new Set(['iv', 'did', 'staggered_did', 'staggered', 'csdid', 'rd', 'gmm', 'synthetic_control', 'synth', 'matching']);
const STAT_MODULE_ESTIMATORS = new Set(['ridge', 'lasso', 'elasticnet', 'kaplan_meier', 'survival_cox', 'pca', 'jarque_bera', 'durbin_watson', 'ramsey_reset', 'anova', 'two_way_anova', 'chi_square']);

function getPanelIndexVars(spec: CanonicalAnalysisSpec): { panelId: string; timeId: string } {
  const panelId = typeof spec.options.panelId === 'string' && spec.options.panelId.trim()
    ? spec.options.panelId.trim()
    : typeof spec.options.entityId === 'string' && spec.options.entityId.trim()
      ? spec.options.entityId.trim()
      : typeof spec.options.entity === 'string' ? spec.options.entity.trim() : '';
  const timeId = typeof spec.options.timeId === 'string' && spec.options.timeId.trim()
    ? spec.options.timeId.trim()
    : typeof spec.options.timeVar === 'string' && spec.options.timeVar.trim()
      ? spec.options.timeVar.trim()
      : typeof spec.options.time === 'string' ? spec.options.time.trim() : '';
  return { panelId, timeId };
}

function hasRobustInference(code: string, language: ReplicationLanguage, spec: CanonicalAnalysisSpec): boolean {
  const estimatorKey = spec.estimator.toLowerCase();
  const isPanel = PANEL_ESTIMATORS.has(estimatorKey);
  const usesLinearmodelsCov = isPanel || estimatorKey === 'iv';
  const { panelId, timeId } = getPanelIndexVars(spec);
  const clusterVar = spec.inference.cluster;
  if (clusterVar) {
    const escapedCluster = escapeRegExp(clusterVar);
    if (language === 'r') {
      const vcovCl = new RegExp(`\\bvcovCL\\s*\\([\\s\\S]{0,250}cluster\\s*=\\s*(?:~\\s*)?[^\\n]*?["']?${escapedCluster}["']?`, 'i').test(code);
      if (vcovCl) return true;
      if (isPanel && panelId && clusterVar === panelId) {
        return /\bvcovHC\s*\([\s\S]{0,180}cluster\s*=\s*["']group["']/i.test(code);
      }
      if (isPanel && timeId && clusterVar === timeId) {
        return /\bvcovHC\s*\([\s\S]{0,180}cluster\s*=\s*["']time["']/i.test(code);
      }
      return false;
    }
    if (language === 'python') {
      const olsCluster = new RegExp(`cov_kwds\\s*=\\s*\\{[^}]*groups[^}]*["']${escapedCluster}["']`, 'i').test(code);
      if (olsCluster) return true;
      if (usesLinearmodelsCov && /cov_type\s*=\s*["']clustered["']/i.test(code)) {
        if (panelId && clusterVar === panelId && /\bcluster_entity\s*=\s*True\b/i.test(code)) return true;
        if (timeId && clusterVar === timeId && /\bcluster_time\s*=\s*True\b/i.test(code)) return true;
        return new RegExp(`clusters\\s*=\\s*[^\\n]*["']${escapedCluster}["']`, 'i').test(code);
      }
      return false;
    }
    const stataCluster = new RegExp(`vce\\s*\\(\\s*cluster\\s+${escapedCluster}\\s*\\)`, 'i').test(code);
    if (stataCluster) return true;
    if ((estimatorKey === 'fe' || estimatorKey === 'panel_fe') && panelId && clusterVar === panelId) {
      return /\bvce\s*\(\s*robust\s*\)/i.test(code);
    }
    return false;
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
    if (usesLinearmodelsCov) {
      return /\bcov_type\s*=\s*["']robust["']/i.test(code);
    }
    const escaped = escapeRegExp(correction);
    return new RegExp(`cov_type\\s*=\\s*["']${escaped}["']`, 'i').test(code);
  }
  if (isPanel) {
    return /\bvce\s*\(\s*robust\s*\)/i.test(code);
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
  const { panelId, timeId } = getPanelIndexVars(input.spec);
  const seriesVars = Array.isArray(input.spec.options.seriesVars)
    ? input.spec.options.seriesVars.map(v => String(v).trim()).filter(Boolean)
    : [];
  const heckmanVars = estimatorKey === 'heckman'
    ? [
        typeof input.spec.options.selection === 'string' ? input.spec.options.selection.trim() : '',
        ...(Array.isArray(input.spec.options.outcomeCovariates)
          ? input.spec.options.outcomeCovariates.map(v => String(v).trim())
          : []),
        ...(Array.isArray(input.spec.options.exclusions)
          ? input.spec.options.exclusions.map(v => String(v).trim())
          : []),
      ].filter(Boolean)
    : [];
  const causalOptionVars = CAUSAL_ESTIMATORS.has(estimatorKey)
    ? (() => {
        const opts = input.spec.options;
        const pick = (...keys: string[]) => keys
          .map(k => (typeof opts[k] === 'string' ? String(opts[k]).trim() : ''))
          .filter(Boolean);
        const pickArr = (...keys: string[]) => keys
          .flatMap(k => (Array.isArray(opts[k]) ? (opts[k] as unknown[]).map(v => String(v).trim()) : []))
          .filter(Boolean);
        if (estimatorKey === 'iv') {
          return [...pick('ivEndogenous', 'endogenousVar', 'endogenous', 'ivInstrument'), ...pickArr('ivControls', 'instruments')];
        }
        if (estimatorKey === 'did') {
          return [...pick('didTreatment', 'didTime'), ...pickArr('didControls')];
        }
        if (estimatorKey === 'staggered_did' || estimatorKey === 'staggered' || estimatorKey === 'csdid') {
          return pick('sdidId', 'idVar', 'sdidTime', 'timeVar', 'sdidGroup', 'groupVar');
        }
        if (estimatorKey === 'rd') {
          const isFuzzy = String(opts.rdDesign || opts.design || '').toLowerCase() === 'fuzzy';
          return [...pick('rdRunning', 'runningVar'), ...(isFuzzy ? pick('rdTreatment', 'treatment') : [])];
        }
        if (estimatorKey === 'gmm') {
          return pick('gmmEntity', 'gmmTime');
        }
        if (estimatorKey === 'synthetic_control' || estimatorKey === 'synth') {
          return pick('scUnitVar', 'unitVar', 'scTimeVar', 'timeVar');
        }
        if (estimatorKey === 'matching') {
          return [...pick('treatment', 'treatVar'), ...pickArr('covariates')];
        }
        return [];
      })()
    : [];
  const statModuleVars = STAT_MODULE_ESTIMATORS.has(estimatorKey)
    ? (() => {
        const opts = input.spec.options;
        const pick = (...keys: string[]) => keys
          .map(k => (typeof opts[k] === 'string' ? String(opts[k]).trim() : ''))
          .filter(v => v && v !== 'None');
        const pickArr = (...keys: string[]) => keys
          .flatMap(k => (Array.isArray(opts[k]) ? (opts[k] as unknown[]).map(v => String(v).trim()) : []))
          .filter(Boolean);
        if (estimatorKey === 'kaplan_meier') return pick('timeVar', 'eventVar', 'groupVar');
        if (estimatorKey === 'survival_cox') return [...pick('timeVar', 'eventVar'), ...pickArr('covariates')];
        if (estimatorKey === 'pca') return pickArr('variables');
        if (estimatorKey === 'anova') return pick('factor', 'groupVar');
        if (estimatorKey === 'two_way_anova') return pick('factorA', 'factorB');
        if (estimatorKey === 'chi_square') return pick('rowVariable', 'rowVar', 'columnVariable', 'colVar');
        return [];
      })()
    : [];
  const requiredVariables = [
    input.spec.outcome,
    ...input.spec.predictors,
    ...(ADV_TS_ESTIMATORS.has(estimatorKey) ? seriesVars : []),
    ...heckmanVars,
    ...causalOptionVars,
    ...statModuleVars,
    ...(PANEL_ESTIMATORS.has(estimatorKey) ? [panelId, timeId] : []),
    ...((estimatorKey === 'arima' || ADV_TS_ESTIMATORS.has(estimatorKey)) && timeId ? [timeId] : []),
  ].filter(Boolean);
  const missingVariables = [...new Set(requiredVariables)].filter(variable => !containsIdentifier(executable, variable));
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

  if (
    estimatorKey === 'ols'
    || estimatorKey === 'quantile'
    || PANEL_OR_POOLED_ESTIMATORS.has(estimatorKey)
    || estimatorKey === 'arima'
    || ADV_TS_ESTIMATORS.has(estimatorKey)
    || LIMITED_COUNT_ESTIMATORS.has(estimatorKey)
    || CAUSAL_ESTIMATORS.has(estimatorKey)
    || STAT_MODULE_ESTIMATORS.has(estimatorKey)
  ) {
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

  if (input.language === 'python' && (estimatorKey === 'ols' || estimatorKey === 'pooled') && input.spec.inference.mode !== 'classical') {
    const useTSet = /\buse_t\s*=\s*True\b/i.test(executable);
    checks.push({
      label: 'Python t-statistic parity',
      passed: useTSet,
      detail: useTSet
        ? 'Robust OLS requests t-based inference to align with R and Stata conventions.'
        : 'Add use_t=True when fitting robust OLS so inference uses t-based p-values.',
    });
  }

  if (input.language === 'python' && (estimatorKey === 're' || estimatorKey === 'panel_re')) {
    const hasIntercept = /\badd_constant\s*\(/i.test(executable);
    checks.push({
      label: 'Python Random Effects intercept',
      passed: hasIntercept,
      detail: hasIntercept
        ? 'RandomEffects explicitly adds a constant term to match R plm and Stata xtreg, re.'
        : 'Add sm.add_constant(..., has_constant="add") because linearmodels.RandomEffects omits the intercept by default.',
    });
  }

  if (estimatorKey === 'arima') {
    const rawOrders = input.spec.options.orders;
    const [p, d, q] = Array.isArray(rawOrders) && rawOrders.length === 3
      ? rawOrders.map(v => Number(v))
      : [1, 1, 1];
    const orderPattern = input.language === 'r'
      ? new RegExp(`order\\s*=\\s*c\\s*\\(\\s*${p}\\s*,\\s*${d}\\s*,\\s*${q}\\s*\\)`, 'i')
      : input.language === 'python'
        ? new RegExp(`order\\s*=\\s*\\(\\s*${p}\\s*,\\s*${d}\\s*,\\s*${q}\\s*\\)`, 'i')
        : new RegExp(`\\barima\\s*\\(\\s*${p}\\s*,\\s*${d}\\s*,\\s*${q}\\s*\\)`, 'i');
    const orderPassed = orderPattern.test(executable);
    checks.push({
      label: 'ARIMA (p, d, q) order',
      passed: orderPassed,
      detail: orderPassed
        ? `Matches requested ARIMA(${p}, ${d}, ${q}) specification.`
        : `Expected ARIMA(${p}, ${d}, ${q}) order was not detected.`,
    });

    if (input.language === 'stata') {
      const hasTsset = /^\s*tsset\s+/im.test(executable);
      checks.push({
        label: 'Stata active tsset',
        passed: hasTsset,
        detail: hasTsset
          ? 'Time-series structure is declared with an active tsset command.'
          : 'Add an active (uncommented) tsset command before running arima in Stata.',
      });
    }

    const horizon = typeof input.spec.options.horizon === 'number' ? input.spec.options.horizon : 12;
    if (horizon > 0) {
      const forecastPassed = input.language === 'r'
        ? /\bforecast\s*\(/i.test(executable)
        : input.language === 'python'
          ? /\.get_forecast\s*\(/i.test(executable)
          : /^\s*tsappend\b/im.test(executable) && /^\s*predict\b/im.test(executable);
      checks.push({
        label: 'Out-of-sample forecast',
        passed: forecastPassed,
        detail: forecastPassed
          ? `Generates ${horizon}-step out-of-sample forecasts with intervals.`
          : 'Expected out-of-sample h-step forecast command was not detected.',
      });
    }
  }

  if (input.language === 'stata' && ADV_TS_ESTIMATORS.has(estimatorKey)) {
    const hasTsset = /^\s*tsset\s+/im.test(executable);
    checks.push({
      label: 'Stata active tsset',
      passed: hasTsset,
      detail: hasTsset
        ? 'Time-series structure is declared with an active tsset command.'
        : 'Add an active (uncommented) tsset command before running time-series estimators in Stata.',
    });
  }

  if (estimatorKey === 'unit_root' || estimatorKey === 'adf' || estimatorKey === 'kpss' || estimatorKey === 'pp') {
    const resolvedTestType = estimatorKey !== 'unit_root'
      ? estimatorKey
      : typeof input.spec.options.testType === 'string'
        ? input.spec.options.testType.trim().toLowerCase()
        : 'adf';
    const testPattern = resolvedTestType === 'kpss'
      ? (input.language === 'r' ? /\bur\.kpss\s*\(/i : input.language === 'python' ? /\bkpss\s*\(/i : /^\s*kpss\s+/im)
      : resolvedTestType === 'pp'
        ? (input.language === 'r' ? /\bur\.pp\s*\(/i : input.language === 'python' ? /\bPhillipsPerron\s*\(/i : /^\s*pperron\s+/im)
        : (input.language === 'r' ? /\bur\.df\s*\(/i : input.language === 'python' ? /\badfuller\s*\(/i : /^\s*dfuller\s+/im);
    const subTestPassed = testPattern.test(executable);
    checks.push({
      label: 'Unit-root test specification',
      passed: subTestPassed,
      detail: subTestPassed
        ? `Matches ${resolvedTestType.toUpperCase()} unit-root procedure.`
        : `Expected ${resolvedTestType.toUpperCase()} command for ${input.language} was not found.`,
    });

    const rawLag = input.spec.options.lags ?? input.spec.options.lagLength;
    const expectedLag = typeof rawLag === 'number' && Number.isInteger(rawLag) && rawLag >= 0 ? rawLag : 1;
    const lagPattern = input.language === 'r'
      ? new RegExp(`(?:lags|use\\.lag)\\s*=\\s*${expectedLag}\\b`, 'i')
      : input.language === 'python'
        ? new RegExp(`(?:maxlag|nlags|lags)\\s*=\\s*${expectedLag}\\b`, 'i')
        : new RegExp(`(?:lags|maxlag)\\s*\\(\\s*${expectedLag}\\s*\\)`, 'i');
    const lagPassed = lagPattern.test(executable);
    checks.push({
      label: 'Unit-root lag order',
      passed: lagPassed,
      detail: lagPassed
        ? `Uses lag order p = ${expectedLag}.`
        : `Expected lag order p = ${expectedLag} was not detected.`,
    });
  }

  if (estimatorKey === 'cointegration') {
    const rawLag = input.spec.options.lags ?? input.spec.options.lagLength;
    const expectedLag = typeof rawLag === 'number' && Number.isInteger(rawLag) && rawLag >= 0 ? rawLag : 1;
    const lagPattern = input.language === 'r'
      ? new RegExp(`\\blags\\s*=\\s*${expectedLag}\\b`, 'i')
      : input.language === 'python'
        ? new RegExp(`\\bmaxlag\\s*=\\s*${expectedLag}\\b`, 'i')
        : new RegExp(`\\blags\\s*\\(\\s*${expectedLag}\\s*\\)`, 'i');
    const lagPassed = lagPattern.test(executable);
    checks.push({
      label: 'Engle-Granger lag order',
      passed: lagPassed,
      detail: lagPassed
        ? `Uses augmentation lag p = ${expectedLag}.`
        : `Expected lag p = ${expectedLag} was not detected.`,
    });
  }

  if (estimatorKey === 'johansen') {
    const rawK = input.spec.options.lags;
    const rawDiff = input.spec.options.kArDiff ?? input.spec.options.k_ar_diff ?? input.spec.options.lagDiffs;
    const expectedK = typeof rawK === 'number' && Number.isInteger(rawK) && rawK >= 2
      ? rawK
      : typeof rawDiff === 'number' && Number.isInteger(rawDiff) && rawDiff >= 1
        ? rawDiff + 1
        : 2;
    const expectedDiff = expectedK - 1;
    const lagPattern = input.language === 'r'
      ? new RegExp(`\\bK\\s*=\\s*${expectedK}\\b`)
      : input.language === 'python'
        ? new RegExp(`\\bk_ar_diff\\s*=\\s*${expectedDiff}\\b`, 'i')
        : new RegExp(`\\blags\\s*\\(\\s*${expectedK}\\s*\\)`, 'i');
    const lagPassed = lagPattern.test(executable);
    checks.push({
      label: 'Johansen lag convention parity',
      passed: lagPassed,
      detail: lagPassed
        ? `Aligns level lag K = ${expectedK} with Python k_ar_diff = ${expectedDiff}.`
        : `Expected ${input.language === 'python' ? `k_ar_diff = ${expectedDiff}` : `K = ${expectedK}`} was not detected.`,
    });
  }

  if (estimatorKey === 'var') {
    const rawLag = input.spec.options.lags ?? input.spec.options.lagOrder;
    const expectedLag = typeof rawLag === 'number' && Number.isInteger(rawLag) && rawLag >= 1 ? rawLag : 1;
    const lagPattern = input.language === 'r'
      ? new RegExp(`\\bp\\s*=\\s*${expectedLag}\\b`, 'i')
      : input.language === 'python'
        ? new RegExp(`\\.fit\\s*\\(\\s*(?:maxlags\\s*=\\s*${expectedLag}|${expectedLag})\\b`, 'i')
        : new RegExp(`\\blags\\s*\\(\\s*1\\s*\\/\\s*${expectedLag}\\s*\\)`, 'i');
    const lagPassed = lagPattern.test(executable);
    checks.push({
      label: 'VAR(p) lag order',
      passed: lagPassed,
      detail: lagPassed
        ? `Matches requested VAR(${expectedLag}) lag order.`
        : `Expected VAR lag order p = ${expectedLag} was not detected.`,
    });
  }

  if (estimatorKey === 'garch') {
    const rawOrder = Array.isArray(input.spec.options.garchOrder) && input.spec.options.garchOrder.length === 2
      ? input.spec.options.garchOrder
      : [1, 1];
    const p = Number.isInteger(Number(rawOrder[0])) ? Number(rawOrder[0]) : 1;
    const q = Number.isInteger(Number(rawOrder[1])) ? Number(rawOrder[1]) : 1;
    const orderPassed = input.language === 'r'
      ? new RegExp(`garchOrder\\s*=\\s*c\\s*\\(\\s*${p}\\s*,\\s*${q}\\s*\\)`, 'i').test(executable)
      : input.language === 'python'
        ? new RegExp(`\\bp\\s*=\\s*${p}\\b`, 'i').test(executable) && new RegExp(`\\bq\\s*=\\s*${q}\\b`, 'i').test(executable)
        : (p === 0 || new RegExp(`\\barch\\s*\\(\\s*1\\s*\\/\\s*${p}\\s*\\)`, 'i').test(executable))
          && (q === 0 || new RegExp(`\\bgarch\\s*\\(\\s*1\\s*\\/\\s*${q}\\s*\\)`, 'i').test(executable));
    checks.push({
      label: 'GARCH(p, q) order',
      passed: orderPassed,
      detail: orderPassed
        ? `Matches requested GARCH(${p}, ${q}) order.`
        : `Expected GARCH(${p}, ${q}) order was not detected.`,
    });

    if (input.language === 'python') {
      const noRescale = /\brescale\s*=\s*False\b/i.test(executable);
      checks.push({
        label: 'Python GARCH rescale=False',
        passed: noRescale,
        detail: noRescale
          ? 'Passes rescale=False so parameter scale matches R rugarch and Stata arch.'
          : 'Add rescale=False to arch_model(...) so Python does not silently rescale the series.',
      });
    }
  }

  if (estimatorKey === 'tobit') {
    const rawCutoff = input.spec.options.cutoff;
    const expectedCutoff = typeof rawCutoff === 'number' && Number.isFinite(rawCutoff) ? rawCutoff : 0;
    const cutoffStr = escapeRegExp(String(expectedCutoff));
    const cutoffPattern = input.language === 'r'
      ? new RegExp(`\\bleft\\s*=\\s*${cutoffStr}\\b`, 'i')
      : input.language === 'python'
        ? new RegExp(`\\bcutoff\\s*=\\s*${cutoffStr}\\b`, 'i')
        : new RegExp(`\\bll\\s*\\(\\s*${cutoffStr}\\s*\\)`, 'i');
    const cutoffPassed = cutoffPattern.test(executable);
    checks.push({
      label: 'Tobit censoring cutoff',
      passed: cutoffPassed,
      detail: cutoffPassed
        ? `Left-censoring cutoff is set to ${expectedCutoff}.`
        : `Expected left-censoring cutoff ${expectedCutoff} was not detected.`,
    });
  }

  if (estimatorKey === 'ordered') {
    if (input.language === 'r') {
      const orderedFactorPassed = /\bordered\s*\(/i.test(executable);
      checks.push({
        label: 'Ordered response factor levels',
        passed: orderedFactorPassed,
        detail: orderedFactorPassed
          ? 'Preserves ordered factor levels for cumulative logit estimation.'
          : 'Encode the outcome with ordered(...) so category cutpoints follow low-to-high rank order.',
      });
    } else if (input.language === 'python') {
      const noConstInOrdered = !/\bOrderedModel\s*\([^,\n]+,\s*X\b/i.test(executable);
      checks.push({
        label: 'Python OrderedModel no-constant check',
        passed: noConstInOrdered,
        detail: noConstInOrdered
          ? 'OrderedModel omits a separate intercept column since thresholds absorb the baseline.'
          : 'Do not pass a constant-augmented X matrix into statsmodels OrderedModel.',
      });
    }
  }

  if (estimatorKey === 'iv' && input.language === 'python') {
    const debiasedPassed = /\bdebiased\s*=\s*True\b/i.test(executable);
    checks.push({
      label: 'Python IV small-sample inference',
      passed: debiasedPassed,
      detail: debiasedPassed
        ? 'IV2SLS requests debiased=True small-sample (n - k) SEs matching the app.'
        : 'Add debiased=True to IV2SLS(...).fit(...) so standard errors use n - k degrees of freedom.',
    });
  }

  if (estimatorKey === 'gmm') {
    const gmmType = String(input.spec.options.gmmType || 'difference').toLowerCase();
    if (gmmType === 'system' && input.language === 'r') {
      const individualEffect = /\beffect\s*=\s*["']individual["']/i.test(executable);
      checks.push({
        label: 'R System GMM individual effects',
        passed: individualEffect,
        detail: individualEffect
          ? 'pgmm sets effect = "individual" to avoid plm\'s silent twoways time-dummy default.'
          : 'Set effect = "individual" in plm::pgmm() to match pydynpd and xtabond2 conventions.',
      });
    }
  }

  if (estimatorKey === 'rd') {
    const rdDesign = String(input.spec.options.rdDesign || input.spec.options.design || 'sharp').toLowerCase();
    const rdEngine = String(input.spec.options.rdEngine || input.spec.options.engine || 'browser').toLowerCase();
    const expectedCommandOk = rdEngine === 'python' || rdEngine === 'rdrobust'
      ? (/\brdrobust\s*(?:\(|\s+)/i.test(executable) && (rdDesign !== 'fuzzy' || /\bfuzzy\b/i.test(executable)))
      : rdDesign === 'fuzzy'
        ? (input.language === 'r' ? /\b(?:ivreg|feols)\s*\(/i.test(executable) : input.language === 'python' ? /\bIV2SLS\s*\(/i.test(executable) : /^\s*ivregress\s+2sls\s+/im.test(executable))
        : (input.language === 'r' ? /\blm\s*\(/i.test(executable) : input.language === 'python' ? /\b(?:sm\.)?OLS\s*\(/i.test(executable) : /^\s*regress\s+/im.test(executable));
    checks.push({
      label: 'RD engine & compliance parity',
      passed: expectedCommandOk,
      detail: expectedCommandOk
        ? `Matches ${rdEngine === 'python' || rdEngine === 'rdrobust' ? 'rdrobust' : 'local'} ${rdDesign} RD estimator.`
        : `Expected ${rdDesign} RD command for ${rdEngine} mode was not detected.`,
    });
  }

  if (estimatorKey === 'ridge' && input.language === 'r') {
    const ridgeScaled = /lambda\s*=\s*[^,\n)]+\/\s*nrow\s*\(/i.test(executable);
    checks.push({
      label: 'R glmnet Ridge lambda scaling',
      passed: ridgeScaled,
      detail: ridgeScaled
        ? 'Scales Ridge lambda by 1/nrow(...) to match the app\'s RSS + lambda*||beta||^2 convention.'
        : 'Divide glmnet Ridge lambda by nrow(analysis_df) so it matches the app\'s unscaled RSS objective.',
    });
  }

  return checks;
}
