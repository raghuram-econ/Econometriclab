import { describe, expect, it } from '@jest/globals';
import { calculateChiSquareIndependence } from '../chiSquare';
import { estimateOrdinalLogit } from '../ordinalLogit';

describe('cross-software reference checks: Chi-square and Ordered Logit', () => {
  it('matches SciPy Pearson chi-square for a fixed 3 x 2 contingency table', () => {
    const counts = [[10, 20], [20, 10], [5, 25]];
    const data = counts.flatMap((row, i) => row.flatMap((count, j) =>
      Array.from({ length: count }, () => ({ group: `g${i + 1}`, outcome: `c${j + 1}` }))
    ));

    const result = calculateChiSquareIndependence(data, 'group', 'outcome');

    // scipy.stats.chi2_contingency(counts, correction=False)
    expect(result.observed).toEqual(counts);
    expect(result.chiSquare).toBeCloseTo(16.363636363636363, 10);
    expect(result.df).toBe(2);
    expect(result.pValue).toBeCloseTo(0.00027969294491888744, 10);
    expect(result.sampleSize).toBe(90);
  });

  it('matches statsmodels OrderedModel coefficients, cutpoints, likelihood and information criteria', () => {
    // Deterministic 3-category sample; reference: statsmodels OrderedModel,
    // logit link, BFGS, no explicit intercept.
    const data = Array.from({ length: 600 }, (_, i) => {
      const x = ((i % 61) - 30) / 10;
      const u = ((i * 0.6180339887498949) % 1 + 1) % 1;
      const p0 = 1 / (1 + Math.exp(-(-0.6 - 0.8 * x)));
      const p1 = 1 / (1 + Math.exp(-(0.9 - 0.8 * x)));
      return { y: u < p0 ? 0 : u < p1 ? 1 : 2, x };
    });

    const result = estimateOrdinalLogit(data, 'y', ['x']);
    const coefficient = result.coefficients[0]!;

    expect(result.converged).toBe(true);
    expect(coefficient.estimate).toBeCloseTo(0.8040816071, 5);
    expect(coefficient.stdError).toBeCloseTo(0.0577740264, 5);
    expect(result.cutpoints[0]).toBeCloseTo(-0.58057109, 5);
    expect(result.cutpoints[1]).toBeCloseTo(0.91220437, 5);
    expect(result.averagePredictedProbabilities.map(row => row.probability)).toEqual([
      expect.closeTo(0.4067551220, 5),
      expect.closeTo(0.2533706784, 5),
      expect.closeTo(0.3398741996, 5),
    ]);
    expect(result.logLikelihood).toBeCloseTo(-523.1105521048, 5);
    expect(result.aic).toBeCloseTo(1052.2211042096, 5);
    expect(result.bic).toBeCloseTo(1065.4118931752, 5);
  });
});
