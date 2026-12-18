export type InferenceMode = 'classical' | 'robust' | 'clustered';

export interface CanonicalAnalysisSpec {
  schemaVersion: 1;
  module: string;
  family: string;
  estimator: string;
  outcome: string;
  predictors: string[];
  dataset: {
    path?: string;
    format: 'csv' | 'unknown';
  };
  inference: {
    mode: InferenceMode;
    correction?: string;
    cluster?: string;
  };
  options: Record<string, unknown>;
}

export interface AnalysisSpecInput {
  module: string;
  family: string;
  estimator?: string;
  outcome: string;
  predictors?: string[];
  datasetPath?: string;
  robust?: boolean;
  correction?: string;
  clusterVar?: string;
  options?: object;
}

/** Build the shared, language-neutral description used by code exporters and checks. */
export function createCanonicalAnalysisSpec(input: AnalysisSpecInput): CanonicalAnalysisSpec {
  const datasetPath = input.datasetPath?.trim() || undefined;
  const cluster = input.clusterVar?.trim() || undefined;
  const mode: InferenceMode = cluster ? 'clustered' : input.robust ? 'robust' : 'classical';

  return {
    schemaVersion: 1,
    module: input.module.trim(),
    family: input.family.trim(),
    estimator: (input.estimator || input.family).trim().toLowerCase(),
    outcome: input.outcome.trim(),
    predictors: (input.predictors || []).map(value => value.trim()).filter(Boolean),
    dataset: {
      path: datasetPath,
      format: datasetPath && /\.csv$/i.test(datasetPath) ? 'csv' : 'unknown',
    },
    inference: {
      mode,
      correction: input.correction?.trim() || undefined,
      cluster,
    },
    options: Object.assign({}, input.options || {}),
  };
}
