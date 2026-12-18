import {
  buildReplicationDataPrep,
  CanonicalAnalysisSpec,
  formatRFormulaVar,
  quoteReplicationValue,
} from './analysisSpec';
import type { ReplicationLanguage } from './codeAudit';

export type PanelModelType = 'fe' | 're' | 'pooled';

function resolvePanelType(spec: CanonicalAnalysisSpec): PanelModelType {
  const optType = typeof spec.options.panelType === 'string'
    ? spec.options.panelType.trim().toLowerCase()
    : '';
  if (optType === 're' || optType === 'panel_re') return 're';
  if (optType === 'pooled') return 'pooled';
  if (optType === 'fe' || optType === 'panel_fe') return 'fe';

  const est = spec.estimator.toLowerCase();
  if (est === 'panel_re' || est === 're') return 're';
  if (est === 'pooled') return 'pooled';
  return 'fe';
}

function readOptionString(options: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = options[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

/** Generate equivalent starter scripts for Panel FE, Panel RE, and Pooled OLS from one canonical specification. */
export function generatePanelReplicationCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName?: string,
  includeDataLoader = true,
): string {
  const y = spec.outcome;
  const xs = spec.predictors;
  const panelType = resolvePanelType(spec);
  const panelId = readOptionString(spec.options, 'panelId', 'entityId', 'entity');
  const timeId = readOptionString(spec.options, 'timeId', 'time');
  const timeEffects = Boolean(spec.options.timeEffects || spec.options.twoWay);
  const includeHausman = Boolean(spec.options.includeHausman);
  const cluster = spec.inference.cluster;
  const seType = (spec.inference.correction || 'HC1').toUpperCase();
  const resolvedModelName = modelName || (
    panelType === 're' ? 're_model' : panelType === 'pooled' ? 'pooled_model' : 'fe_model'
  );

  if (!y) throw new Error('Panel export needs a dependent variable.');
  if (panelType !== 'pooled' && !panelId) {
    throw new Error('Panel FE/RE export needs a panel entity ID (panelId).');
  }
  if (panelType !== 'pooled' && !timeId) {
    throw new Error('Panel FE/RE export needs a time variable (timeId).');
  }
  if (spec.inference.mode === 'clustered' && !cluster) {
    throw new Error('Clustered panel export needs a cluster variable.');
  }

  const variables = [
    ...new Set([
      y,
      ...xs,
      ...(panelType === 'pooled' ? [] : [panelId, timeId]),
      ...(cluster ? [cluster] : []),
    ].filter(Boolean)),
  ];

  if (language === 'r') {
    const formula = `${formatRFormulaVar(y)} ~ ${xs.length ? xs.map(formatRFormulaVar).join(' + ') : '1'}`;
    const label = panelType === 're' ? 'Panel RE' : panelType === 'pooled' ? 'Pooled OLS' : 'Panel FE';
    const headerComments = [
      `# ${label} replication script generated from the canonical analysis specification`,
      ...(panelType !== 'pooled'
        ? ['# Requires plm. Install once if needed: install.packages("plm")']
        : []),
    ];
    const prep = buildReplicationDataPrep(spec, 'r', variables, includeDataLoader, headerComments);

    if (panelType === 'pooled') {
      const inference = spec.inference.mode === 'clustered'
        ? `\nlibrary(sandwich)\nlibrary(lmtest)\nprint(coeftest(${resolvedModelName}, vcov = sandwich::vcovCL(${resolvedModelName}, cluster = analysis_df[["${quoteReplicationValue(cluster!)}"]])))`
        : spec.inference.mode === 'robust'
          ? `\nlibrary(sandwich)\nlibrary(lmtest)\nprint(coeftest(${resolvedModelName}, vcov = sandwich::vcovHC(${resolvedModelName}, type = "${seType}")))`
          : '';
      return `${prep}\n\n${resolvedModelName} <- lm(${formula}, data = analysis_df)\nprint(summary(${resolvedModelName}))${inference}\n`;
    }

    const needSandwich = spec.inference.mode === 'clustered' && cluster !== panelId && cluster !== timeId;
    const pkgLines = [
      'library(plm)',
      ...(spec.inference.mode !== 'classical' ? ['library(lmtest)'] : []),
      ...(needSandwich ? ['library(sandwich)'] : []),
    ].join('\n');
    const effectArg = timeEffects ? ', effect = "twoways"' : '';
    const feCall = `plm(${formula}, data = panel_df, model = "within"${effectArg})`;
    const reCall = `plm(${formula}, data = panel_df, model = "random", random.method = "swar")`;
    const mainCall = panelType === 'fe' ? feCall : reCall;

    let inference = '';
    if (spec.inference.mode === 'clustered') {
      if (cluster === panelId) {
        inference = `\nprint(coeftest(${resolvedModelName}, vcov = plm::vcovHC(${resolvedModelName}, cluster = "group")))`;
      } else if (cluster === timeId) {
        inference = `\nprint(coeftest(${resolvedModelName}, vcov = plm::vcovHC(${resolvedModelName}, cluster = "time")))`;
      } else {
        inference = `\nprint(coeftest(${resolvedModelName}, vcov = sandwich::vcovCL(${resolvedModelName}, cluster = analysis_df[["${quoteReplicationValue(cluster!)}"]])))`;
      }
    } else if (spec.inference.mode === 'robust') {
      inference = `\nprint(coeftest(${resolvedModelName}, vcov = plm::vcovHC(${resolvedModelName}, type = "${seType}")))`;
    }

    let hausmanBlock = '';
    if (includeHausman) {
      const feVar = panelType === 'fe' ? resolvedModelName : 'fe_model';
      const reVar = panelType === 're' ? resolvedModelName : 're_model';
      const counterpartLine = panelType === 'fe'
        ? `${reVar} <- ${reCall}\nprint(summary(${reVar}))`
        : `${feVar} <- ${feCall}\nprint(summary(${feVar}))`;
      hausmanBlock = `\n\n# Hausman specification test (FE vs. RE)\n${counterpartLine}\nprint(phtest(${feVar}, ${reVar}))`;
    }

    return `${prep}\n\n${pkgLines}\npanel_df <- pdata.frame(analysis_df, index = c("${quoteReplicationValue(panelId)}", "${quoteReplicationValue(timeId)}"))\n${resolvedModelName} <- ${mainCall}\nprint(summary(${resolvedModelName}))${inference}${hausmanBlock}\n`;
  }

  if (language === 'python') {
    const label = panelType === 're' ? 'Panel RE' : panelType === 'pooled' ? 'Pooled OLS' : 'Panel FE';
    const prep = buildReplicationDataPrep(
      spec,
      'python',
      variables,
      includeDataLoader,
      [`# ${label} replication script generated from the canonical analysis specification`],
    );

    if (panelType === 'pooled') {
      let fitLine = `results = ${resolvedModelName}.fit()`;
      if (spec.inference.mode === 'clustered') {
        fitLine = `results = ${resolvedModelName}.fit(cov_type="cluster", cov_kwds={"groups": analysis_df["${quoteReplicationValue(cluster!)}"]}, use_t=True)`;
      } else if (spec.inference.mode === 'robust') {
        fitLine = `results = ${resolvedModelName}.fit(cov_type="${seType}", use_t=True)`;
      }
      return `${prep}\n${resolvedModelName} = sm.OLS(Y, X, missing="raise")\n${fitLine}\nprint(results.summary())\n`;
    }

    const xCols = xs.map(name => `"${quoteReplicationValue(name)}"`).join(', ');
    const xPanelFrame = xs.length ? `panel_df[[${xCols}]]` : 'pd.DataFrame(index=panel_df.index)';
    const imports = includeHausman
      ? 'from linearmodels.panel import PanelOLS, RandomEffects\nfrom scipy import stats'
      : panelType === 'fe'
        ? 'from linearmodels.panel import PanelOLS'
        : 'from linearmodels.panel import RandomEffects';

    let fitArgs = 'cov_type="unadjusted", debiased=True';
    if (spec.inference.mode === 'clustered') {
      if (cluster === panelId) {
        fitArgs = 'cov_type="clustered", cluster_entity=True, debiased=True';
      } else if (cluster === timeId) {
        fitArgs = 'cov_type="clustered", cluster_time=True, debiased=True';
      } else {
        fitArgs = `cov_type="clustered", clusters=panel_df["${quoteReplicationValue(cluster!)}"], debiased=True`;
      }
    } else if (spec.inference.mode === 'robust') {
      fitArgs = 'cov_type="robust", debiased=True';
    }

    const feSetup = `X_fe = ${xPanelFrame}\nfe_fit = PanelOLS(Y_panel, X_fe, entity_effects=True${timeEffects ? ', time_effects=True' : ''})`;
    const reSetup = `X_re = sm.add_constant(${xPanelFrame}, has_constant="add")\nre_fit = RandomEffects(Y_panel, X_re)`;

    const modelBlock = panelType === 'fe'
      ? `X_panel = ${xPanelFrame}\n${resolvedModelName} = PanelOLS(Y_panel, X_panel, entity_effects=True${timeEffects ? ', time_effects=True' : ''})\nresults = ${resolvedModelName}.fit(${fitArgs})\nprint(results.summary)`
      : `X_panel = sm.add_constant(${xPanelFrame}, has_constant="add")\n${resolvedModelName} = RandomEffects(Y_panel, X_panel)\nresults = ${resolvedModelName}.fit(${fitArgs})\nprint(results.summary)`;

    let hausmanBlock = '';
    if (includeHausman) {
      const feResultExpr = panelType === 'fe'
        ? `${resolvedModelName}.fit(cov_type="unadjusted", debiased=True)`
        : `${feSetup}\nfe_res = fe_fit.fit(cov_type="unadjusted", debiased=True)`;
      const reResultExpr = panelType === 're'
        ? `${resolvedModelName}.fit(cov_type="unadjusted", debiased=True)`
        : `${reSetup}\nre_res = re_fit.fit(cov_type="unadjusted", debiased=True)`;
      hausmanBlock = `\n\n# Hausman specification test (FE vs. RE on common time-varying regressors)\n${panelType === 'fe' ? `fe_res = ${feResultExpr}\n${reResultExpr}` : `${reResultExpr}\n${feResultExpr}`}\ncommon_vars = [c for c in fe_res.params.index if c in re_res.params.index]\nb_diff = fe_res.params[common_vars] - re_res.params[common_vars]\nv_diff = fe_res.cov.loc[common_vars, common_vars] - re_res.cov.loc[common_vars, common_vars]\nhausman_stat = float(b_diff.T @ np.linalg.pinv(v_diff.values) @ b_diff)\nhausman_p = float(1.0 - stats.chi2.cdf(max(hausman_stat, 0.0), df=len(common_vars)))\nprint(f"Hausman chi2({len(common_vars)}) = {hausman_stat:.4f}, p = {hausman_p:.6f}")`;
    }

    return `${prep}\n${imports}\npanel_df = analysis_df.set_index(["${quoteReplicationValue(panelId)}", "${quoteReplicationValue(timeId)}"])\nY_panel = panel_df["${quoteReplicationValue(y)}"]\n${modelBlock}${hausmanBlock}\n`;
  }

  const label = panelType === 're' ? 'Panel RE' : panelType === 'pooled' ? 'Pooled OLS' : 'Panel FE';
  const prep = buildReplicationDataPrep(
    spec,
    'stata',
    variables,
    includeDataLoader,
    [`* ${label} replication script generated from the canonical analysis specification`],
  );
  const varsStr = [y, ...xs].join(' ');
  const seOption = spec.inference.mode === 'clustered'
    ? `, vce(cluster ${cluster})`
    : spec.inference.mode === 'robust'
      ? ', vce(robust)'
      : '';

  if (panelType === 'pooled') {
    return `${prep}\nregress ${varsStr}${seOption}\n`;
  }

  const xtsetBlock = `* Convert string entity IDs safely before xtset\nlocal panel_id "${panelId}"\ncapture confirm string variable ${panelId}\nif !_rc {\n    encode ${panelId}, gen(_panel_id_num)\n    local panel_id "_panel_id_num"\n}\nxtset \`panel_id' ${timeId}`;
  const timeDummyClause = panelType === 'fe' && timeEffects ? ` i.${timeId}` : '';
  const feVceNote = panelType === 'fe' && spec.inference.mode !== 'classical'
    ? `* Note: In Stata, xtreg, fe vce(robust) automatically clusters standard errors by the panel entity ID.\n`
    : '';
  const estimatorSuffix = panelType === 'fe' ? 'fe' : 're';
  const mainCmd = spec.inference.mode === 'classical'
    ? `xtreg ${varsStr}${timeDummyClause}, ${estimatorSuffix}`
    : `xtreg ${varsStr}${timeDummyClause}, ${estimatorSuffix} ${seOption.replace(/^,\s*/, '')}`;

  let hausmanBlock = '';
  if (includeHausman) {
    hausmanBlock = `\n\n* Hausman specification test (uses classical SEs as required by Stata's hausman command)\nquietly xtreg ${varsStr}${timeEffects ? ` i.${timeId}` : ''}, fe\nestimates store fe_model\nquietly xtreg ${varsStr}, re\nestimates store re_model\nhausman fe_model re_model`;
  }

  return `${prep}\n${xtsetBlock}\n${feVceNote}${mainCmd}${hausmanBlock}\n`;
}
