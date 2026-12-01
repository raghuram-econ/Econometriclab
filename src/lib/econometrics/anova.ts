import jStat from 'jstat';
import { solveQR } from './estimators';

export interface TwoWayAnovaResult {
  outcome: string;
  factorA: string;
  factorB: string;
  n: number;
  excludedRows: number;
  rows: Array<{ source: string; ss: number | null; df: number | null; ms: number | null; f: number | null; p: number | null }>;
  methodNote: string;
}

/** Type II two-way fixed-effects ANOVA with interaction, using nested QR fits. */
export function calculateTwoWayAnova(
  data: unknown[],
  outcomeVar: string,
  factorAVar: string,
  factorBVar: string
): TwoWayAnovaResult {
  if (!Array.isArray(data) || data.length === 0) throw new Error('The selected dataset has no rows to analyze.');
  if (!outcomeVar || !factorAVar || !factorBVar) throw new Error('Choose a numeric outcome and both categorical factors.');
  if (new Set([outcomeVar, factorAVar, factorBVar]).size !== 3) throw new Error('Choose three different columns for outcome, Factor A, and Factor B.');

  const records: Array<{ y: number; a: string; b: string }> = [];
  const aLabels = new Map<string, string>();
  const bLabels = new Map<string, string>();
  let excludedRows = 0;
  const keyFor = (value: unknown) => `${typeof value}:${String(value).trim()}`;

  for (const item of data) {
    if (!item || typeof item !== 'object') { excludedRows++; continue; }
    const row = item as Record<string, unknown>;
    const rawY = row[outcomeVar];
    const y = typeof rawY === 'number' ? rawY : typeof rawY === 'string' && rawY.trim() ? Number(rawY) : Number.NaN;
    const rawA = row[factorAVar];
    const rawB = row[factorBVar];
    if (!Number.isFinite(y) || rawA == null || rawB == null || !String(rawA).trim() || !String(rawB).trim()) { excludedRows++; continue; }
    const a = keyFor(rawA);
    const b = keyFor(rawB);
    aLabels.set(a, String(rawA).trim());
    bLabels.set(b, String(rawB).trim());
    records.push({ y, a, b });
  }

  const aLevels = [...aLabels.keys()].sort((x, y) => (aLabels.get(x) ?? '').localeCompare(aLabels.get(y) ?? ''));
  const bLevels = [...bLabels.keys()].sort((x, y) => (bLabels.get(x) ?? '').localeCompare(bLabels.get(y) ?? ''));
  if (aLevels.length < 2 || bLevels.length < 2) throw new Error('Two-way ANOVA needs at least two observed categories in each factor.');

  const aIndex = new Map(aLevels.map((level, i) => [level, i]));
  const bIndex = new Map(bLevels.map((level, i) => [level, i]));
  const cellCounts = new Map<string, number>();
  for (const item of records) {
    const cell = `${item.a}\u0000${item.b}`;
    cellCounts.set(cell, (cellCounts.get(cell) ?? 0) + 1);
  }
  const expectedCells = aLevels.length * bLevels.length;
  if (cellCounts.size !== expectedCells) throw new Error('Some Factor A × Factor B combinations have no observations. Fill the missing groups or choose different factors so every combination is represented.');

  const columns = {
    base: ['Intercept'],
    a: aLevels.slice(1).map((_, i) => `A${i + 1}`),
    b: bLevels.slice(1).map((_, i) => `B${i + 1}`),
    interaction: aLevels.slice(1).flatMap((_, i) => bLevels.slice(1).map((__, j) => `A${i + 1}:B${j + 1}`))
  };
  const makeDesign = (includeA: boolean, includeB: boolean, includeInteraction: boolean) => records.map(record => {
    const ai = aIndex.get(record.a) ?? 0;
    const bi = bIndex.get(record.b) ?? 0;
    const vector = [1];
    if (includeA) for (let i = 1; i < aLevels.length; i++) vector.push(ai === i ? 1 : 0);
    if (includeB) for (let j = 1; j < bLevels.length; j++) vector.push(bi === j ? 1 : 0);
    if (includeInteraction) {
      for (let i = 1; i < aLevels.length; i++) for (let j = 1; j < bLevels.length; j++) vector.push(ai === i && bi === j ? 1 : 0);
    }
    return vector;
  });
  const y = records.map(record => record.y);
  const fit = (includeA: boolean, includeB: boolean, includeInteraction: boolean) => {
    const x = makeDesign(includeA, includeB, includeInteraction);
    const solved = solveQR(x, y, ['Intercept', ...(includeA ? columns.a : []), ...(includeB ? columns.b : []), ...(includeInteraction ? columns.interaction : [])]);
    if (solved.droppedVariables.length) throw new Error('The selected factors are not estimable with this dataset. Check for empty or redundant category combinations.');
    const sse = x.reduce((sum, row, i) => {
      const predicted = row.reduce((total, value, j) => total + value * (solved.beta[j] ?? 0), 0);
      return sum + (y[i]! - predicted) ** 2;
    }, 0);
    return { sse, rank: solved.activeIndices.length };
  };

  const bOnly = fit(false, true, false);
  const aOnly = fit(true, false, false);
  const additive = fit(true, true, false);
  const full = fit(true, true, true);
  const dfError = records.length - full.rank;
  if (dfError <= 0) throw new Error('There are not enough repeated observations in the factor combinations to estimate error. Add observations within each combination.');
  const ssError = full.sse;
  const msError = ssError / dfError;
  const ssTotal = y.reduce((sum, value) => sum + (value - y.reduce((a, b) => a + b, 0) / y.length) ** 2, 0);

  const effect = (source: string, reduced: { sse: number; rank: number }, expanded: { sse: number; rank: number }) => {
    const df = expanded.rank - reduced.rank;
    const ss = Math.max(0, reduced.sse - expanded.sse);
    const ms = df > 0 ? ss / df : Number.NaN;
    const f = msError > 0 && df > 0 ? ms / msError : (ms > 0 ? Number.POSITIVE_INFINITY : 0);
    const p = Number.isFinite(f) ? Math.max(0, Math.min(1, 1 - jStat.centralF.cdf(f, df, dfError))) : (f === Number.POSITIVE_INFINITY ? 0 : 1);
    return { source, ss, df, ms, f, p };
  };
  const factorA = effect(`${factorAVar} (Factor A)`, bOnly, additive);
  const factorB = effect(`${factorBVar} (Factor B)`, aOnly, additive);
  const interaction = effect(`${factorAVar} × ${factorBVar} (Interaction)`, additive, full);
  return {
    outcome: outcomeVar,
    factorA: factorAVar,
    factorB: factorBVar,
    n: records.length,
    excludedRows,
    rows: [
      factorA,
      factorB,
      interaction,
      { source: 'Error (Residual)', ss: ssError, df: dfError, ms: msError, f: null, p: null },
      { source: 'Total', ss: ssTotal, df: records.length - 1, ms: null, f: null, p: null }
    ],
    methodNote: 'Type II partial sums of squares. Main effects are adjusted for the other main effect; the interaction is tested against the additive model. Interpret main effects cautiously if the interaction is significant. Standard ANOVA assumptions (independent observations, residual normality, and equal variances) are not tested here.'
  };
}

