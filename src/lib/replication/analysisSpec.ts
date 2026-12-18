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

const NON_ROBUST_CORRECTIONS = new Set(['none', 'classical', 'iid', 'cluster']);
const R_RESERVED_IDENTIFIERS = new Set([
  'if', 'else', 'repeat', 'while', 'function', 'for', 'in', 'next', 'break',
  'TRUE', 'FALSE', 'NULL', 'Inf', 'NaN', 'NA', 'NA_integer_', 'NA_real_',
  'NA_complex_', 'NA_character_',
]);

/** Escape backslashes and double quotes for generated script string literals. */
export function quoteReplicationValue(value: string): string {
  return value.replace(/\\/g, '/').replace(/"/g, '\\"');
}

/** Backtick-escape non-syntactic R variable names inside model formulas. */
export function formatRFormulaVar(name: string): string {
  const isSyntactic = /^(?:[A-Za-z][A-Za-z0-9._]*|\.[A-Za-z._][A-Za-z0-9._]*)$/.test(name);
  if (isSyntactic && !R_RESERVED_IDENTIFIERS.has(name)) {
    return name;
  }
  return `\`${name.replace(/`/g, '\\`')}\``;
}

/** Extract finite numeric missing-value sentinel codes from spec options. */
export function extractMissingCodes(options: Record<string, unknown>): number[] {
  return Array.isArray(options.missingCodes)
    ? options.missingCodes.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    : [];
}

/** Build shared dataset-loading, missing-code replacement, and complete-case filtering code. */
export function buildReplicationDataPrep(
  spec: CanonicalAnalysisSpec,
  language: 'r' | 'python' | 'stata',
  variables: string[],
  includeDataLoader: boolean,
  headerComments: string[] = [],
): string {
  const y = spec.outcome;
  const xs = spec.predictors;
  const datasetPath = quoteReplicationValue(spec.dataset.path || 'dataset.csv');
  const missingCodes = extractMissingCodes(spec.options);
  const header = includeDataLoader && headerComments.length > 0 ? `${headerComments.join('\n')}\n` : '';

  if (language === 'r') {
    const variableNames = variables.map(name => `"${quoteReplicationValue(name)}"`).join(', ');
    const missingCodeHandling = missingCodes.length
      ? `df[] <- lapply(df, function(column) { if (is.numeric(column)) column[column %in% c(${missingCodes.join(', ')})] <- NA; column })\n`
      : '';
    const loader = includeDataLoader
      ? `${header}df <- read.csv("${datasetPath}", check.names = FALSE)\n${missingCodeHandling}`
      : '';
    return `${loader}model_vars <- c(${variableNames})\nanalysis_df <- df[complete.cases(df[, model_vars, drop = FALSE]), model_vars, drop = FALSE]`;
  }

  if (language === 'python') {
    const pythonVariables = variables.map(name => `"${quoteReplicationValue(name)}"`).join(', ');
    const xColumns = xs.map(name => `"${quoteReplicationValue(name)}"`).join(', ');
    const xFrame = xs.length ? `analysis_df[[${xColumns}]]` : 'analysis_df[[]]';
    const missingCodeHandling = missingCodes.length
      ? `df.replace([${missingCodes.join(', ')}], np.nan, inplace=True)\n`
      : '';
    const loader = includeDataLoader
      ? `${header}import numpy as np\nimport pandas as pd\nimport statsmodels.api as sm\ndf = pd.read_csv("${datasetPath}")\n${missingCodeHandling}`
      : '';
    return `${loader}model_vars = [${pythonVariables}]\nanalysis_df = df[model_vars].dropna().copy()\nY = analysis_df["${quoteReplicationValue(y)}"]\nX = sm.add_constant(${xFrame}, has_constant="add")`;
  }

  const stataMissingCodes = missingCodes.length ? `mvdecode _all, mv(${missingCodes.join(' ')})\n` : '';
  const loader = includeDataLoader
    ? `${header}import delimited using "${datasetPath}", clear varnames(1) case(preserve)\n${stataMissingCodes}`
    : '';
  return `${loader}keep if !missing(${variables.join(', ')})`;
}

/** Build the shared, language-neutral description used by code exporters and checks. */
export function createCanonicalAnalysisSpec(input: AnalysisSpecInput): CanonicalAnalysisSpec {
  const normalizedPath = input.datasetPath
    ?.trim()
    .replace(/^Uploaded:\s*/i, '')
    .replace(/\\/g, '/')
    .trim();
  const datasetPath = normalizedPath || undefined;
  const cluster = input.clusterVar?.trim() || undefined;
  const rawCorrection = input.correction?.trim() || undefined;
  const correction = rawCorrection && !NON_ROBUST_CORRECTIONS.has(rawCorrection.toLowerCase())
    ? rawCorrection
    : undefined;
  const isRobust = Boolean(input.robust) || (input.robust !== false && Boolean(correction));
  const mode: InferenceMode = cluster ? 'clustered' : isRobust ? 'robust' : 'classical';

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
      correction,
      cluster,
    },
    options: { ...((input.options || {}) as Record<string, unknown>) },
  };
}
