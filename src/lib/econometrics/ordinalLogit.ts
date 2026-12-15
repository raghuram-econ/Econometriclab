import * as math from 'mathjs';
import jStat from 'jstat';

export interface OrdinalLogitCoefficient {
  variable: string;
  estimate: number;
  stdError: number | null;
  zStat: number | null;
  pValue: number | null;
  oddsRatio: number;
}

export interface OrdinalLogitResult {
  n: number;
  categories: number[];
  cutpoints: number[];
  coefficients: OrdinalLogitCoefficient[];
  averagePredictedProbabilities: Array<{ category: number; probability: number }>;
  logLikelihood: number;
  nullLogLikelihood: number;
  lrStatistic: number;
  lrDf: number;
  lrPValue: number;
  pseudoRSquared: number;
  aic: number;
  bic: number;
  converged: boolean;
  iterations: number;
}

const logistic = (x: number) => x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
const logisticPdf = (x: number) => {
  const p = logistic(x);
  return p * (1 - p);
};
const softplus = (x: number) => x > 30 ? x : Math.log1p(Math.exp(x));
const inverseSoftplus = (x: number) => x > 30 ? x : Math.log(Math.expm1(Math.max(x, 1e-8)));
const logit = (p: number) => Math.log(p / (1 - p));

function thresholdsFromParameters(theta: number[], predictorCount: number, categoryCount: number): number[] {
  const thresholds = [theta[predictorCount] ?? 0];
  for (let j = 1; j < categoryCount - 1; j++) {
    thresholds.push(thresholds[j - 1]! + softplus(theta[predictorCount + j] ?? 0));
  }
  return thresholds;
}

function negativeLogLikelihoodAndGradient(
  theta: number[],
  x: number[][],
  outcomes: number[],
  categoryCount: number
): { value: number; gradient: number[] } {
  const k = x[0]?.length ?? 0;
  const thresholds = thresholdsFromParameters(theta, k, categoryCount);
  const gradient = new Array(theta.length).fill(0);
  let logLikelihood = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!;
    const category = outcomes[i]!;
    const eta = xi.reduce((sum, value, j) => sum + value * (theta[j] ?? 0), 0);
    const lowerArgument = category > 0 ? thresholds[category - 1]! - eta : Number.NEGATIVE_INFINITY;
    const upperArgument = category < categoryCount - 1 ? thresholds[category]! - eta : Number.POSITIVE_INFINITY;
    const lower = category > 0 ? logistic(lowerArgument) : 0;
    const upper = category < categoryCount - 1 ? logistic(upperArgument) : 1;
    const probability = Math.max(1e-14, upper - lower);
    logLikelihood += Math.log(probability);

    const lowerDensity = category > 0 ? logisticPdf(lowerArgument) : 0;
    const upperDensity = category < categoryCount - 1 ? logisticPdf(upperArgument) : 0;
    const etaDerivative = (lowerDensity - upperDensity) / probability;
    for (let j = 0; j < k; j++) gradient[j] = (gradient[j] ?? 0) - etaDerivative * xi[j]!;

    const thresholdDerivative = new Array(categoryCount - 1).fill(0);
    if (category < categoryCount - 1) thresholdDerivative[category] = upperDensity / probability;
    if (category > 0) thresholdDerivative[category - 1] = (thresholdDerivative[category - 1] ?? 0) - lowerDensity / probability;
    gradient[k] = (gradient[k] ?? 0) - thresholdDerivative.reduce((sum, value) => sum + value, 0);
    for (let gap = 1; gap < categoryCount - 1; gap++) {
      const chain = logistic(theta[k + gap] ?? 0);
      const derivative = thresholdDerivative.slice(gap).reduce((sum, value) => sum + value, 0) * chain;
      gradient[k + gap] = (gradient[k + gap] ?? 0) - derivative;
    }
  }
  return { value: -logLikelihood, gradient };
}

function dot(a: number[], b: number[]): number {
  return a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0);
}

function invertHessian(matrix: number[][]): number[][] {
  const inverted = math.inv(matrix) as unknown as number[][];
  if (inverted.some(row => row.some(value => !Number.isFinite(value)))) throw new Error('The observed-information matrix is singular.');
  return inverted;
}