export interface OneWayAnovaGroup {
  group: string;
  n: number;
  mean: number;
  standardDeviation: number | null;
}

export interface OneWayAnovaResult {
  outcome: string;
  factor: string;
  n: number;
  excludedRows: number;
  dfBetween: number;
  dfWithin: number;
  dfTotal: number;
  ssBetween: number;
  ssWithin: number;
  ssTotal: number;
  msBetween: number;
  msWithin: number;
  fStatistic: number;
  pValue: number;
  etaSquared: number;
  groups: OneWayAnovaGroup[];
}

/** Classical one-way ANOVA. Missing outcomes/groups are omitted listwise. */
export function calculateOneWayAnova(
  data: unknown[],
  outcomeVar: string,
  factorVar: string
): OneWayAnovaResult {
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('The selected dataset has no rows to analyze.');
  }
  if (!outcomeVar || !factorVar) {
    throw new Error('Choose both a numeric outcome and a grouping variable.');
  }
  if (outcomeVar === factorVar) {
    throw new Error('Choose different variables for the outcome and grouping factor.');
  }

  const grouped = new Map<string, { label: string; values: number[] }>();
  let excludedRows = 0;
  for (const row of data) {
    if (!row || typeof row !== 'object') {
      excludedRows++;
      continue;
    }
    const record = row as Record<string, unknown>;
    const rawY = record[outcomeVar];
    const rawGroup = record[factorVar];
    const y = typeof rawY === 'number'
      ? rawY
      : typeof rawY === 'string' && rawY.trim() !== ''
        ? Number(rawY)
        : Number.NaN;
    const groupLabel = rawGroup == null ? '' : String(rawGroup).trim();
    if (!Number.isFinite(y) || groupLabel === '') {
      excludedRows++;
      continue;
    }
    const key = `${typeof rawGroup}:${groupLabel}`;
    const group = grouped.get(key) ?? { label: groupLabel, values: [] };
    group.values.push(y);
    grouped.set(key, group);
  }

  if (grouped.size < 2) {
    throw new Error('One-way ANOVA needs at least two non-empty groups with numeric outcome values.');
  }
  const n = Array.from(grouped.values()).reduce((sum, group) => sum + group.values.length, 0);
  const k = grouped.size;
  const dfBetween = k - 1;
  const dfWithin = n - k;
  if (dfWithin <= 0) {
    throw new Error('There are too few complete observations to estimate within-group variation. Add more observations to the groups.');
  }

  const allValues = Array.from(grouped.values()).flatMap(group => group.values);
  const grandMean = allValues.reduce((sum, value) => sum + value, 0) / n;
  const groupSummaries = Array.from(grouped.values())
    .map(group => {
      const mean = group.values.reduce((sum, value) => sum + value, 0) / group.values.length;
      const withinSumSquares = group.values.reduce((sum, value) => sum + (value - mean) ** 2, 0);
      const standardDeviation = group.values.length > 1
        ? Math.sqrt(withinSumSquares / (group.values.length - 1))
        : null;
      return { ...group, mean, withinSumSquares, standardDeviation };
    })
    .sort((a, b) => a.label.localeCompare(b.label));

  const ssBetween = groupSummaries.reduce(
    (sum, group) => sum + group.values.length * (group.mean - grandMean) ** 2,
    0
  );
  const ssWithin = groupSummaries.reduce((sum, group) => sum + group.withinSumSquares, 0);
  const ssTotal = allValues.reduce((sum, value) => sum + (value - grandMean) ** 2, 0);
  const msBetween = ssBetween / dfBetween;
  const msWithin = ssWithin / dfWithin;

  let fStatistic: number;
  let pValue: number;
  if (msWithin === 0) {
    fStatistic = msBetween === 0 ? 0 : Number.POSITIVE_INFINITY;
    pValue = msBetween === 0 ? 1 : 0;
  } else {
    fStatistic = Math.max(0, msBetween / msWithin);
    const cdf = jStat.centralF.cdf(fStatistic, dfBetween, dfWithin);
    pValue = Number.isFinite(cdf) ? Math.min(1, Math.max(0, 1 - cdf)) : Number.NaN;
    if (!Number.isFinite(pValue)) {
      throw new Error('The F-distribution calculation failed for these group sizes and outcome values.');
    }
  }

  return {
    outcome: outcomeVar,
    factor: factorVar,
    n,
    excludedRows,
    dfBetween,
    dfWithin,
    dfTotal: n - 1,
    ssBetween,
    ssWithin,
    ssTotal,
    msBetween,
    msWithin,
    fStatistic,
    pValue,
    etaSquared: ssTotal > 0 ? Math.min(1, Math.max(0, ssBetween / ssTotal)) : 0,
    groups: groupSummaries.map(group => ({
      group: group.label,
      n: group.values.length,
      mean: group.mean,
      standardDeviation: group.standardDeviation
    }))
  };
}
