import React, { useState } from 'react';
import { Terminal, Copy, Check, ChevronDown, ChevronUp, FileCode } from 'lucide-react';
import { cn } from '../../lib/utils';
import { createCanonicalAnalysisSpec } from '../../lib/replication/analysisSpec';
import { generateOlsReplicationCode } from '../../lib/replication/olsCodegen';
import { generateQuantileReplicationCode } from '../../lib/replication/quantileCodegen';
import { generatePanelReplicationCode } from '../../lib/replication/panelCodegen';
import { generateArimaReplicationCode } from '../../lib/replication/arimaCodegen';
import { generateAdvancedTimeSeriesCode } from '../../lib/replication/advancedTimeSeriesCodegen';
import { generateLimitedCountReplicationCode } from '../../lib/replication/limitedCountCodegen';
import { generateCausalReplicationCode } from '../../lib/replication/causalCodegen';
import { generateStatModuleReplicationCode } from '../../lib/replication/statModulesCodegen';
import { ReplicationCodeAgent } from './ReplicationCodeAgent';

export interface ShowCodeProps {
  parameters: {
    modelType: "ols" | "quantile" | "logit" | "probit" | "ordered" | "tobit" | "poisson" | "negbin" | "heckman" | "panel_fe" | "panel_re" | "iv" | "did" | "staggered_did" | "rd" | "gmm" | "synthetic_control" | "matching" | "ridge" | "lasso" | "elasticnet" | "kaplan_meier" | "survival_cox" | "pca" | "jarque_bera" | "durbin_watson" | "ramsey_reset" | "anova" | "two_way_anova" | "chi_square" | "arima" | "unit_root" | "cointegration" | "johansen" | "var" | "garch";
    yVariable: string;
    xVariables: string[];
    filePath?: string;
    options?: {
      robust?: boolean;
      clusterVar?: string;
      seType?: "hc0" | "hc1" | "hc2" | "hc3" | "HC0" | "HC1" | "HC2" | "HC3";
      tau?: number;
      quantileSe?: string;
      bootstrapReps?: number;
      seed?: number;
      missingCodes?: number[];
      panelId?: string;
      entityId?: string;
      timeId?: string;
      panelType?: 'fe' | 're' | 'pooled';
      timeEffects?: boolean;
      includeHausman?: boolean;
      instruments?: string[];
      ivEndogenous?: string;
      ivInstrument?: string;
      ivControls?: string[];
      didTreatment?: string;
      didTime?: string;
      didControls?: string[];
      sdidId?: string;
      sdidTime?: string;
      sdidGroup?: string;
      sdidControlGroup?: 'nevertreated' | 'notyettreated';
      rdRunning?: string;
      rdTreatment?: string;
      rdDesign?: 'sharp' | 'fuzzy';
      rdEngine?: 'browser' | 'python' | 'rdrobust';
      rdCutoff?: number;
      rdBandwidth?: number;
      rdPolynomial?: 'linear' | 'quadratic';
      gmmType?: 'difference' | 'system';
      gmmEntity?: string;
      gmmTime?: string;
      scUnitVar?: string;
      scTimeVar?: string;
      scTreatedUnit?: string;
      controlUnits?: string[];
      scPreStart?: number;
      scPreEnd?: number;
      scPostEnd?: number;
      treatment?: string;
      covariates?: string[];
      method?: string;
      replacement?: boolean;
      lambda?: number;
      alpha?: number;
      crossValidated?: boolean;
      timeVar?: string;
      eventVar?: string;
      groupVar?: string;
      variables?: string[];
      factor?: string;
      factorA?: string;
      factorB?: string;
      rowVariable?: string;
      columnVariable?: string;
      orders?: [number, number, number]; // [p, d, q] for ARIMA
      horizon?: number;
      includeConstant?: boolean;
      includeDrift?: boolean;
      confidenceLevel?: number;
      testType?: 'adf' | 'kpss' | 'pp';
      lags?: number;
      kArDiff?: number;
      trend?: 'none' | 'constant' | 'trend';
      seriesVars?: string[];
      garchOrder?: [number, number];
      meanModel?: 'constant' | 'zero';
      distribution?: 'normal' | 't';
      includeGranger?: boolean;
      irfHorizon?: number;
      cutoff?: number; // left-censoring point for Tobit
      limitedType?: string;
      selection?: string;
      outcomeCovariates?: string[];
      exclusions?: string[];
      categories?: number[];
      binaryMap?: { zero: string; one: string };
    };
  };
}

