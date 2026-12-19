import {
  buildReplicationDataPrep,
  CanonicalAnalysisSpec,
  extractMissingCodes,
  formatRFormulaVar,
  quoteReplicationValue,
} from './analysisSpec';
import type { ReplicationLanguage } from './codeAudit';

export type CausalEstimator =
  | 'iv'
  | 'did'
  | 'staggered_did'
  | 'rd'
  | 'gmm'
  | 'synthetic_control'
  | 'matching';

function resolveCausalEstimator(raw: string): CausalEstimator {
  const key = raw.trim().toLowerCase();
  if (key === 'synth' || key === 'synthetic_control') return 'synthetic_control';
  if (key === 'staggered_did' || key === 'staggered' || key === 'csdid') return 'staggered_did';
  if (key === 'iv' || key === 'did' || key === 'rd' || key === 'gmm' || key === 'matching') {
    return key;
  }
  throw new Error(`Unsupported causal or treatment-effects estimator "${raw}".`);
}

function readStringOption(options: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const raw = options[key];
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
  }
  return fallback;
}

function readStringArray(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.map(v => String(v).trim()).filter(Boolean)
    : [];
}

function readNumberOption(options: Record<string, unknown>, keys: string[], fallback: number): number {
  for (const key of keys) {
    const raw = options[key];
    if (raw !== undefined && raw !== null && raw !== '') {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function uniqueVars(vars: string[]): string[] {
  return [...new Set(vars.map(v => v.trim()).filter(Boolean))];
}

function buildPythonMatrixPrep(
  spec: CanonicalAnalysisSpec,
  variables: string[],
  includeDataLoader: boolean,
  headerComments: string[],
  extraImports: string[] = [],
): string {
  const datasetPath = quoteReplicationValue(spec.dataset.path || 'dataset.csv');
  const missingCodes = extractMissingCodes(spec.options);
  const pyVars = uniqueVars(variables).map(v => `"${quoteReplicationValue(v)}"`).join(', ');
  const header = includeDataLoader && headerComments.length > 0 ? `${headerComments.join('\n')}\n` : '';
  const imports = uniqueVars(['import numpy as np', 'import pandas as pd', ...extraImports]).join('\n');
  const missingBlock = missingCodes.length
    ? `df.replace([${missingCodes.join(', ')}], np.nan, inplace=True)\n`
    : '';
  const loader = includeDataLoader
    ? `${header}${imports}\ndf = pd.read_csv("${datasetPath}")\n${missingBlock}`
    : '';
  return `${loader}model_vars = [${pyVars}]\nanalysis_df = df[model_vars].dropna().copy()`;
}

function buildIvCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName: string,
  includeDataLoader: boolean,
): string {
  const y = spec.outcome;
  if (!y) throw new Error('IV / 2SLS export requires an outcome variable.');
  const optEndog = readStringOption(spec.options, ['ivEndogenous', 'endogenousVar', 'endogenous']);
  const optControls = readStringArray(spec.options.ivControls);
  const endog = optEndog || spec.predictors[0] || 'endogenous_x';
  const controls = (optControls.length > 0 ? optControls : spec.predictors.filter(v => v !== endog))
    .filter(v => v !== y && v !== endog);
  const optInstruments = readStringArray(spec.options.instruments);
  const singleInstrument = readStringOption(spec.options, ['ivInstrument']);
  const instruments = optInstruments.length > 0
    ? optInstruments
    : singleInstrument
      ? [singleInstrument]
      : ['z1'];

  const clusterVar = spec.inference.cluster;
  const seType = (spec.inference.correction || 'HC1').toUpperCase();
  const modelVars = uniqueVars([y, endog, ...controls, ...instruments, ...(clusterVar ? [clusterVar] : [])]);

  if (language === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeDataLoader, [
      '# IV / 2SLS replication script generated from the canonical analysis specification',
      '# Requires AER (and sandwich/lmtest for robust or clustered SEs).',
      '# Note: AER::ivreg uses n - k residual degrees of freedom, matching the app.',
    ]);
    const yVar = formatRFormulaVar(y);
    const endogVar = formatRFormulaVar(endog);
    const rhsTerms = [endogVar, ...controls.map(formatRFormulaVar)].join(' + ');
    const instTerms = [...instruments.map(formatRFormulaVar), ...controls.map(formatRFormulaVar)].join(' + ');
    const seBlock = spec.inference.mode === 'clustered' && clusterVar
      ? `library(sandwich)\nlibrary(lmtest)\nprint(coeftest(${modelName}, vcov = vcovCL(${modelName}, cluster = analysis_df[["${quoteReplicationValue(clusterVar)}"]])))`
      : spec.inference.mode === 'robust'
        ? `library(sandwich)\nlibrary(lmtest)\nprint(coeftest(${modelName}, vcov = vcovHC(${modelName}, type = "${seType}")))`
        : `print(summary(${modelName}, diagnostics = TRUE))`;

    return `${prep}

library(AER)
${modelName} <- ivreg(${yVar} ~ ${rhsTerms} | ${instTerms}, data = analysis_df)
${seBlock}
cat(sprintf("N = %d\\n", nrow(analysis_df)))`;
  }

  if (language === 'python') {
    const prep = buildPythonMatrixPrep(
      spec,
      modelVars,
      includeDataLoader,
      [
        '# IV / 2SLS replication script generated from the canonical analysis specification',
        '# Requires linearmodels (pip install linearmodels).',
      ],
      ['import statsmodels.api as sm', 'from linearmodels.iv import IV2SLS'],
    );
    const controlCols = controls.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    const instCols = instruments.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    const exogExpr = controls.length
      ? `sm.add_constant(analysis_df[[${controlCols}]], has_constant="add")`
      : `pd.DataFrame({"const": np.ones(len(analysis_df))}, index=analysis_df.index)`;
    const fitArgs = spec.inference.mode === 'clustered' && clusterVar
      ? `cov_type="clustered", clusters=analysis_df["${quoteReplicationValue(clusterVar)}"], debiased=True`
      : spec.inference.mode === 'robust'
        ? `cov_type="robust", debiased=True`
        : `cov_type="unadjusted", debiased=True`;

    return `${prep}

exog_iv = ${exogExpr}
endog_iv = analysis_df[["${quoteReplicationValue(endog)}"]]
instr_iv = analysis_df[[${instCols}]]
${modelName} = IV2SLS(analysis_df["${quoteReplicationValue(y)}"], exog_iv, endog_iv, instr_iv).fit(${fitArgs})
print(${modelName}.summary)
print(f"N = {int(${modelName}.nobs)}")`;
  }

  const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeDataLoader, [
    '* IV / 2SLS replication script generated from the canonical analysis specification',
  ]);
  const vce = spec.inference.mode === 'clustered' && clusterVar
    ? `, vce(cluster ${clusterVar})`
    : spec.inference.mode === 'robust'
      ? (seType === 'HC2' || seType === 'HC3' ? `, vce(${seType.toLowerCase()})` : ', vce(robust)')
      : '';
  const controlsStr = controls.length ? ` ${controls.join(' ')}` : '';
  return `${prep}
ivregress 2sls ${y}${controlsStr} (${endog} = ${instruments.join(' ')})${vce}
estat firststage
${instruments.length > 1 ? 'estat overid' : '* Just-identified (1 instrument): overidentification test has 0 df'}`;
}

function buildDidCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName: string,
  includeDataLoader: boolean,
): string {
  const y = spec.outcome;
  if (!y) throw new Error('DiD export requires an outcome variable.');
  const treatment = readStringOption(spec.options, ['didTreatment', 'treatment'], 'treated');
  const timeVar = readStringOption(spec.options, ['didTime', 'timeVar', 'timeId'], 'post');
  const optControls = readStringArray(spec.options.didControls);
  const rawControls = optControls.length > 0 ? optControls : spec.predictors;
  const controls = rawControls.filter(v => v !== y && v !== treatment && v !== timeVar && v !== 'treated_post');
  const clusterVar = spec.inference.cluster;
  const useRobust = spec.inference.mode === 'robust' || (spec.inference.mode !== 'clustered' && spec.options.robust !== false);
  const seType = (spec.inference.correction || 'HC1').toUpperCase();
  const modelVars = uniqueVars([y, treatment, timeVar, ...controls, ...(clusterVar ? [clusterVar] : [])]);

  if (language === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeDataLoader, [
      '# Difference-in-Differences (2x2 DiD) replication script generated from the canonical analysis specification',
      '# Requires sandwich and lmtest for robust or clustered standard errors.',
    ]);
    const rhsTerms = [
      formatRFormulaVar(treatment),
      formatRFormulaVar(timeVar),
      'treated_post',
      ...controls.map(formatRFormulaVar),
    ].join(' + ');
    const inferenceLine = clusterVar
      ? `library(sandwich)\nlibrary(lmtest)\nprint(coeftest(${modelName}, vcov = vcovCL(${modelName}, cluster = analysis_df[["${quoteReplicationValue(clusterVar)}"]])))`
      : useRobust
        ? `library(sandwich)\nlibrary(lmtest)\nprint(coeftest(${modelName}, vcov = vcovHC(${modelName}, type = "${seType}")))`
        : `print(summary(${modelName}))`;

    return `${prep}
analysis_df$treated_post <- as.numeric(analysis_df[["${quoteReplicationValue(treatment)}"]]) * as.numeric(analysis_df[["${quoteReplicationValue(timeVar)}"]])

${modelName} <- lm(${formatRFormulaVar(y)} ~ ${rhsTerms}, data = analysis_df)
${inferenceLine}
cat(sprintf("N = %d\\n", nrow(analysis_df)))`;
  }

  if (language === 'python') {
    const prep = buildPythonMatrixPrep(
      spec,
      modelVars,
      includeDataLoader,
      ['# Difference-in-Differences (2x2 DiD) replication script generated from the canonical analysis specification'],
      ['import statsmodels.api as sm'],
    );
    const xCols = [treatment, timeVar, 'treated_post', ...controls].map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    const fitCall = clusterVar
      ? `sm.OLS(analysis_df["${quoteReplicationValue(y)}"], X_did).fit(cov_type="cluster", cov_kwds={"groups": analysis_df["${quoteReplicationValue(clusterVar)}"]}, use_t=True)`
      : useRobust
        ? `sm.OLS(analysis_df["${quoteReplicationValue(y)}"], X_did).fit(cov_type="${seType}", use_t=True)`
        : `sm.OLS(analysis_df["${quoteReplicationValue(y)}"], X_did).fit()`;

    return `${prep}
analysis_df["treated_post"] = analysis_df["${quoteReplicationValue(treatment)}"].astype(float) * analysis_df["${quoteReplicationValue(timeVar)}"].astype(float)
X_did = sm.add_constant(analysis_df[[${xCols}]], has_constant="add")
${modelName} = ${fitCall}
print(${modelName}.summary())
print(f"ATT (treated_post) = {${modelName}.params['treated_post']:.6f}, SE = {${modelName}.bse['treated_post']:.6f}")`;
  }

  const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeDataLoader, [
    '* Difference-in-Differences (2x2 DiD) replication script generated from the canonical analysis specification',
  ]);
  const controlsStr = controls.length ? ` ${controls.join(' ')}` : '';
  const vce = clusterVar
    ? `, vce(cluster ${clusterVar})`
    : useRobust
      ? ', vce(robust)'
      : '';
  return `${prep}
gen double treated_post = ${treatment} * ${timeVar}
regress ${y} ${treatment} ${timeVar} treated_post${controlsStr}${vce}`;
}

function buildStaggeredDidCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName: string,
  includeDataLoader: boolean,
): string {
  const y = spec.outcome;
  if (!y) throw new Error('Staggered DiD export requires an outcome variable.');
  const idVar = readStringOption(spec.options, ['sdidId', 'idVar', 'panelId', 'entityId'], 'id');
  const timeVar = readStringOption(spec.options, ['sdidTime', 'timeVar', 'timeId'], 'year');
  const groupVar = readStringOption(spec.options, ['sdidGroup', 'groupVar'], 'g');
  const rawCg = readStringOption(spec.options, ['sdidControlGroup', 'controlGroup'], 'nevertreated').toLowerCase();
  const controlGroup = rawCg === 'notyettreated' ? 'notyettreated' : 'nevertreated';
  const modelVars = uniqueVars([idVar, timeVar, y, groupVar]);

  if (language === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeDataLoader, [
      '# Staggered-Adoption DiD (Callaway-Sant\'Anna) replication script generated from the canonical analysis specification',
      '# Requires did. Install once if needed: install.packages("did")',
    ]);
    return `${prep}
if (!is.numeric(analysis_df[["${quoteReplicationValue(idVar)}"]])) {
  analysis_df[["${quoteReplicationValue(idVar)}"]] <- as.numeric(factor(analysis_df[["${quoteReplicationValue(idVar)}"]]))
}
analysis_df[["${quoteReplicationValue(groupVar)}"]] <- as.numeric(analysis_df[["${quoteReplicationValue(groupVar)}"]])

library(did)
${modelName} <- att_gt(
  yname = "${quoteReplicationValue(y)}",
  tname = "${quoteReplicationValue(timeVar)}",
  idname = "${quoteReplicationValue(idVar)}",
  gname = "${quoteReplicationValue(groupVar)}",
  data = analysis_df,
  control_group = "${controlGroup}",
  est_method = "dr"
)
dynamic_att <- aggte(${modelName}, type = "dynamic")
simple_att <- aggte(${modelName}, type = "simple")
print(summary(dynamic_att))
print(summary(simple_att))`;
  }

  if (language === 'python') {
    const prep = buildPythonMatrixPrep(
      spec,
      modelVars,
      includeDataLoader,
      [
        '# Staggered-Adoption DiD (Callaway-Sant\'Anna) replication script generated from the canonical analysis specification',
        '# Requires csdid (pip install csdid). Matches the app backend.',
      ],
      ['from csdid.att_gt import ATTgt'],
    );
    return `${prep}
analysis_df["${quoteReplicationValue(groupVar)}"] = pd.to_numeric(analysis_df["${quoteReplicationValue(groupVar)}"], errors="coerce").fillna(0)
if not pd.api.types.is_numeric_dtype(analysis_df["${quoteReplicationValue(idVar)}"]):
    analysis_df["${quoteReplicationValue(idVar)}"] = pd.factorize(analysis_df["${quoteReplicationValue(idVar)}"])[0]

att_gt = ATTgt(
    yname="${quoteReplicationValue(y)}",
    tname="${quoteReplicationValue(timeVar)}",
    idname="${quoteReplicationValue(idVar)}",
    gname="${quoteReplicationValue(groupVar)}",
    data=analysis_df,
    control_group=["${controlGroup}"],
)
${modelName} = att_gt.fit(est_method="dr")
dynamic_att = ${modelName}.aggte(typec="dynamic")
simple_att = ${modelName}.aggte(typec="simple")
print(dynamic_att.atte)
print(simple_att.atte)`;
  }

  const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeDataLoader, [
    '* Staggered-Adoption DiD (Callaway-Sant\'Anna) replication script generated from the canonical analysis specification',
    '* Requires community packages: ssc install csdid; ssc install drdid',
  ]);
  const notYetOpt = controlGroup === 'notyettreated' ? ' notyet' : '';
  return `${prep}
capture confirm string variable ${idVar}
if !_rc {
    encode ${idVar}, gen(_csdid_id)
}
else {
    gen double _csdid_id = ${idVar}
}
csdid ${y}, ivar(_csdid_id) time(${timeVar}) gvar(${groupVar}) method(dripw)${notYetOpt}
estat event, estore(cs_event)
estat simple`;
}

function buildRdCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName: string,
  includeDataLoader: boolean,
): string {
  const y = spec.outcome;
  if (!y) throw new Error('RD export requires an outcome variable.');
  const running = readStringOption(spec.options, ['rdRunning', 'runningVar'], 'running_var');
  const rawDesign = readStringOption(spec.options, ['rdDesign', 'design'], 'sharp').toLowerCase();
  const design: 'sharp' | 'fuzzy' = rawDesign === 'fuzzy' ? 'fuzzy' : 'sharp';
  const rawEngine = readStringOption(spec.options, ['rdEngine', 'engine'], 'browser').toLowerCase();
  const engine: 'python' | 'browser' = rawEngine === 'python' || rawEngine === 'rdrobust' ? 'python' : 'browser';
  const treatment = readStringOption(spec.options, ['rdTreatment', 'treatment'], 'treated');
  const cutoff = readNumberOption(spec.options, ['rdCutoff', 'cutoff'], 0);
  const bandwidth = readNumberOption(spec.options, ['rdBandwidth', 'bandwidth'], 1);
  const poly = readStringOption(spec.options, ['rdPolynomial', 'polynomial'], 'linear').toLowerCase() === 'quadratic'
    ? 'quadratic'
    : 'linear';

  const modelVars = uniqueVars([y, running, ...(design === 'fuzzy' ? [treatment] : [])]);

  if (engine === 'python') {
    if (language === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeDataLoader, [
        `# ${design === 'fuzzy' ? 'Fuzzy' : 'Sharp'} Regression Discontinuity (rdrobust) replication script`,
        '# Requires rdrobust. Install once if needed: install.packages("rdrobust")',
      ]);
      const fuzzyArg = design === 'fuzzy'
        ? `, fuzzy = analysis_df[["${quoteReplicationValue(treatment)}"]]`
        : '';
      return `${prep}

library(rdrobust)
${modelName} <- rdrobust(y = analysis_df[["${quoteReplicationValue(y)}"]], x = analysis_df[["${quoteReplicationValue(running)}"]], c = ${cutoff}${fuzzyArg})
print(summary(${modelName}))`;
    }
    if (language === 'python') {
      const prep = buildPythonMatrixPrep(
        spec,
        modelVars,
        includeDataLoader,
        [
          `# ${design === 'fuzzy' ? 'Fuzzy' : 'Sharp'} Regression Discontinuity (rdrobust) replication script`,
          '# Requires rdrobust (pip install rdrobust). Matches the app research-grade engine.',
        ],
        ['from rdrobust import rdrobust'],
      );
      const fuzzyArg = design === 'fuzzy'
        ? `, fuzzy=analysis_df["${quoteReplicationValue(treatment)}"]`
        : '';
      return `${prep}

${modelName} = rdrobust(y=analysis_df["${quoteReplicationValue(y)}"], x=analysis_df["${quoteReplicationValue(running)}"], c=${cutoff}${fuzzyArg})
print(${modelName})`;
    }
    const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeDataLoader, [
      `* ${design === 'fuzzy' ? 'Fuzzy' : 'Sharp'} Regression Discontinuity (rdrobust) replication script`,
      '* Requires community package: ssc install rdrobust',
    ]);
    const fuzzyOpt = design === 'fuzzy' ? ` fuzzy(${treatment})` : '';
    return `${prep}
rdrobust ${y} ${running}, c(${cutoff})${fuzzyOpt}`;
  }

  if (design === 'fuzzy') {
    if (language === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeDataLoader, [
        '# Local 2SLS Fuzzy RD (uniform kernel, fixed bandwidth)',
        '# Requires AER (matches the app browser 2SLS fuzzy RD estimator).',
      ]);
      const yVar = formatRFormulaVar(y);
      const treatVar = formatRFormulaVar(treatment);
      return `${prep}
analysis_df$d_above <- as.integer(analysis_df[["${quoteReplicationValue(running)}"]] >= ${cutoff})
analysis_df$x_tilde <- analysis_df[["${quoteReplicationValue(running)}"]] - ${cutoff}
sub_df <- analysis_df[abs(analysis_df$x_tilde) <= ${bandwidth}, , drop = FALSE]

library(AER)
${modelName} <- ivreg(${yVar} ~ ${treatVar} + x_tilde | d_above + x_tilde, data = sub_df)
print(summary(${modelName}, diagnostics = TRUE))`;
    }
    if (language === 'python') {
      const prep = buildPythonMatrixPrep(
        spec,
        modelVars,
        includeDataLoader,
        [
          '# Local 2SLS Fuzzy RD (uniform kernel, fixed bandwidth)',
          '# Requires linearmodels (pip install linearmodels).',
        ],
        ['import statsmodels.api as sm', 'from linearmodels.iv import IV2SLS'],
      );
      return `${prep}
analysis_df["d_above"] = (analysis_df["${quoteReplicationValue(running)}"] >= ${cutoff}).astype(int)
analysis_df["x_tilde"] = analysis_df["${quoteReplicationValue(running)}"] - ${cutoff}
sub_df = analysis_df[analysis_df["x_tilde"].abs() <= ${bandwidth}].copy()

exog_rd = sm.add_constant(sub_df[["x_tilde"]], has_constant="add")
${modelName} = IV2SLS(sub_df["${quoteReplicationValue(y)}"], exog_rd, sub_df[["${quoteReplicationValue(treatment)}"]], sub_df[["d_above"]]).fit(cov_type="unadjusted", debiased=True)
print(${modelName}.summary)`;
    }
    const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeDataLoader, [
      '* Local 2SLS Fuzzy RD (uniform kernel, fixed bandwidth)',
    ]);
    return `${prep}
gen byte d_above = (${running} >= ${cutoff})
gen double x_tilde = ${running} - ${cutoff}
ivregress 2sls ${y} x_tilde (${treatment} = d_above) if abs(x_tilde) <= ${bandwidth}`;
  }

  // Sharp browser RD: two separate local regressions (below / above cutoff) matching CausalLab
  const quad = poly === 'quadratic';
  if (language === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeDataLoader, [
      '# Sharp RD (two separate local polynomial regressions below/above cutoff, matching browser engine)',
    ]);
    const yVar = formatRFormulaVar(y);
    const rhs = quad ? 'r_centered + r_centered_sq' : 'r_centered';
    const sqLine = quad ? '\nanalysis_df$r_centered_sq <- analysis_df$r_centered^2' : '';
    return `${prep}
analysis_df$r_centered <- analysis_df[["${quoteReplicationValue(running)}"]] - ${cutoff}${sqLine}
sub_df <- analysis_df[abs(analysis_df$r_centered) <= ${bandwidth}, , drop = FALSE]

below_fit <- lm(${yVar} ~ ${rhs}, data = sub_df[sub_df$r_centered < 0, , drop = FALSE])
above_fit <- lm(${yVar} ~ ${rhs}, data = sub_df[sub_df$r_centered >= 0, , drop = FALSE])
rd_estimate <- unname(coef(above_fit)["(Intercept)"] - coef(below_fit)["(Intercept)"])
rd_se <- sqrt(summary(below_fit)$coefficients["(Intercept)", "Std. Error"]^2 + summary(above_fit)$coefficients["(Intercept)", "Std. Error"]^2)
cat(sprintf("RD Estimate = %.6f\\nRD SE = %.6f\\n", rd_estimate, rd_se))`;
  }

  if (language === 'python') {
    const prep = buildPythonMatrixPrep(
      spec,
      modelVars,
      includeDataLoader,
      ['# Sharp RD (two separate local polynomial regressions below/above cutoff, matching browser engine)'],
      ['import statsmodels.api as sm'],
    );
    const sqLine = quad ? '\nanalysis_df["r_centered_sq"] = analysis_df["r_centered"] ** 2' : '';
    const cols = quad ? '["r_centered", "r_centered_sq"]' : '["r_centered"]';
    return `${prep}
analysis_df["r_centered"] = analysis_df["${quoteReplicationValue(running)}"] - ${cutoff}${sqLine}
sub_df = analysis_df[analysis_df["r_centered"].abs() <= ${bandwidth}].copy()

below_df = sub_df[sub_df["r_centered"] < 0]
above_df = sub_df[sub_df["r_centered"] >= 0]
res_below = sm.OLS(below_df["${quoteReplicationValue(y)}"], sm.add_constant(below_df[${cols}], has_constant="add")).fit()
res_above = sm.OLS(above_df["${quoteReplicationValue(y)}"], sm.add_constant(above_df[${cols}], has_constant="add")).fit()
rd_estimate = float(res_above.params["const"] - res_below.params["const"])
rd_se = float(np.sqrt(res_below.bse["const"] ** 2 + res_above.bse["const"] ** 2))
print(f"RD Estimate = {rd_estimate:.6f}, RD SE = {rd_se:.6f}")`;
  }

  const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeDataLoader, [
    '* Sharp RD (two separate local polynomial regressions below/above cutoff, matching browser engine)',
  ]);
  const sqGen = quad ? '\ngen double r_centered_sq = r_centered^2' : '';
  const rhs = quad ? 'r_centered r_centered_sq' : 'r_centered';
  return `${prep}
gen double r_centered = ${running} - ${cutoff}${sqGen}
regress ${y} ${rhs} if r_centered < 0 & abs(r_centered) <= ${bandwidth}
scalar pred_below = _b[_cons]
scalar se_below = _se[_cons]
regress ${y} ${rhs} if r_centered >= 0 & abs(r_centered) <= ${bandwidth}
scalar pred_above = _b[_cons]
scalar se_above = _se[_cons]
display "RD estimate: " (pred_above - pred_below)
display "RD SE: " sqrt(se_below^2 + se_above^2)`;
}

function buildGmmCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName: string,
  includeDataLoader: boolean,
): string {
  const dep = spec.outcome;
  if (!dep) throw new Error('Dynamic GMM export requires a dependent variable.');
  const entity = readStringOption(spec.options, ['gmmEntity', 'panelId', 'entityId', 'entity'], 'id');
  const timeVar = readStringOption(spec.options, ['gmmTime', 'timeId', 'timeVar', 'time'], 'year');
  const gmmType = readStringOption(spec.options, ['gmmType'], 'difference').toLowerCase() === 'system'
    ? 'system'
    : 'difference';
  const controls = spec.predictors.filter(v => v !== dep && v !== entity && v !== timeVar);
  const modelVars = uniqueVars([entity, timeVar, dep, ...controls]);

  if (gmmType === 'system') {
    if (language === 'r') {
      const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeDataLoader, [
        '# Blundell-Bond (1998) System GMM replication script generated from the canonical analysis specification',
        '# Requires plm. Note: effect = "individual" matches pydynpd/xtabond2 (avoiding silent twoways default).',
      ]);
      const depFormula = formatRFormulaVar(dep);
      const ctrlFormula = controls.length ? ` + ${controls.map(formatRFormulaVar).join(' + ')}` : '';
      return `${prep}

library(plm)
pdata <- pdata.frame(analysis_df, index = c("${quoteReplicationValue(entity)}", "${quoteReplicationValue(timeVar)}"))
${modelName} <- pgmm(
  ${depFormula} ~ lag(${depFormula}, 1)${ctrlFormula} | lag(${depFormula}, 2:99),
  data = pdata,
  effect = "individual",
  model = "onestep",
  transformation = "ld"
)
print(summary(${modelName}, robust = TRUE))`;
    }

    if (language === 'python') {
      const prep = buildPythonMatrixPrep(
        spec,
        modelVars,
        includeDataLoader,
        [
          '# Blundell-Bond (1998) System GMM replication script generated from the canonical analysis specification',
          '# Requires pydynpd (pip install pydynpd). Matches the app backend.',
        ],
        ['from pydynpd import regression'],
      );
      const ctrlTokens = controls.map(v => ` ${v}`).join('');
      return `${prep}

command_str = "${dep} L1.${dep}${ctrlTokens} | gmm(${dep}, 2:.) | onestep"
${modelName} = regression.abond(command_str, analysis_df, ["${quoteReplicationValue(entity)}", "${quoteReplicationValue(timeVar)}"])
print(${modelName}.models[0].regression_table)`;
    }

    const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeDataLoader, [
      '* Blundell-Bond (1998) System GMM replication script generated from the canonical analysis specification',
      '* Requires community package: ssc install xtabond2',
    ]);
    const ctrlList = controls.join(' ');
    const ivOpt = ctrlList ? ` iv(${ctrlList})` : '';
    return `${prep}
xtset ${entity} ${timeVar}
xtabond2 ${dep} L.${dep}${ctrlList ? ` ${ctrlList}` : ''}, gmm(${dep}, lag(2 .))${ivOpt} system onestep`;
  }

  // Difference GMM: mirrors backend/main.py run_gmm Anderson-Hsiao single-lag IVGMM construction
  if (language === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeDataLoader, [
      '# Arellano-Bond / Anderson-Hsiao Difference GMM replication script (single-lag y_{t-2} instrument)',
      '# Requires dplyr and AER (mirrors backend/main.py run_gmm).',
    ]);
    const mutates = [
      `    y_lag1 = dplyr::lag(${formatRFormulaVar(dep)}, 1)`,
      `    y_lag2 = dplyr::lag(${formatRFormulaVar(dep)}, 2)`,
      `    dy = ${formatRFormulaVar(dep)} - y_lag1`,
      `    dy_lag1 = y_lag1 - y_lag2`,
      ...controls.map((c, idx) => `    d_x${idx} = ${formatRFormulaVar(c)} - dplyr::lag(${formatRFormulaVar(c)}, 1)`),
    ].join(',\n');
    const diffNames = controls.map((_, idx) => `d_x${idx}`);
    const exogRhs = diffNames.length ? ` + ${diffNames.join(' + ')}` : '';
    return `${prep}

library(dplyr)
library(AER)
gmm_df <- analysis_df %>%
  group_by(${formatRFormulaVar(entity)}) %>%
  arrange(${formatRFormulaVar(timeVar)}, .by_group = TRUE) %>%
  mutate(
${mutates}
  ) %>%
  ungroup() %>%
  na.omit()

${modelName} <- ivreg(dy ~ dy_lag1${exogRhs} | y_lag2${exogRhs}, data = gmm_df)
print(summary(${modelName}))`;
  }

  if (language === 'python') {
    const prep = buildPythonMatrixPrep(
      spec,
      modelVars,
      includeDataLoader,
      [
        '# Arellano-Bond / Anderson-Hsiao Difference GMM replication script (single-lag y_{t-2} instrument)',
        '# Requires linearmodels (pip install linearmodels). Mirrors backend/main.py run_gmm.',
      ],
      ['import statsmodels.api as sm', 'from linearmodels.iv import IVGMM'],
    );
    const diffLines = controls.map((c, idx) =>
      `analysis_df["d_x${idx}"] = analysis_df["${quoteReplicationValue(c)}"] - analysis_df.groupby(level=0)["${quoteReplicationValue(c)}"].shift(1)`
    ).join('\n');
    const diffCols = controls.map((_, idx) => `"d_x${idx}"`);
    const keepCols = ['"dy"', '"dy_lag1"', '"y_lag2"', ...diffCols].join(', ');
    const exogExpr = diffCols.length
      ? `sm.add_constant(gmm_df[[${diffCols.join(', ')}]], has_constant="add")`
      : `pd.DataFrame({"const": np.ones(len(gmm_df))}, index=gmm_df.index)`;
    return `${prep}
analysis_df = analysis_df.set_index(["${quoteReplicationValue(entity)}", "${quoteReplicationValue(timeVar)}"]).sort_index()
analysis_df["y_lag1"] = analysis_df.groupby(level=0)["${quoteReplicationValue(dep)}"].shift(1)
analysis_df["y_lag2"] = analysis_df.groupby(level=0)["${quoteReplicationValue(dep)}"].shift(2)
analysis_df["dy"] = analysis_df["${quoteReplicationValue(dep)}"] - analysis_df["y_lag1"]
analysis_df["dy_lag1"] = analysis_df["y_lag1"] - analysis_df["y_lag2"]
${diffLines ? `${diffLines}\n` : ''}gmm_df = analysis_df[[${keepCols}]].dropna()

exog_gmm = ${exogExpr}
${modelName} = IVGMM(gmm_df["dy"], exog_gmm, gmm_df[["dy_lag1"]], gmm_df[["y_lag2"]]).fit()
print(${modelName}.summary)`;
  }

  const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeDataLoader, [
    '* Arellano-Bond / Anderson-Hsiao Difference GMM replication script (single-lag y_{t-2} instrument)',
    '* Mirrors backend/main.py run_gmm single-instrument construction.',
  ]);
  const diffGen = controls.map((c, idx) => `gen double d_x${idx} = D.${c}`).join('\n');
  const diffVars = controls.map((_, idx) => `d_x${idx}`).join(' ');
  return `${prep}
xtset ${entity} ${timeVar}
gen double dy = D.${dep}
gen double dy_lag1 = L1.D.${dep}
gen double y_lag2 = L2.${dep}
${diffGen ? `${diffGen}\n` : ''}ivregress gmm dy${diffVars ? ` ${diffVars}` : ''} (dy_lag1 = y_lag2)`;
}

function buildSyntheticControlCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName: string,
  includeDataLoader: boolean,
): string {
  const y = spec.outcome;
  if (!y) throw new Error('Synthetic Control export requires an outcome variable.');
  const unitVar = readStringOption(spec.options, ['scUnitVar', 'unitVar'], 'unit');
  const timeVar = readStringOption(spec.options, ['scTimeVar', 'timeVar', 'timeId'], 'year');
  const treatedUnit = readStringOption(spec.options, ['scTreatedUnit', 'treatedUnit'], 'Treated');
  const controlUnits = readStringArray(spec.options.controlUnits);
  const preStart = Math.trunc(readNumberOption(spec.options, ['scPreStart', 'preStart', 'preperiodStart'], 2000));
  const preEnd = Math.trunc(readNumberOption(spec.options, ['scPreEnd', 'preEnd', 'preperiodEnd'], 2009));
  const postEnd = Math.trunc(readNumberOption(spec.options, ['scPostEnd', 'postEnd', 'postperiodEnd'], 2014));
  const modelVars = uniqueVars([unitVar, timeVar, y]);

  if (language === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeDataLoader, [
      '# Synthetic Control (Abadie-Diamond-Hainmueller) replication script generated from the canonical analysis specification',
      '# Requires Synth. Install once if needed: install.packages("Synth")',
    ]);
    const controlsExpr = controlUnits.length
      ? controlUnits.map(c => `"${quoteReplicationValue(c)}"`).join(', ')
      : '';
    return `${prep}
analysis_df[["${quoteReplicationValue(unitVar)}"]] <- as.character(analysis_df[["${quoteReplicationValue(unitVar)}"]])
unit_levels <- unique(analysis_df[["${quoteReplicationValue(unitVar)}"]])
analysis_df$._sc_unit_num <- match(analysis_df[["${quoteReplicationValue(unitVar)}"]], unit_levels)
treated_id <- match("${quoteReplicationValue(treatedUnit)}", unit_levels)
donor_labels <- ${controlsExpr ? `c(${controlsExpr})` : `setdiff(unit_levels, "${quoteReplicationValue(treatedUnit)}")`}
control_ids <- match(donor_labels, unit_levels)

library(Synth)
dp <- dataprep(
  foo = analysis_df,
  predictors = "${quoteReplicationValue(y)}",
  predictors.op = "mean",
  time.predictors.prior = ${preStart}:${preEnd},
  dependent = "${quoteReplicationValue(y)}",
  unit.variable = "._sc_unit_num",
  unit.names.variable = "${quoteReplicationValue(unitVar)}",
  time.variable = "${quoteReplicationValue(timeVar)}",
  treatment.identifier = treated_id,
  controls.identifier = control_ids,
  time.optimize.ssr = ${preStart}:${preEnd},
  time.plot = ${preStart}:${postEnd}
)
${modelName} <- synth(dp)
synth_tables <- synth.tab(dataprep.res = dp, synth.res = ${modelName})
print(synth_tables$tab.w)
gaps_vec <- as.vector(dp$Y1plot) - as.vector(dp$Y0plot %*% ${modelName}$solution.w)
n_pre <- length(${preStart}:${preEnd})
cat(sprintf("Pre-treatment MSPE = %.6f\\nPost-treatment ATT = %.6f\\n", mean(gaps_vec[1:n_pre]^2), mean(gaps_vec[(n_pre + 1):length(gaps_vec)])))`;
  }

  if (language === 'python') {
    const prep = buildPythonMatrixPrep(
      spec,
      modelVars,
      includeDataLoader,
      [
        '# Synthetic Control (Abadie-Diamond-Hainmueller) replication script generated from the canonical analysis specification',
        '# Requires pysyncon (pip install pysyncon). Matches the app backend.',
      ],
      ['from pysyncon import Dataprep, Synth'],
    );
    const controlsExpr = controlUnits.length
      ? `[${controlUnits.map(c => `"${quoteReplicationValue(c)}"`).join(', ')}]`
      : `[u for u in analysis_df["${quoteReplicationValue(unitVar)}"].unique() if str(u) != "${quoteReplicationValue(treatedUnit)}"]`;
    return `${prep}
controls_list = ${controlsExpr}

dataprep = Dataprep(
    foo=analysis_df,
    predictors=["${quoteReplicationValue(y)}"],
    predictors_op="mean",
    time_predictors_prior=range(${preStart}, ${preEnd} + 1),
    dependent="${quoteReplicationValue(y)}",
    unit_variable="${quoteReplicationValue(unitVar)}",
    time_variable="${quoteReplicationValue(timeVar)}",
    treatment_identifier="${quoteReplicationValue(treatedUnit)}",
    controls_identifier=controls_list,
    time_optimize_ssr=range(${preStart}, ${preEnd} + 1),
)
${modelName} = Synth()
${modelName}.fit(dataprep=dataprep)
print(${modelName}.weights())
print("Pre-treatment MSPE:", ${modelName}.mspe())
print(${modelName}.att(time_period=range(${preEnd} + 1, ${postEnd} + 1)))`;
  }

  const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeDataLoader, [
    '* Synthetic Control (Abadie-Diamond-Hainmueller) replication script generated from the canonical analysis specification',
    '* Requires community package: ssc install synth',
  ]);
  return `${prep}
capture confirm string variable ${unitVar}
if !_rc {
    encode ${unitVar}, gen(_sc_unit)
    levelsof _sc_unit if ${unitVar} == "${quoteReplicationValue(treatedUnit)}", local(_tr_id) clean
}
else {
    gen double _sc_unit = ${unitVar}
    local _tr_id "${quoteReplicationValue(treatedUnit)}"
}
tsset _sc_unit ${timeVar}
synth ${y} ${y}(${preStart}(1)${preEnd}), trunit(\`_tr_id') trperiod(${preEnd + 1}) xperiod(${preStart}(1)${preEnd})`;
}

function buildMatchingCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName: string,
  includeDataLoader: boolean,
): string {
  const y = spec.outcome;
  if (!y) throw new Error('Matching export requires an outcome variable.');
  const treatment = readStringOption(spec.options, ['treatment', 'treatVar'], 'treated');
  const optCovars = readStringArray(spec.options.covariates);
  const covariates = (optCovars.length > 0 ? optCovars : spec.predictors).filter(v => v !== y && v !== treatment);
  if (covariates.length === 0) {
    throw new Error('Matching export requires at least one confounding covariate.');
  }
  const modelVars = uniqueVars([y, treatment, ...covariates]);

  if (language === 'r') {
    const prep = buildReplicationDataPrep(spec, 'r', modelVars, includeDataLoader, [
      '# Propensity Score Matching (1-to-1 nearest neighbor with replacement) replication script',
      '# Uses MatchIt if installed, otherwise falls back to exact base-R logit nearest-neighbor matching.',
    ]);
    const formulaRhs = covariates.map(formatRFormulaVar).join(' + ');
    return `${prep}
analysis_df$._treat <- as.integer(as.numeric(analysis_df[["${quoteReplicationValue(treatment)}"]]) > 0.5)

if (requireNamespace("MatchIt", quietly = TRUE)) {
  library(MatchIt)
  match_fit <- matchit(._treat ~ ${formulaRhs}, data = analysis_df, method = "nearest", distance = "glm", replace = TRUE)
  matched_df <- match.data(match_fit)
  ${modelName} <- lm(${formatRFormulaVar(y)} ~ ._treat, data = matched_df, weights = weights)
  print(summary(${modelName}))
  print(summary(match_fit))
} else {
  message("MatchIt not installed; running equivalent base-R logit propensity score matching.")
  ps_fit <- glm(._treat ~ ${formulaRhs}, data = analysis_df, family = binomial(link = "logit"))
  ps <- fitted(ps_fit)
  tr_idx <- which(analysis_df$._treat == 1)
  ct_idx <- which(analysis_df$._treat == 0)
  matched_ct <- sapply(tr_idx, function(i) ct_idx[which.min(abs(ps[ct_idx] - ps[i]))])
  y_vec <- as.numeric(analysis_df[["${quoteReplicationValue(y)}"]])
  att <- mean(y_vec[tr_idx]) - mean(y_vec[matched_ct])
  unmatched_diff <- mean(y_vec[tr_idx]) - mean(y_vec[ct_idx])
  cat(sprintf("N = %d (Treated = %d, Control = %d)\\nUnmatched Diff = %.6f\\nMatched ATT = %.6f\\n", nrow(analysis_df), length(tr_idx), length(ct_idx), unmatched_diff, att))
}`;
  }

  if (language === 'python') {
    const prep = buildPythonMatrixPrep(
      spec,
      modelVars,
      includeDataLoader,
      [
        '# Propensity Score Matching (1-to-1 nearest neighbor with replacement) replication script',
        '# Uses statsmodels Logit propensity scores + scikit-learn NearestNeighbors (matches the app).',
      ],
      ['import statsmodels.api as sm', 'from sklearn.neighbors import NearestNeighbors'],
    );
    const covarCols = covariates.map(v => `"${quoteReplicationValue(v)}"`).join(', ');
    return `${prep}
analysis_df["_treat"] = (analysis_df["${quoteReplicationValue(treatment)}"].astype(float) > 0.5).astype(int)
X_ps = sm.add_constant(analysis_df[[${covarCols}]], has_constant="add")
ps = sm.Logit(analysis_df["_treat"], X_ps).fit(disp=False).predict(X_ps).to_numpy()
treated = analysis_df["_treat"].to_numpy() == 1
controls = ~treated
${modelName} = NearestNeighbors(n_neighbors=1).fit(ps[controls].reshape(-1, 1))
indices = ${modelName}.kneighbors(ps[treated].reshape(-1, 1), return_distance=False).ravel()
att = (analysis_df.loc[treated, "${quoteReplicationValue(y)}"].to_numpy() - analysis_df.loc[controls, "${quoteReplicationValue(y)}"].to_numpy()[indices]).mean()
print(f"Nearest-neighbor matched ATT = {att:.6f}")
print(f"Treated N = {int(treated.sum())}, Control N = {int(controls.sum())}")`;
  }

  const prep = buildReplicationDataPrep(spec, 'stata', modelVars, includeDataLoader, [
    '* Propensity Score Matching (1-to-1 nearest neighbor with replacement) replication script',
    '* Requires community package: ssc install psmatch2',
  ]);
  return `${prep}
gen byte _treat = (${treatment} > 0.5)
psmatch2 _treat ${covariates.join(' ')}, outcome(${y}) neighbor(1) logit common
return list`;
}

export function generateCausalReplicationCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName = 'causal_model',
  includeDataLoader = true,
): string {
  const estimator = resolveCausalEstimator(spec.estimator);
  switch (estimator) {
    case 'iv':
      return buildIvCode(spec, language, modelName, includeDataLoader);
    case 'did':
      return buildDidCode(spec, language, modelName, includeDataLoader);
    case 'staggered_did':
      return buildStaggeredDidCode(spec, language, modelName, includeDataLoader);
    case 'rd':
      return buildRdCode(spec, language, modelName, includeDataLoader);
    case 'gmm':
      return buildGmmCode(spec, language, modelName, includeDataLoader);
    case 'synthetic_control':
      return buildSyntheticControlCode(spec, language, modelName, includeDataLoader);
    case 'matching':
      return buildMatchingCode(spec, language, modelName, includeDataLoader);
  }
}