/** Proportional-odds cumulative logit MLE with ordered cutpoints. */
export function estimateOrdinalLogit(
  data: unknown[],
  outcomeVariable: string,
  predictors: string[]
): OrdinalLogitResult {
  if (!Array.isArray(data) || data.length === 0) throw new Error('Load a dataset with observations first.');
  if (!outcomeVariable || predictors.length === 0) throw new Error('Choose an ordinal outcome and at least one predictor.');
  if (predictors.includes(outcomeVariable) || new Set(predictors).size !== predictors.length) throw new Error('The outcome and predictors must be different columns.');

  const rows: Array<{ y: number; x: number[] }> = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const rawY = row[outcomeVariable];
    const rawX = predictors.map(name => row[name]);
    if (rawY == null || String(rawY).trim() === '' || rawX.some(value => value == null || String(value).trim() === '')) continue;
    const y = Number(rawY);
    const x = rawX.map(value => Number(value));
    if (Number.isFinite(y) && x.every(Number.isFinite)) rows.push({ y, x });
  }
  const categories = [...new Set(rows.map(row => row.y))].sort((a, b) => a - b);
  if (categories.length < 3) throw new Error('Ordered Logit requires at least three observed ordered categories.');
  const categoryIndex = new Map(categories.map((value, index) => [value, index]));
  const categoryCount = categories.length;
  const k = predictors.length;
  const n = rows.length;
  const parameterCount = k + categoryCount - 1;
  if (n <= parameterCount + 1) throw new Error('There are too few complete observations for this number of categories and predictors.');

  const means = predictors.map((_, j) => rows.reduce((sum, row) => sum + row.x[j]!, 0) / n);
  const scales = predictors.map((_, j) => {
    const variance = rows.reduce((sum, row) => sum + (row.x[j]! - means[j]!) ** 2, 0) / n;
    const scale = Math.sqrt(variance);
    if (!(scale > 0)) throw new Error(`Predictor '${predictors[j]}' has no variation.`);
    return scale;
  });
  const x = rows.map(row => row.x.map((value, j) => (value - means[j]!) / scales[j]!));
  const outcomes = rows.map(row => categoryIndex.get(row.y)!);
  const counts = categories.map((_, j) => outcomes.filter(value => value === j).length);
  if (counts.some(count => count === 0)) throw new Error('Every selected response category must contain observations.');

  const theta = new Array(parameterCount).fill(0);
  let cumulative = 0;
  let previousThreshold = 0;
  for (let j = 0; j < categoryCount - 1; j++) {
    cumulative += counts[j]! / n;
    const threshold = logit(Math.min(1 - 1e-5, Math.max(1e-5, cumulative)));
    if (j === 0) theta[k] = threshold;
    else theta[k + j] = inverseSoftplus(Math.max(1e-5, threshold - previousThreshold));
    previousThreshold = threshold;
  }

  let inverseHessian: number[][] = Array.from({ length: parameterCount }, (_, i) => Array.from({ length: parameterCount }, (_, j) => i === j ? 1 : 0));
  let current = negativeLogLikelihoodAndGradient(theta, x, outcomes, categoryCount);
  let converged = false;
  let iterations = 0;
  const maxIterations = 500;
  for (; iterations < maxIterations; iterations++) {
    const gradientNorm = Math.max(...current.gradient.map(value => Math.abs(value)));
    if (gradientNorm < 1e-6) { converged = true; break; }
    const direction = inverseHessian.map(row => -dot(row, current.gradient));
    if (dot(direction, current.gradient) >= 0 || direction.some(value => !Number.isFinite(value))) {
      inverseHessian = Array.from({ length: parameterCount }, (_, i) => Array.from({ length: parameterCount }, (_, j) => i === j ? 1 : 0));
      for (let j = 0; j < parameterCount; j++) direction[j] = -(current.gradient[j] ?? 0);
    }
    let step = 1;
    let nextTheta = theta.slice();
    let next = current;
    let accepted = false;
    for (let line = 0; line < 40; line++) {
      const trial = theta.map((value, j) => value + step * (direction[j] ?? 0));
      const evaluated = negativeLogLikelihoodAndGradient(trial, x, outcomes, categoryCount);
      if (Number.isFinite(evaluated.value) && evaluated.value <= current.value + 1e-4 * step * dot(current.gradient, direction)) {
        nextTheta = trial;
        next = evaluated;
        accepted = true;
        break;
      }
      step *= 0.5;
    }
    if (!accepted) {
      if (gradientNorm < 1e-4) { converged = true; break; }
      throw new Error('Ordered Logit did not converge. Try fewer predictors or inspect sparse response categories.');
    }
    const s = nextTheta.map((value, j) => value - theta[j]!);
    const yDiff = next.gradient.map((value, j) => value - current.gradient[j]!);
    const ys = dot(yDiff, s);
    if (ys > 1e-12) {
      const rho = 1 / ys;
      const Hy = inverseHessian.map(row => dot(row, yDiff));
      const yHy = dot(yDiff, Hy);
      inverseHessian = inverseHessian.map((row, i) => row.map((value, j) =>
        value + (1 + yHy * rho) * rho * s[i]! * s[j]! - rho * (s[i]! * Hy[j]! + Hy[i]! * s[j]!)
      ));
    }
    for (let j = 0; j < parameterCount; j++) theta[j] = nextTheta[j]!;
    current = next;
  }
  if (!converged) throw new Error(`Ordered Logit did not converge after ${maxIterations} iterations. Try fewer predictors or more observations per category.`);

  const final = negativeLogLikelihoodAndGradient(theta, x, outcomes, categoryCount);
  const logLikelihood = -final.value;
  const thresholds = thresholdsFromParameters(theta, k, categoryCount);
  const hessian = Array.from({ length: parameterCount }, () => new Array(parameterCount).fill(0));
  for (let j = 0; j < parameterCount; j++) {
    const h = 1e-4 * (1 + Math.abs(theta[j]!));
    const plus = theta.slice(); plus[j] += h;
    const minus = theta.slice(); minus[j] -= h;
    const gradPlus = negativeLogLikelihoodAndGradient(plus, x, outcomes, categoryCount).gradient;
    const gradMinus = negativeLogLikelihoodAndGradient(minus, x, outcomes, categoryCount).gradient;
    for (let i = 0; i < parameterCount; i++) hessian[i]![j] = (gradPlus[i]! - gradMinus[i]!) / (2 * h);
  }
  for (let i = 0; i < parameterCount; i++) for (let j = i + 1; j < parameterCount; j++) {
    const average = (hessian[i]![j]! + hessian[j]![i]!) / 2;
    hessian[i]![j] = average; hessian[j]![i] = average;
  }

  let covariance: number[][] | null = null;
  try { covariance = invertHessian(hessian); } catch { covariance = null; }
  const coefficients = predictors.map((variable, j) => {
    const estimate = theta[j]! / scales[j]!;
    const variance = covariance?.[j]?.[j];
    const stdError = variance != null && variance > 0 ? Math.sqrt(variance) / scales[j]! : null;
    const zStat = stdError && stdError > 0 ? estimate / stdError : null;
    const pValue = zStat == null ? null : 2 * (1 - jStat.normal.cdf(Math.abs(zStat), 0, 1));
    return { variable, estimate, stdError, zStat, pValue, oddsRatio: Math.exp(estimate) };
  });
  // The likelihood is fit on centered/scaled predictors. Report thresholds on
  // the original predictor scale, as R's MASS::polr and statsmodels OrderedModel
  // do: eta_scaled = beta_raw * x - beta_raw * mean, so each threshold shifts
  // by beta_raw * mean when the predictor is returned to its original scale.
  const thresholdShift = coefficients.reduce((sum, coefficient, j) => sum + coefficient.estimate * means[j]!, 0);
  const cutpoints = thresholds.map(value => value + thresholdShift);
  const averagePredictedProbabilities = categories.map((category, categoryNo) => {
    let sum = 0;
    for (const xi of x) {
      const eta = xi.reduce((total, value, j) => total + value * theta[j]!, 0);
      // Predictions use the standardized-scale thresholds with standardized X.
      const lower = categoryNo === 0 ? 0 : logistic(thresholds[categoryNo - 1]! - eta);
      const upper = categoryNo === categoryCount - 1 ? 1 : logistic(thresholds[categoryNo]! - eta);
      sum += Math.max(0, upper - lower);
    }
    return { category, probability: sum / n };
  });
  const nullLogLikelihood = counts.reduce((sum, count) => {
    const probability = count / n;
    return sum + count * Math.log(probability);
  }, 0);
  const lrStatistic = Math.max(0, 2 * (logLikelihood - nullLogLikelihood));
  const lrDf = k;
  const lrPValue = Math.max(0, Math.min(1, 1 - jStat.chisquare.cdf(lrStatistic, lrDf)));
  const parameterCountIncludingCutpoints = k + categoryCount - 1;

  return {
    n,
    categories,
    cutpoints,
    coefficients,
    averagePredictedProbabilities,
    logLikelihood,
    nullLogLikelihood,
    lrStatistic,
    lrDf,
    lrPValue,
    pseudoRSquared: 1 - logLikelihood / nullLogLikelihood,
    aic: -2 * logLikelihood + 2 * parameterCountIncludingCutpoints,
    bic: -2 * logLikelihood + Math.log(n) * parameterCountIncludingCutpoints,
    converged,
    iterations
  };
}