export default function ShowCode({ parameters }: ShowCodeProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'stata' | 'r' | 'python'>('stata');
  const [copied, setCopied] = useState(false);

  const { modelType: inputModelType, yVariable, xVariables, filePath, options: inputOptions = {} } = parameters;
  const advTsTypes = new Set(['unit_root', 'cointegration', 'johansen', 'var', 'garch']);
  const causalNoDefaultX = new Set(['did', 'staggered_did', 'rd', 'gmm', 'synthetic_control', 'kaplan_meier', 'survival_cox', 'pca', 'jarque_bera', 'durbin_watson', 'ramsey_reset', 'anova', 'two_way_anova', 'chi_square']);
  const defaultY = yVariable || (Array.isArray(inputOptions.seriesVars) && inputOptions.seriesVars[0]) || 'y';
  const defaultXVars = inputModelType === 'arima' || advTsTypes.has(inputModelType) || causalNoDefaultX.has(inputModelType)
    ? (xVariables || [])
    : (xVariables && xVariables.length > 0 ? xVariables : ['x1', 'x2', 'x3']);
  const normalizedOptions = (inputModelType === 'panel_fe' || inputModelType === 'panel_re')
    ? {
        ...inputOptions,
        panelId: inputOptions.panelId || inputOptions.entityId || 'id',
        timeId: inputOptions.timeId || 'time',
      }
    : inputOptions;
  const rawSpec = createCanonicalAnalysisSpec({
    module: inputModelType,
    family: inputModelType,
    estimator: inputOptions.limitedType || inputModelType,
    outcome: defaultY,
    predictors: defaultXVars,
    datasetPath: filePath || 'your_data.csv',
    robust: inputOptions.robust,
    correction: inputOptions.seType,
    clusterVar: inputOptions.clusterVar,
    options: normalizedOptions,
  });
  const safeFilePath = rawSpec.dataset.format === 'csv' && rawSpec.dataset.path
    ? rawSpec.dataset.path
    : 'your_data.csv';
  const analysisSpec = safeFilePath === rawSpec.dataset.path
    ? rawSpec
    : { ...rawSpec, dataset: { path: safeFilePath, format: 'csv' as const } };
  const modelType = analysisSpec.family as ShowCodeProps['parameters']['modelType'];
  const options = {
    ...(analysisSpec.options as NonNullable<ShowCodeProps['parameters']['options']>),
    robust: analysisSpec.inference.mode === 'robust',
    clusterVar: analysisSpec.inference.cluster,
  };
  const y = analysisSpec.outcome;
  const xVars = analysisSpec.predictors;
  const robust = analysisSpec.inference.mode === 'robust';
  const clusterVar = analysisSpec.inference.cluster;
  const panelId = options.panelId || 'id';
  const timeId = options.timeId || 'time';
  const instruments = options.instruments || ['z1', 'z2'];
  const orders = options.orders || [1, 1, 1];
  const cutoff = options.cutoff ?? 0;

  // Single-pass tokenizer so HTML attributes never collide with #, quotes, or keywords
  const highlightCode = (code: string, language: 'stata' | 'r' | 'python') => {
    const tokenRegex = language === 'stata'
      ? /(^\s*\*[^\n]*|\/\/[^\n]*)|("(?:\\.|[^"\\])*")|\b(import|delimited|using|use|clear|keep|if|missing|mvdecode|regress|estat|ic|estimates|store|esttab|logit|probit|ologit|margins|heckman|xtset|xtreg|ivregress|2sls|gmm|arima|stcox|stset|tsset|poisson|nbreg|tobit|qreg|bsqreg|set|seed|capture|confirm|string|numeric|variable|encode|gen|double|byte|local|levelsof|display|scalar|quietly|hausman|tsappend|predict|wntestq|list|sort|dfuller|pperron|kpss|egranger|vecrank|var|vargranger|varstable|arch|irf|create|table|csdid|rdrobust|xtabond2|synth|psmatch2)\b|\b(vce|robust|cluster|fe|re|order|se|star|pr2|failure|ll|varnames|case|preserve|quantile|reps|mv|noconstant|residuals|mse|add|in|lags|maxlag|notrend|trend|nocons|distribution|arch|garch|oirf|impulse|response|step|replace|dydx|select|twostep|irr|ivar|gvar|method|notyet|estore|fuzzy|system|onestep|trunit|trperiod|xperiod|outcome|neighbor|common|clean)\b/gm
      : language === 'r'
        ? /(#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(library|read\.csv|complete\.cases|na\.omit|drop_na|feols|modelsummary|lm|coeftest|vcovHC|vcovCL|glm|glm\.nb|tobit|clm|ordered|ordinal|MASS|AER|ivreg|sampleSelection|heckit|Arima|forecast|Box\.test|coxph|Surv|plm|pdata\.frame|pgmm|phtest|ts|summary|binomial|poisson|as\.formula|quantreg|rq|set\.seed|model\.matrix|residuals|hatvalues|crossprod|solve|diag|switch|cat|sprintf|nobs|logLik|AIC|BIC|coef|nrow|ncol|order|length|urca|ur\.df|ur\.kpss|ur\.pp|ca\.jo|vars|VAR|causality|irf|rugarch|ugarchspec|ugarchfit|show|likelihood|infocriteria|seq_len|as\.numeric|as\.integer|as\.character|ifelse|trimws|dnorm|exp|unique|sort|table|sum|did|att_gt|aggte|rdrobust|Synth|dataprep|synth|synth\.tab|MatchIt|matchit|match\.data|dplyr|group_by|arrange|mutate|ungroup|factor|match|setdiff)\b/g
        : /(#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(import|as|from|print|def|return|class|if|else|elif|in|for|while|not)\b|\b(add_constant|OLS|QuantReg|Logit|Probit|OrderedModel|PanelOLS|RandomEffects|IV2SLS|IVGMM|ARIMA|CoxPHFitter|GLM|Poisson|NegativeBinomial|families|fit|summary|get_forecast|summary_frame|acorr_ljungbox|get_margeff|transform_threshold_params|read_csv|dropna|replace|copy|set_index|sort_values|reset_index|groupby|shift|print_summary|debiased|cluster_entity|cluster_time|adfuller|kpss|PhillipsPerron|coint|coint_johansen|VAR|arch_model|test_causality|irf|to_numpy|to_numeric|factorize|astype|rescale|minimize|Categorical|norm|exp|sqrt|maximum|diag|rdrobust|ATTgt|aggte|Dataprep|Synth|weights|mspe|att|NearestNeighbors|kneighbors|abond)\b/g;

    const nodes: React.ReactNode[] = [];
    let lastIndex = 0;
    let key = 0;

    for (const match of code.matchAll(tokenRegex)) {
      const start = match.index ?? 0;
      if (start > lastIndex) {
        nodes.push(code.slice(lastIndex, start));
      }
      const token = match[0];
      let className = '';
      if (match[1]) {
        className = 'text-stone-500 italic';
      } else if (match[2]) {
        className = 'text-[#fde047]';
      } else if (match[3]) {
        className = language === 'stata'
          ? 'text-[#60a5fa] font-semibold'
          : language === 'r'
            ? 'text-[#c084fc] font-semibold'
            : 'text-[#34d399] font-semibold';
      } else if (match[4]) {
        className = language === 'stata'
          ? 'text-[#c084fc]'
          : 'text-[#38bdf8] font-semibold';
      }
      nodes.push(<span key={key++} className={className}>{token}</span>);
      lastIndex = start + token.length;
    }
    if (lastIndex < code.length) {
      nodes.push(code.slice(lastIndex));
    }

    return <code className="block leading-relaxed whitespace-pre">{nodes}</code>;
  };

  const getStataCode = (): string => {
    const vceOption = clusterVar ? `, vce(cluster ${clusterVar})` : robust ? `, vce(robust)` : '';
    const panelVceOption = clusterVar ? ` vce(cluster ${clusterVar})` : robust ? ` vce(robust)` : '';
    switch (modelType) {
      case 'ols':
        return `* 1. Load your econometric dataset
import delimited "${safeFilePath}", clear

* 2. Run Ordinary Least Squares (OLS) regression
regress ${y} ${xVars.join(' ')}${vceOption}

* 3. Export academic-ready results using esttab
estimates store model_ols
esttab model_ols, se star(* 0.10 ** 0.05 *** 0.01) b(%8.4f) se(%8.4f)`;

      case 'logit':
        return `* 1. Load dataset
import delimited "${safeFilePath}", clear

* 2. Run Logistic MLE Regression
logit ${y} ${xVars.join(' ')}${vceOption}

* 3. Export estimates with pseudo R2
estimates store model_logit
esttab model_logit, se pr2 star(* 0.10 ** 0.05 *** 0.01)`;

      case 'probit':
        return `* 1. Load dataset
import delimited "${safeFilePath}", clear

* 2. Run Probit MLE Regression
probit ${y} ${xVars.join(' ')}${vceOption}

* 3. Export estimates
estimates store model_probit
esttab model_probit, se pr2 star(* 0.10 ** 0.05 *** 0.01)`;

      case 'panel_fe':
        return `* 1. Load panel dataset
import delimited "${safeFilePath}", clear

* 2. Declare cross-section and time series dimensions
xtset ${panelId} ${timeId}

* 3. Estimate Panel Fixed Effects model
xtreg ${y} ${xVars.join(' ')}, fe${panelVceOption}`;

      case 'panel_re':
        return `* 1. Load panel dataset
import delimited "${safeFilePath}", clear

* 2. Declare cross-section and time series dimensions
xtset ${panelId} ${timeId}

* 3. Estimate Panel Random Effects model
xtreg ${y} ${xVars.join(' ')}, re${panelVceOption}`;

      case 'iv':
        const endog = xVars[0] || 'endogenous_x';
        const controls = xVars.slice(1).join(' ');
        const instr = instruments.join(' ');
        return `* 1. Load dataset
import delimited "${safeFilePath}", clear

* 2. Run Two-Stage Least Squares (2SLS) IV model
* Syntax: ivregress 2sls depvar (endog_var = instrument) exogenous_controls
ivregress 2sls ${y} (${endog} = ${instr}) ${controls}${vceOption}`;

      case 'arima':
        const [p, d, q] = orders;
        return `* 1. Load time series dataset
import delimited "${safeFilePath}", clear

* 2. Set chronological sorting key
tsset ${timeId}

* 3. Fit Autoregressive Integrated Moving Average (ARIMA) Model
arima ${y}, arima(${p},${d},${q})`;

      case 'survival_cox':
        return `* 1. Load dataset
import delimited "${safeFilePath}", clear

* 2. Tell Stata the survival time variable and survival/failure event indicator
stset ${y}, failure(${timeId})

* 3. Estimate Cox Proportional Hazards Model
stcox ${xVars.join(' ')}`;

      case 'poisson':
        return `* 1. Load dataset
import delimited "${safeFilePath}", clear

* 2. Run Poisson Regression (count outcome, log link)
poisson ${y} ${xVars.join(' ')}${vceOption}

* 3. Export estimates (coefficients are on the log-count scale)
estimates store model_poisson
esttab model_poisson, se star(* 0.10 ** 0.05 *** 0.01) b(%8.4f) se(%8.4f)`;

      case 'negbin':
        return `* 1. Load dataset
import delimited "${safeFilePath}", clear

* 2. Run Negative Binomial Regression (handles overdispersion vs Poisson)
nbreg ${y} ${xVars.join(' ')}${vceOption}

* 3. Export estimates
estimates store model_negbin
esttab model_negbin, se star(* 0.10 ** 0.05 *** 0.01) b(%8.4f) se(%8.4f)`;

      case 'tobit':
        return `* 1. Load dataset
import delimited "${safeFilePath}", clear

* 2. Estimate Type I Tobit, left-censored at ${cutoff}
tobit ${y} ${xVars.join(' ')}, ll(${cutoff})

* 3. Export estimates
estimates store model_tobit
esttab model_tobit, se star(* 0.10 ** 0.05 *** 0.01) b(%8.4f) se(%8.4f)`;

      default:
        return '';
    }
  };

  const getRCode = (): string => {
    const xFormula = xVars.join(' + ');
    const clusterOpt = clusterVar ? `, cluster = ~${clusterVar}` : robust ? `, vcov = "HC1"` : '';
    const glmInference = clusterVar
      ? `\nlibrary(sandwich)\nlibrary(lmtest)\ncoeftest(model, vcov = vcovCL(model, cluster = data$${clusterVar}))`
      : robust
      ? `\nlibrary(sandwich)\nlibrary(lmtest)\ncoeftest(model, vcov = vcovHC(model, type = "HC1"))`
      : '';
    switch (modelType) {
      case 'ols':
        return `# 1. Load fixest and modelsummary libraries
library(fixest)
library(modelsummary)

# 2. Read dataset
data <- read.csv(file.choose())

# 3. Estimate OLS with robust standard errors
model <- feols(${y} ~ ${xFormula}${clusterOpt}, data = data)

# 4. Generate beautiful academic output summary
modelsummary(model, stars = c('*' = 0.1, '**' = 0.05, '***' = 0.01), fmt = 4)`;

      case 'logit':
        return `# 1. Load modelsummary library
library(modelsummary)

# 2. Read dataset
data <- read.csv(file.choose())

# 3. Estimate Logistic Regression using Maximum Likelihood
model <- glm(${y} ~ ${xFormula}, family = binomial(link = "logit"), data = data)

# 4. Display results with stars
modelsummary(model, stars = c('*' = 0.1, '**' = 0.05, '***' = 0.01))${glmInference}`;

      case 'probit':
        return `# 1. Load modelsummary library
library(modelsummary)

# 2. Read dataset
data <- read.csv(file.choose())

# 3. Estimate Probit Model using Maximum Likelihood
model <- glm(${y} ~ ${xFormula}, family = binomial(link = "probit"), data = data)

# 4. Display results
modelsummary(model, stars = c('*' = 0.1, '**' = 0.05, '***' = 0.01))${glmInference}`;

      case 'panel_fe':
        return `# 1. Load fixest library for efficient panel estimations
library(fixest)
library(modelsummary)

# 2. Read panel dataset
data <- read.csv(file.choose())

# 3. Fit Fixed-Effects model (specifying entity/panel fixed effect inside '|')
model <- feols(${y} ~ ${xFormula} | ${panelId}, data = data)

# 4. Display summary table with cluster-robust errors on panel level
modelsummary(model, cluster = ~${panelId}, stars = TRUE)`;

      case 'panel_re':
        return `# 1. Load plm package for Panel Linear Models
library(plm)

# 2. Read dataset
data <- read.csv(file.choose())

# 3. Fit Random-Effects model
model <- plm(${y} ~ ${xFormula}, data = data, index = c("${panelId}", "${timeId}"), model = "random")

# 4. Display coefficients and fit metrics
summary(model)`;

      case 'iv': {
        const endog = xVars[0] || 'endogenous_x';
        const controls = xVars.slice(1).length > 0 ? xVars.slice(1).join(' + ') : '1';
        const instr = instruments.join(' + ');
        const ivVcov = clusterVar ? `, vcov = ~${clusterVar}` : robust ? `, vcov = "HC1"` : `, vcov = "iid"`;
        return `# 1. Load fixest package for 2SLS IV support
library(fixest)

# 2. Read dataset
data <- read.csv(file.choose())

# 3. Run Instrumental Variables (IV) 2SLS
# Syntax: feols(y ~ exogenous_controls | endogenous_var ~ instruments, data)
model <- feols(${y} ~ ${controls} | ${endog} ~ ${instr}, data = data${ivVcov})

# 4. Print summary
summary(model)`;
      }

      case 'arima':
        const [p, d, q] = orders;
        return `# 1. Load forecast package
library(forecast)

# 2. Read time series dataset
data <- read.csv(file.choose())

# 3. Convert target column into a standard R Time Series object
ts_series <- ts(data$${y})

# 4. Estimate ARIMA(${p}, ${d}, ${q}) model
model <- Arima(ts_series, order = c(${p}, ${d}, ${q}))

# 5. Display coefficient arrays, AIC/BIC, and Ljung-Box summaries
summary(model)`;

      case 'survival_cox':
        return `# 1. Load survival modeling package
library(survival)

# 2. Read dataset
data <- read.csv(file.choose())

# 3. Estimate Cox Proportional Hazards survival model
# Surv(time, event) defines the survival object
model <- coxph(Surv(${y}, ${timeId}) ~ ${xFormula}, data = data)

# 4. Print Hazard Ratios and coefficients
summary(model)`;

      case 'poisson':
        return `# 1. Load modelsummary library
library(modelsummary)

# 2. Read dataset
data <- read.csv(file.choose())

# 3. Estimate Poisson Regression (count outcome, log link)
model <- glm(${y} ~ ${xFormula}, family = poisson(link = "log"), data = data)

# 4. Display results with stars
modelsummary(model, stars = c('*' = 0.1, '**' = 0.05, '***' = 0.01))${glmInference}`;

      case 'negbin':
        return `# 1. Load MASS (glm.nb) and modelsummary libraries
library(MASS)
library(modelsummary)

# 2. Read dataset
data <- read.csv(file.choose())

# 3. Estimate Negative Binomial Regression (handles overdispersion vs Poisson)
model <- glm.nb(${y} ~ ${xFormula}, data = data)

# 4. Display results with stars
modelsummary(model, stars = c('*' = 0.1, '**' = 0.05, '***' = 0.01))${glmInference}`;

      case 'tobit':
        return `# 1. Load AER (tobit) and modelsummary libraries
library(AER)
library(modelsummary)

# 2. Read dataset
data <- read.csv(file.choose())

# 3. Estimate Type I Tobit, left-censored at ${cutoff}
model <- tobit(${y} ~ ${xFormula}, left = ${cutoff}, data = data)

# 4. Display results with stars
modelsummary(model, stars = c('*' = 0.1, '**' = 0.05, '***' = 0.01))`;

      default:
        return '';
    }
  };

  const getPythonCode = (): string => {
    const xList = xVars.map(v => `'${v}'`).join(', ');
    const clusterOpt = clusterVar
      ? `, cov_type='cluster', cov_kwds={'groups': df['${clusterVar}']}`
      : robust
      ? `, cov_type='HC1'`
      : '';
    const panelCov = clusterVar
      ? `cov_type='clustered', clusters=df['${clusterVar}']`
      : robust ? `cov_type='robust'` : `cov_type='unadjusted'`;

    switch (modelType) {
      case 'ols':
        return `# 1. Load data and analysis packages
import pandas as pd
import statsmodels.api as sm

# 2. Load dataset
df = pd.read_csv("your_data.csv")

# 3. Setup dependent and design matrices (with intercept)
Y = df['${y}']
X = sm.add_constant(df[[${xList}]])

# 4. Initialize and fit the Ordinary Least Squares (OLS) model
model = sm.OLS(Y, X)
results = model.fit(${clusterOpt.substring(2)})

# 5. Output comprehensive econometric summaries
print(results.summary())`;

      case 'logit':
        return `# 1. Import statsmodels MLE modules
import pandas as pd
import statsmodels.api as sm

# 2. Load dataset
df = pd.read_csv("your_data.csv")

# 3. Setup matrices
Y = df['${y}']
X = sm.add_constant(df[[${xList}]])

# 4. Estimate Logistic Regression using maximum likelihood
model = sm.Logit(Y, X)
results = model.fit(${clusterOpt.substring(2)})

# 5. Display stats summary
print(results.summary())`;

      case 'probit':
        return `# 1. Import statsmodels
import pandas as pd
import statsmodels.api as sm

# 2. Load dataset
df = pd.read_csv("your_data.csv")

# 3. Setup matrices
Y = df['${y}']
X = sm.add_constant(df[[${xList}]])

# 4. Estimate Probit Model using maximum likelihood
model = sm.Probit(Y, X)
results = model.fit(${clusterOpt.substring(2)})

# 5. Display stats summary
print(results.summary())`;

      case 'panel_fe':
        return `# 1. Load linearmodels panel data library
# Install if needed: pip install linearmodels
import pandas as pd
from linearmodels.panel import PanelOLS

# 2. Load dataset and set multi-index: Entity (cross-section) first, then Time series index
df = pd.read_csv("your_data.csv")
df = df.set_index(['${panelId}', '${timeId}'])

# 3. Run Panel Fixed-Effects Model (entity_effects=True)
# intercept should not be included if entity_effects=True and all indicators are resolved
model = PanelOLS(df['${y}'], df[[${xList}]], entity_effects=True)
results = model.fit(${panelCov})

# 4. Review Panel-Adjusted coefficient estimates
print(results.summary)`;

      case 'panel_re':
        return `# 1. Load linearmodels panel library
import pandas as pd
from linearmodels.panel import RandomEffects

# 2. Load dataset and set indices
df = pd.read_csv("your_data.csv")
df = df.set_index(['${panelId}', '${timeId}'])

# 3. Run Panel Random-Effects Model
model = RandomEffects(df['${y}'], df[[${xList}]])
results = model.fit(${panelCov})

# 4. Show RE summary
print(results.summary)`;

      case 'iv': {
        const endog = xVars[0] || 'endogenous_x';
        const controls = xVars.slice(1);
        const controlsList = controls.map(v => `'${v}'`).join(', ');
        const instrList = instruments.map(v => `'${v}'`).join(', ');
        const ivCovType = clusterVar
          ? `cov_type='clustered', clusters=df['${clusterVar}']`
          : robust
          ? `cov_type='robust'`
          : `cov_type='unadjusted'`;
        return `# 1. Load instrumental variables module
import pandas as pd
from linearmodels.iv import IV2SLS

# 2. Load dataset
df = pd.read_csv("your_data.csv")

# 3. Setup 2SLS IV formulation
# IV2SLS(dependent, exog, endog, instruments)
dep = df['${y}']
exog = df[[${controlsList}]].copy() if ${controls.length} > 0 else pd.DataFrame(index=df.index)
exog.insert(0, 'const', 1.0)
endog_var = df['${endog}']
instruments_var = df[[${instrList}]]

model = IV2SLS(dep, exog, endog_var, instruments_var)
results = model.fit(${ivCovType})

# 4. Review 2SLS statistics and Overidentification tests
print(results.summary)`;
      }

      case 'arima':
        const [pa, da, qa] = orders;
        return `# 1. Import ARIMA from statsmodels
import pandas as pd
from statsmodels.tsa.arima.model import ARIMA

# 2. Load time series dataset
df = pd.read_csv("your_data.csv")

# 3. Fit ARIMA(${pa}, ${da}, ${qa}) Model
model = ARIMA(df['${y}'], order=(${pa}, ${da}, ${qa}))
results = model.fit()

# 4. Display residual statistics and forecasting summary
print(results.summary())`;

      case 'survival_cox':
        return `# 1. Load lifelines package for Cox proportional hazard modelling
# Install if needed: pip install lifelines
import pandas as pd
from lifelines import CoxPHFitter

# 2. Load dataset
df = pd.read_csv("your_data.csv")

# 3. Keep only columns relevant for Cox Hazard model
features = ['${y}', '${timeId}'] + [${xList}]
subset_df = df[features]

# 4. Initialize and fit CoxPHFitter
cph = CoxPHFitter()
cph.fit(subset_df, duration_col='${y}', event_col='${timeId}')

# 5. Display coefficients & Hazard Ratios (exp(coef))
cph.print_summary()`;

      case 'poisson':
        return `# 1. Load statsmodels GLM module
import pandas as pd
import statsmodels.api as sm

# 2. Load dataset
df = pd.read_csv("your_data.csv")

# 3. Setup matrices
Y = df['${y}']
X = sm.add_constant(df[[${xList}]])

# 4. Estimate Poisson Regression (count outcome, log link)
model = sm.GLM(Y, X, family=sm.families.Poisson())
results = model.fit(${clusterOpt.substring(2)})

# 5. Display stats summary
print(results.summary())`;

      case 'negbin':
        return `# 1. Load statsmodels GLM module
import pandas as pd
import statsmodels.api as sm

# 2. Load dataset
df = pd.read_csv("your_data.csv")

# 3. Setup matrices
Y = df['${y}']
X = sm.add_constant(df[[${xList}]])

# 4. Estimate Negative Binomial Regression (handles overdispersion vs Poisson)
model = sm.NegativeBinomial(Y, X)
results = model.fit(${clusterOpt.substring(2)})

# 5. Display stats summary
print(results.summary())`;

      case 'tobit':
        return `# statsmodels has no built-in Tobit estimator (unlike R's AER::tobit or
# Stata's tobit command). Use the R or Stata tab for a directly reproducing
# implementation, or fit a custom censored-normal MLE via
# statsmodels.base.model.GenericLikelihoodModel.`;

      default:
        return '';
    }
  };
  const getCode = () => {
    if (modelType === 'ols') {
      return generateOlsReplicationCode(analysisSpec, activeTab);
    }
    if (modelType === 'quantile') {
      return generateQuantileReplicationCode(analysisSpec, activeTab);
    }
    if (modelType === 'panel_fe' || modelType === 'panel_re') {
      return generatePanelReplicationCode(analysisSpec, activeTab);
    }
    if (modelType === 'arima') {
      return generateArimaReplicationCode(analysisSpec, activeTab);
    }
    if (
      modelType === 'unit_root'
      || modelType === 'cointegration'
      || modelType === 'johansen'
      || modelType === 'var'
      || modelType === 'garch'
    ) {
      return generateAdvancedTimeSeriesCode(analysisSpec, activeTab);
    }
    if (
      modelType === 'logit'
      || modelType === 'probit'
      || modelType === 'ordered'
      || modelType === 'tobit'
      || modelType === 'poisson'
      || modelType === 'negbin'
      || modelType === 'heckman'
    ) {
      return generateLimitedCountReplicationCode(analysisSpec, activeTab);
    }
    if (
      modelType === 'iv'
      || modelType === 'did'
      || modelType === 'staggered_did'
      || modelType === 'rd'
      || modelType === 'gmm'
      || modelType === 'synthetic_control'
      || modelType === 'matching'
    ) {
      return generateCausalReplicationCode(analysisSpec, activeTab);
    }
    if (
      modelType === 'ridge'
      || modelType === 'lasso'
      || modelType === 'elasticnet'
      || modelType === 'kaplan_meier'
      || modelType === 'survival_cox'
      || modelType === 'pca'
      || modelType === 'jarque_bera'
      || modelType === 'durbin_watson'
      || modelType === 'ramsey_reset'
      || modelType === 'anova'
      || modelType === 'two_way_anova'
      || modelType === 'chi_square'
    ) {
      try {
        return generateStatModuleReplicationCode(analysisSpec, activeTab);
      } catch (err) {
        const prefix = activeTab === 'stata' ? '* ' : '# ';
        const message = err instanceof Error ? err.message : 'Incomplete model specification.';
        return `${prefix}${message}`;
      }
    }
    let raw: string;
    switch (activeTab) {
      case 'stata':
        raw = getStataCode();
        break;
      case 'r':
        raw = getRCode();
        break;
      case 'python':
        raw = getPythonCode();
        break;
      default:
        raw = '';
    }
    return raw.replace(/your_data\.csv/g, safeFilePath);
  };

  const activeCode = getCode();

  const handleCopy = () => {
    navigator.clipboard.writeText(activeCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="w-full bg-slate-950 border border-slate-800 rounded-2xl shadow-xl overflow-hidden mt-6 text-slate-100 font-sans">
      {/* Collapsible Trigger Header */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-6 py-4 flex items-center justify-between bg-slate-900 hover:bg-slate-800/80 transition-all text-left cursor-pointer border-b border-slate-800"
      >
        <div className="flex items-center gap-2.5">
          <Terminal className="w-4 h-4 text-indigo-400" />
          <span className="text-xs font-bold font-mono uppercase tracking-widest text-slate-300">
            See equivalent code in Stata / R / Python
          </span>
          <span className="text-[10px] bg-indigo-900/40 text-indigo-300 px-2 py-0.5 rounded-md font-mono font-bold uppercase border border-indigo-800/40">
            {modelType.replace('_', ' ')}
          </span>
        </div>
        <div className="flex items-center gap-2 text-slate-400">
          <span className="text-xs font-medium font-serif italic hidden sm:inline text-slate-500">
            For professional replication papers
          </span>
          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {/* Code panel body */}
      {isOpen && (
        <div className="p-6 space-y-4 bg-slate-950/80 backdrop-blur animate-in fade-in duration-300">
          <p className="text-xs text-slate-400 font-serif italic">
            Copy and run these replication scripts inside standard statistical engines. This ensures transparency, reproducibility, and transitions theoretical models to real-world deployment tools.
          </p>

          {/* Tab buttons */}
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div className="flex gap-1">
              {(['stata', 'r', 'python'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => {
                    setActiveTab(tab);
                    setCopied(false);
                  }}
                  className={cn(
                    "px-4 py-2 text-xs font-mono font-bold uppercase rounded-lg transition-all border cursor-pointer",
                    activeTab === tab
                      ? "bg-slate-800 text-white border-slate-700 shadow-sm"
                      : "bg-transparent text-slate-400 hover:text-slate-200 border-transparent"
                  )}
                >
                  {tab === 'stata' ? 'Stata (.do)' : tab === 'r' ? 'R (.R)' : 'Python (.py)'}
                </button>
              ))}
            </div>

            {/* Copy Button */}
            <button
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg text-xs font-mono transition-all border border-slate-800 hover:border-slate-700 shadow-sm cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400 font-bold">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Code</span>
                </>
              )}
            </button>
          </div>

          {/* Code Window Container */}
          <div className="relative rounded-xl border border-slate-800 bg-slate-900/60 p-5 overflow-x-auto max-h-[380px] font-mono text-[11px] text-slate-200 shadow-inner scrollbar-thin scrollbar-thumb-slate-800">
            <div className="absolute top-2 right-3 text-[9px] font-mono font-bold uppercase tracking-wider text-slate-600 pointer-events-none">
              REPLICATION BRIDGE
            </div>
            {highlightCode(activeCode, activeTab)}
          </div>

          <ReplicationCodeAgent
            language={activeTab}
            code={activeCode}
            spec={analysisSpec}
          />
        </div>
      )}
    </div>
  );
}
