import {
  buildReplicationDataPrep,
  CanonicalAnalysisSpec,
  formatRFormulaVar,
} from './analysisSpec';
import type { ReplicationLanguage } from './codeAudit';

type NormalizedQuantileSe = 'robust' | 'nid' | 'ker' | 'iid' | 'rank' | 'boot';

function normalizeQuantileSe(raw: unknown): NormalizedQuantileSe {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (value === 'boot' || value === 'bootstrap') return 'boot';
  if (value === 'iid') return 'iid';
  if (value === 'rank') return 'rank';
  if (value === 'ker' || value === 'kernel') return 'ker';
  if (value === 'nid') return 'nid';
  return 'robust';
}

/** Generate equivalent starter scripts for Quantile Regression from one canonical specification. */
export function generateQuantileReplicationCode(
  spec: CanonicalAnalysisSpec,
  language: ReplicationLanguage,
  modelName = 'qr_model',
  includeDataLoader = true,
): string {
  const y = spec.outcome;
  const xs = spec.predictors;
  const variables = [...new Set([y, ...xs].filter(Boolean))];
  const rawTau = spec.options.tau;
  const tau = typeof rawTau === 'number' && Number.isFinite(rawTau) && rawTau > 0 && rawTau < 1
    ? rawTau
    : 0.5;
  const seMethod = normalizeQuantileSe(spec.options.quantileSe);
  const rawReps = spec.options.bootstrapReps;
  const bootstrapReps = typeof rawReps === 'number' && Number.isFinite(rawReps) && rawReps >= 1
    ? Math.round(rawReps)
    : 200;
  const rawSeed = spec.options.seed;
  const seed = typeof rawSeed === 'number' && Number.isFinite(rawSeed)
    ? Math.trunc(rawSeed)
    : 42;

  if (!y) throw new Error('Quantile regression export needs a dependent variable.');

  if (language === 'r') {
    const yExpr = formatRFormulaVar(y);
    const modelFormula = `${yExpr} ~ ${xs.length ? xs.map(formatRFormulaVar).join(' + ') : '1'}`;
    const headerComments = [
      '# Quantile Regression replication script generated from the canonical analysis specification',
      '# Requires quantreg. Install once if needed: install.packages("quantreg")',
    ];
    const prep = buildReplicationDataPrep(spec, 'r', variables, includeDataLoader, headerComments);
    const rSe = seMethod === 'robust' ? 'nid' : seMethod;
    const summaryBlock = seMethod === 'boot'
      ? `set.seed(${seed})\nprint(summary(${modelName}, se = "boot", R = ${bootstrapReps}))`
      : `print(summary(${modelName}, se = "${rSe}"))`;
    const nullName = `null_${modelName}`;
    return `${prep}\n\n${modelName} <- quantreg::rq(${modelFormula}, tau = ${tau}, data = analysis_df)\n${summaryBlock}\n\n# Koenker-Machado Pseudo-R2 (1 - V1 / V0)\n${nullName} <- quantreg::rq(${yExpr} ~ 1, tau = ${tau}, data = analysis_df)\npseudo_r2 <- 1 - ${modelName}$rho / ${nullName}$rho\ncat(sprintf("N = %d\\ntau = %.4f\\nPseudo-R2 = %.6f\\n", nrow(analysis_df), ${tau}, pseudo_r2))\n`;
  }

  if (language === 'python') {
    const prep = buildReplicationDataPrep(
      spec,
      'python',
      variables,
      includeDataLoader,
      ['# Quantile Regression replication script generated from the canonical analysis specification'],
    );
    const pyVcov = seMethod === 'iid' || seMethod === 'rank' ? 'iid' : 'robust';
    const bootNote = seMethod === 'boot'
      ? '# statsmodels QuantReg.fit() uses Powell kernel sandwich SEs (vcov="robust") rather than bootstrap.\n'
      : '';
    return `${prep}\n${bootNote}${modelName} = sm.QuantReg(Y, X)\nresults = ${modelName}.fit(q=${tau}, vcov="${pyVcov}", max_iter=2000, p_tol=1e-8)\nprint(results.summary())\nprint(f"N = {int(results.nobs)}; tau = ${tau}; Pseudo-R2 = {results.prsquared:.6f}")\n`;
  }

  const prep = buildReplicationDataPrep(
    spec,
    'stata',
    variables,
    includeDataLoader,
    ['* Quantile Regression replication script generated from the canonical analysis specification'],
  );
  const qregVars = [y, ...xs].join(' ');
  const commandBlock = seMethod === 'boot'
    ? `set seed ${seed}\nbsqreg ${qregVars}, quantile(${tau}) reps(${bootstrapReps})`
    : seMethod === 'iid' || seMethod === 'rank'
      ? `qreg ${qregVars}, quantile(${tau})`
      : `qreg ${qregVars}, quantile(${tau}) vce(robust)`;
  return `${prep}\n${commandBlock}\n`;
}
