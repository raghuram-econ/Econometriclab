import React, { useState, useMemo, useEffect } from 'react';
import { 
  Binary, 
  Layers, 
  Percent, 
  HelpCircle, 
  Info, 
  AlertTriangle, 
  CheckCircle2, 
  ArrowRight,
  ShieldCheck,
  RefreshCw
} from 'lucide-react';
import { runOLS } from '../../lib/econometrics/ols';
import { runTobitMLE } from '../../lib/econometrics/tobit';
import { estimateModel } from '../../lib/econometrics/estimators';
import { estimateOrdinalLogit } from '../../lib/econometrics/ordinalLogit';
import { Dataset, AnalysisResult } from '../../types';
import { cn, fmt, fmtP, stars } from '../../lib/utils';
import jStat from 'jstat';
import ShowCode from '../shared/ShowCode';
import { runMarginalEffects } from '../../services/apiClient';

interface LimitedDependentProps {
  dataset: Dataset | null;
  onRunComplete: (r: AnalysisResult) => void;
}

type TabType = 'logitprobit' | 'tobit' | 'ordered';

export default function LimitedDependent({ dataset, onRunComplete }: LimitedDependentProps) {
  const [activeTab, setActiveTab] = useState<TabType>('logitprobit');

  // Logit/Probit State
  const [lpOutcome, setLpOutcome] = useState('');
  const [lpPredictors, setLpPredictors] = useState<string[]>([]);
  const [lpModelType, setLpModelType] = useState<'logit' | 'probit'>('logit');
  const [lpResult, setLpResult] = useState<any | null>(null);
  const [lpIsEstimating, setLpIsEstimating] = useState(false);
  const [ameResults, setAmeResults] = useState<any[] | null>(null);
  const [ameLoading, setAmeLoading] = useState<boolean>(false);
  const [ameError, setAmeError] = useState<string | null>(null);

  // Tobit State
  const [tobitOutcome, setTobitOutcome] = useState('');
  const [tobitPredictors, setTobitPredictors] = useState<string[]>([]);
  const [tobitCutoff, setTobitCutoff] = useState('0');
  const [tobitResult, setTobitResult] = useState<any | null>(null);

  // Ordered Logit State
  const [orderedOutcome, setOrderedOutcome] = useState('');
  const [orderedPredictors, setOrderedPredictors] = useState<string[]>([]);
  const [orderedResult, setOrderedResult] = useState<any | null>(null);

  const variables = useMemo(() => dataset?.variables || [], [dataset]);
  const numericVars = useMemo(() => variables.filter(v => v.type === 'numeric'), [variables]);

  // Non-numeric columns (e.g. "yes"/"no" survey responses) that take exactly two
  // distinct values are valid Logit/Probit outcomes once mapped to 0/1 - they are
  // excluded from numericVars, so without this they'd be impossible to select even
  // though they are the most common real-world binary outcome.
  const binaryCodebook = useMemo(() => {
    const map = new Map<string, { zero: string; one: string }>();
    if (!dataset) return map;
    variables.forEach(v => {
      if (v.type === 'numeric' || v.type === 'date') return;
      const distinct = Array.from(new Set(
        (dataset.data || [])
          .map(r => r[v.name])
          .filter(val => val !== null && val !== undefined && val !== '')
          .map(val => String(val).trim())
      ));
      if (distinct.length !== 2) return;
      const lower = distinct.map(d => d.toLowerCase());
      let zero = distinct[0]!, one = distinct[1]!;
      if (lower.includes('no') && lower.includes('yes')) {
        zero = distinct[lower.indexOf('no')]!;
        one = distinct[lower.indexOf('yes')]!;
      } else if (lower.includes('false') && lower.includes('true')) {
        zero = distinct[lower.indexOf('false')]!;
        one = distinct[lower.indexOf('true')]!;
      } else {
        const sorted = [...distinct].sort();
        zero = sorted[0]!;
        one = sorted[1]!;
      }
      map.set(v.name, { zero, one });
    });
    return map;
  }, [dataset, variables]);

  const binaryOutcomeOptions = useMemo(() => [
    ...numericVars.map(v => ({ name: v.name, label: v.name })),
    ...Array.from(binaryCodebook.entries()).map(([name, { zero, one }]) => ({
      name, label: `${name} (${zero}=0, ${one}=1)`
    }))
  ], [numericVars, binaryCodebook]);

  // Encodes a raw cell value for a chosen binary outcome: numeric columns pass
  // through unchanged, categorical columns are mapped via binaryCodebook.
  const encodeBinaryY = (rawValue: any, outcomeVar: string): number => {
    const codebook = binaryCodebook.get(outcomeVar);
    if (!codebook) return Number(rawValue);
    const s = String(rawValue).trim();
    if (s === codebook.one) return 1;
    if (s === codebook.zero) return 0;
    return NaN;
  };

  // Reset every variable selection and result whenever the active dataset
  // changes - none of these are auto-populated (the user always picks them
  // manually), but with no reset they silently kept referring to columns
  // from the previous dataset, invisible in the picker since it only lists
  // the new dataset's columns, and a previous dataset's results could keep
  // displaying under a new "ACTIVE DATA" banner.
  const datasetKey = dataset?.name ?? null;
  useEffect(() => {
    setLpOutcome(''); setLpPredictors([]); setLpResult(null);
    setAmeResults(null); setAmeError(null);
    setTobitOutcome(''); setTobitPredictors([]); setTobitResult(null);
    setOrderedOutcome(''); setOrderedPredictors([]); setOrderedResult(null);
  }, [datasetKey]);

  if (!dataset) {
    return (
      <div className="p-12 text-center bg-stone-50 border border-dashed border-stone-200 rounded-2xl max-w-2xl mx-auto my-12">
        <Binary className="w-12 h-12 text-stone-300 mx-auto mb-4 animate-pulse" />
        <h3 className="text-lg font-bold text-stone-700">Dataset Required</h3>
        <p className="text-sm text-stone-500 font-serif italic max-w-md mx-auto mt-2">
          Please load an active dataset in the Data Workspace to evaluate discrete or limited choice models.
        </p>
      </div>
    );
  }

  // --- LOGIT / PROBIT ESTIMATION (delegates to the tested estimateModel IRLS/Newton solver) ---
  const handleEstimateLp = async () => {
    if (!lpOutcome || lpPredictors.length === 0) return;
    setLpIsEstimating(true);

    // Allow brief render before computation
    setTimeout(() => {
      try {
        const data = dataset.data || [];
        const k = lpPredictors.length + 1; // Predictors + Intercept

        // encodeBinaryY handles both numeric 0/1 columns and categorical
        // (e.g. yes/no) columns via binaryCodebook. estimateModel does its own
        // numeric parsing/cleaning, so we pre-encode the outcome onto a
        // dedicated numeric field it can consume directly.
        const transformedData = data.map(row => ({
          ...row,
          __lp_y: encodeBinaryY(row[lpOutcome], lpOutcome)
        }));

        const result = estimateModel(lpModelType === 'logit' ? 'Logit' : 'Probit', {
          data: transformedData,
          yVar: '__lp_y',
          xVars: lpPredictors,
          includeIntercept: true
        });

        // Recover the same clean rows/labels used above, purely to compute the
        // UI-only Marginal Effect at the Mean (MEM) and to feed the Python AME
        // backend call below - estimateModel does not return either of these.
        const validRows = data.filter(row => {
          const yOk = !isNaN(encodeBinaryY(row[lpOutcome], lpOutcome));
          const xOk = lpPredictors.every(v => row[v] !== undefined && row[v] !== null && !isNaN(Number(row[v])));
          return yOk && xOk;
        });

        const Y = validRows.map(r => encodeBinaryY(r[lpOutcome], lpOutcome));
        const X = validRows.map(row => {
          const rowVals = lpPredictors.map(v => Number(row[v]));
          return [1, ...rowVals]; // Add intercept
        });

        const labels = ['Intercept', ...lpPredictors];
        const betaByLabel = new Map(result.coefficients.map(c => [c.variable, c.estimate]));

        // Calculate Means of Predictors for MEM
        const meansX = Array(k).fill(0);
        meansX[0] = 1.0; // Intercept mean
        lpPredictors.forEach((pred, idx) => {
          const meanVal = validRows.reduce((sum, row) => sum + Number(row[pred]), 0) / validRows.length;
          meansX[idx + 1] = meanVal;
        });

        // Compute Linear Prediction at the Mean
        const indexAtMean = meansX.reduce((sum, val, idx) => sum + val * (betaByLabel.get(labels[idx] ?? '') ?? 0), 0);
        let scaleFactor = 0;
        if (lpModelType === 'logit') {
          const probAtMean = 1 / (1 + Math.exp(-indexAtMean));
          scaleFactor = probAtMean * (1 - probAtMean);
        } else {
          scaleFactor = jStat.normal.pdf(indexAtMean, 0, 1);
        }

        const coefficients = result.coefficients.map((c, idx) => ({
          variable: c.variable,
          estimate: c.estimate,
          stdError: c.stdError,
          zStat: c.tStat,
          pValue: c.pValue,
          confLow: c.confLow,
          confHigh: c.confHigh,
          // Marginal Effect at Mean (UI-only quantity, not returned by estimateModel)
          mem: idx === 0 ? null : c.estimate * scaleFactor
        }));

        const results = {
          coefficients,
          logLikelihood: result.logLikelihood,
          mcfaddenR2: result.rSquared, // estimateModel already reports Logit/Probit rSquared as McFadden pseudo R^2
          aic: result.aic,
          bic: result.bic,
          n: result.n,
          k,
          df: result.df,
          type: lpModelType
        };

        setLpResult(results);
        onRunComplete({
          type: 'generic',
          specification: `${lpModelType.toUpperCase()}: ${lpOutcome} ~ ${lpPredictors.join(' + ')}`,
          results
        });

        // Trigger Python-backed Average Marginal Effects (AME)
        setAmeLoading(true);
        setAmeError(null);
        setAmeResults(null);
        runMarginalEffects({
          model_type: lpModelType,
          y: Y,
          X: X,
          variable_names: labels
        })
        .then((res) => {
          setAmeResults(res);
        })
        .catch((err) => {
          console.error("Failed to fetch AME from Python backend:", err);
          setAmeError(err.message || "Failed to compute AME via statsmodels.");
        })
        .finally(() => {
          setAmeLoading(false);
        });
      } catch (err: any) {
        alert(`Estimation error: ${err.message || err}`);
      } finally {
        setLpIsEstimating(false);
      }
    }, 50);
  };

  // --- TOBIT ESTIMATOR (OLS COMPARISON APPROXIMATION) ---
  const handleEstimateTobit = () => {
    if (!tobitOutcome || tobitPredictors.length === 0) return;
    try {
      const data = dataset.data || [];
      const cutoff = Number(tobitCutoff) || 0;

      const uncensoredData = data.filter(r => Number(r[tobitOutcome]) > cutoff);
      const totalCount = data.length;
      const uncensoredCount = uncensoredData.length;
      const uncensoredFraction = uncensoredCount / totalCount;

      // Fit OLS on entire sample
      const olsFull = runOLS(data, tobitOutcome, tobitPredictors, true, true);
      // Fit OLS on uncensored sample
      const olsUncensored = runOLS(uncensoredData, tobitOutcome, tobitPredictors, true, true);

      // Fit Tobit MLE with real Newton-Raphson BHHH optimization
      const tobitMLE = runTobitMLE(data, tobitOutcome, tobitPredictors, cutoff);

      const formattedResult = {
        totalCount,
        uncensoredCount,
        uncensoredFraction,
        olsFull,
        olsUncensored,
        tobitMLE,
        cutoff,
        specification: `Tobit Type I (Censored at ${cutoff}): ${tobitOutcome} ~ ${tobitPredictors.join(' + ')}`
      };

      setTobitResult(formattedResult);
      onRunComplete({
        type: 'generic',
        specification: formattedResult.specification,
        results: formattedResult
      });
    } catch (err: any) {
      alert(`Estimation error: ${err.message || err}`);
    }
  };

  // --- PROPORTIONAL-ODDS ORDERED LOGIT ESTIMATOR ---
  const handleEstimateOrdered = () => {
    if (!orderedOutcome || orderedPredictors.length === 0) return;
    try {
      const model = estimateOrdinalLogit(dataset.data || [], orderedOutcome, orderedPredictors);
      const formattedResult = {
        ...model,
        specification: `Proportional-Odds Ordered Logit: ${orderedOutcome} ~ ${orderedPredictors.join(' + ')}`
      };

      setOrderedResult(formattedResult);
      onRunComplete({
        type: 'generic',
        specification: formattedResult.specification,
        results: formattedResult
      });
    } catch (err: any) {
      alert(`Estimation error: ${err.message || err}`);
    }
  };

  // Replication code for the genuine proportional-odds cumulative logit MLE.
  const orderedReplicationCode = useMemo(() => {
    if (!orderedResult) return null;
    const quote = (value: string) => JSON.stringify(value);
    const categories: number[] = orderedResult.categories;
    const predictors = orderedPredictors.map((name, index) => ({ name, alias: `x${index + 1}` }));
    const aliases = predictors.map(item => item.alias);
    const predictorFormula = aliases.join(' + ');
    const sourceNames = [orderedOutcome, ...orderedPredictors];
    const stataMissing = sourceNames.map(name => `missing(${name})`).join(' | ');
    const stata = `* Export the active app dataset as your_data.csv and set this as Stata's working directory.\nclear all\nimport delimited using "your_data.csv", clear varnames(1)\ndrop if ${stataMissing}\nquietly ologit ${orderedOutcome}\nestimates store ordered_null\nologit ${orderedOutcome} ${orderedPredictors.join(' ')}\nestimates store ordered_logit\nlrtest ordered_null ordered_logit\nestimates restore ordered_logit\nestat ic\ndisplay "Log likelihood = " e(ll)\ndisplay "McFadden pseudo-R2 = " e(r2_p)\n\n* Predicted probabilities for all response categories\npredict pr_*, pr\nsummarize pr_*`;
    const rColumns = predictors.map(item => `  ${item.alias} = suppressWarnings(as.numeric(as.character(raw[[${quote(item.name)}]])))`).join(',\n');
    const r = `# Install once if needed: install.packages("ordinal")\nlibrary(ordinal)\n\n# Export the active app dataset as your_data.csv first.\nraw <- read.csv("your_data.csv", check.names = FALSE)\nd <- data.frame(\n  y = suppressWarnings(as.numeric(as.character(raw[[${quote(orderedOutcome)}]]))),\n${rColumns}\n)\nd <- d[complete.cases(d), , drop = FALSE]\nd$y <- ordered(d$y, levels = c(${categories.join(', ')}))\n\nmodel <- clm(y ~ ${predictorFormula}, data = d, link = "logit")\nsummary(model)\nAIC(model)\nBIC(model)\nlogLik(model)\n\n# McFadden pseudo-R2 and LR test against an intercept-only model\ncounts <- table(d$y)\nnull_logLik <- sum(counts * log(counts / sum(counts)))\nLR <- 2 * (as.numeric(logLik(model)) - null_logLik)\ndf <- length(${JSON.stringify(orderedPredictors)})\nc(LR_chisq = LR, df = df, p_value = pchisq(LR, df, lower.tail = FALSE))\n1 - as.numeric(logLik(model)) / null_logLik\nexp(coef(model)[c(${aliases.map(quote).join(', ')} )])\n\n# Average predicted probability for each response category\nprobabilities <- predict(model, newdata = d[c(${aliases.map(quote).join(', ')} )], type = "prob")$fit\ncolMeans(probabilities)`;
    const pythonColumns = [`    "y": pd.to_numeric(raw[${quote(orderedOutcome)}], errors="coerce")`, ...predictors.map(item => `    ${quote(item.alias)}: pd.to_numeric(raw[${quote(item.name)}], errors="coerce")`)].join(',\n');
    const python = `# Install once if needed: python -m pip install pandas statsmodels\nimport numpy as np\nimport pandas as pd\nfrom scipy.stats import chi2\nfrom statsmodels.miscmodels.ordinal_model import OrderedModel\n\n# Export the active app dataset as your_data.csv first.\nraw = pd.read_csv("your_data.csv")\nmodel_data = pd.DataFrame({\n${pythonColumns}\n}).dropna()\nmodel_data["y"] = pd.Categorical(\n    model_data["y"], categories=[${categories.join(', ')}], ordered=True\n)\n\n# Selected predictor mapping: ${predictors.map(item => `${item.alias} = ${item.name}`).join('; ')}\n# OrderedModel uses cutpoints; do not add a constant to the predictors.\nmodel = OrderedModel(\n    model_data["y"], model_data[[${aliases.map(quote).join(', ')}]], distr="logit"\n)\nresult = model.fit(method="bfgs", disp=False)\nprint(result.summary())\nprint("AIC:", result.aic)\nprint("BIC:", result.bic)\n\ncounts = model_data["y"].value_counts(sort=False)\nnull_loglik = (counts * np.log(counts / counts.sum())).sum()\nlr = 2 * (result.llf - null_loglik)\nprint("LR chi-square:", lr)\nprint("LR test p-value:", chi2.sf(lr, df=${predictors.length}))\nprint("McFadden pseudo-R2:", 1 - result.llf / null_loglik)\nprint("Odds ratios:", np.exp(result.params.loc[[${aliases.map(quote).join(', ')}]]))\n\n# Average predicted probability for each response category\nprobabilities = pd.DataFrame(\n    result.model.predict(result.params), columns=[${categories.join(', ')}]\n)\nprint(probabilities.mean())`;

    return { stata, r, python };
  }, [orderedResult, orderedOutcome, orderedPredictors]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h1 className="text-3xl font-serif font-bold text-stone-900 italic">Probability &amp; Limited Dependent Models</h1>
          <p className="text-sm text-stone-500 font-serif italic mt-1">
            Analyze discrete choices, corner solution outcomes, and ranked scales using maximum likelihood frameworks.
          </p>
        </div>
        <div className="flex gap-1.5 bg-stone-100 p-1 rounded-xl w-fit">
          <button
            onClick={() => setActiveTab('logitprobit')}
            className={cn(
              "px-4 py-2 text-xs font-bold uppercase tracking-widest rounded-lg transition-all",
              activeTab === 'logitprobit' ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-700"
            )}
          >
            Logit / Probit
          </button>
          <button
            onClick={() => setActiveTab('tobit')}
            className={cn(
              "px-4 py-2 text-xs font-bold uppercase tracking-widest rounded-lg transition-all",
              activeTab === 'tobit' ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-700"
            )}
          >
            Tobit Model
          </button>
          <button
            onClick={() => setActiveTab('ordered')}
            className={cn(
              "px-4 py-2 text-xs font-bold uppercase tracking-widest rounded-lg transition-all",
              activeTab === 'ordered' ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-700"
            )}
          >
            Ordered Logit
          </button>
        </div>
      </div>

      {/* LOGIT/PROBIT */}
      {activeTab === 'logitprobit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 p-6 bg-white border border-stone-200 rounded-2xl shadow-sm space-y-4">
            <h3 className="text-sm font-bold uppercase tracking-wider text-stone-900 flex items-center gap-2">
              <Percent className="w-4 h-4 text-stone-600" />
              Discrete Choice Spec
            </h3>

            <div className="space-y-4">
              <div>
                <label className="text-[10px] font-bold text-stone-500 uppercase tracking-widest block mb-1">Model Classifier</label>
                <div className="grid grid-cols-2 gap-2 bg-stone-50 p-1 rounded-lg border border-stone-200">
                  <button
                    onClick={() => setLpModelType('logit')}
                    className={cn(
                      "py-1.5 text-xs font-bold rounded-md transition-all",
                      lpModelType === 'logit' ? "bg-[#1B2E41] text-white shadow" : "text-stone-500 hover:text-stone-700"
                    )}
                  >
                    Logit
                  </button>
                  <button
                    onClick={() => setLpModelType('probit')}
                    className={cn(
                      "py-1.5 text-xs font-bold rounded-md transition-all",
                      lpModelType === 'probit' ? "bg-[#1B2E41] text-white shadow" : "text-stone-500 hover:text-stone-700"
                    )}
                  >
                    Probit
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-stone-500 uppercase tracking-widest block mb-1">Binary Outcome (Y)</label>
                <select
                  value={lpOutcome}
                  onChange={(e) => {
                    const newY = e.target.value;
                    setLpOutcome(newY);
                    setLpPredictors(prev => prev.filter(v => v !== newY));
                  }}
                  className="w-full bg-stone-50 border border-stone-200 rounded-lg p-2.5 text-xs font-bold text-stone-800"
                >
                  <option value="">Select binary variable (0/1)...</option>
                  {binaryOutcomeOptions.map(v => <option key={v.name} value={v.name}>{v.label}</option>)}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-stone-500 uppercase tracking-widest block mb-1">Predictors (X)</label>
                <div className="max-h-40 overflow-y-auto border border-stone-200 rounded-lg p-2 space-y-1 bg-stone-50">
                  {numericVars.filter(v => v.name !== lpOutcome).map(v => (
                    <label key={v.name} className="flex items-center gap-2 text-xs text-stone-700">
                      <input
                        type="checkbox"
                        checked={lpPredictors.includes(v.name)}
                        onChange={(e) => {
                          if (e.target.checked) setLpPredictors([...lpPredictors, v.name]);
                          else setLpPredictors(lpPredictors.filter(c => c !== v.name));
                        }}
                        className="rounded text-[#1B2E41] focus:ring-[#1B2E41]"
                      />
                      {v.name}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <button
              onClick={handleEstimateLp}
              disabled={lpIsEstimating || !lpOutcome || lpPredictors.length === 0}
              className="w-full py-2.5 bg-[#1B2E41] hover:bg-[#243D54] disabled:bg-stone-300 text-white rounded-xl text-xs font-bold uppercase tracking-widest transition-colors flex items-center justify-center gap-2"
            >
              {lpIsEstimating ? 'Estimating MLE...' : `Run ${lpModelType.charAt(0).toUpperCase() + lpModelType.slice(1)}`} <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="lg:col-span-8 space-y-6">
            {!lpResult ? (
              <div className="p-12 text-center bg-stone-50 border border-stone-200 rounded-2xl h-full flex flex-col justify-center items-center">
                <Percent className="w-10 h-10 text-stone-300 mb-2" />
                <h4 className="text-sm font-bold text-stone-600">No Probability Model Run</h4>
                <p className="text-xs text-stone-400 font-serif italic max-w-sm mt-1">Enter your dichotomous dependent variable to solve the Maximum Likelihood parameters.</p>
              </div>
            ) : (
              <div className="space-y-6 animate-in fade-in duration-500">
                {/* Fit indices cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl text-center">
                    <span className="text-[10px] uppercase font-mono tracking-widest text-stone-400 block">Log-Likelihood</span>
                    <span className="text-sm font-serif font-bold text-stone-800">{fmt(lpResult.logLikelihood, 2)}</span>
                  </div>
                  <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl text-center">
                    <span className="text-[10px] uppercase font-mono tracking-widest text-stone-400 block">McFadden RÂ²</span>
                    <span className="text-sm font-serif font-bold text-stone-800">{fmt(lpResult.mcfaddenR2, 4)}</span>
                  </div>
                  <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl text-center">
                    <span className="text-[10px] uppercase font-mono tracking-widest text-stone-400 block">AIC / BIC</span>
                    <span className="text-xs font-serif text-stone-700">
                      {fmt(lpResult.aic, 1)} / {fmt(lpResult.bic, 1)}
                    </span>
                  </div>
                  <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl text-center">
                    <span className="text-[10px] uppercase font-mono tracking-widest text-stone-400 block">Observations</span>
                    <span className="text-sm font-serif font-bold text-stone-800">{lpResult.n} (df={lpResult.df})</span>
                  </div>
                </div>

                {/* Main Results Table */}
                <div className="bg-white border border-stone-200 rounded-2xl p-6">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-stone-900 mb-4">
                    Maximum Likelihood Estimate Matrix ({lpResult.type.toUpperCase()})
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="journal-table">
                      <thead>
                        <tr>
                          <th>Variable</th>
                          <th>Coeff (Î²)</th>
                          <th>Std Error</th>
                          <th>z-stat</th>
                          <th>p-value</th>
                          <th>MEM *</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lpResult.coefficients.map((coef: any) => {
                          const s = stars(coef.pValue);
                          return (
                            <tr key={coef.variable}>
                              <td className="font-mono text-xs">{coef.variable}</td>
                              <td className="text-right">{fmt(coef.estimate)}</td>
                              <td className="text-right">{fmt(coef.stdError)}</td>
                              <td className="text-right">{fmt(coef.zStat)}</td>
                              <td className="text-right">{fmtP(coef.pValue)}</td>
                              <td className="text-right font-mono text-xs text-blue-800">
                                {coef.mem !== null ? fmt(coef.mem, 4) : 'â€”'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <span className="text-[10px] text-stone-400 block mt-2 font-serif italic">
                    * MEM: Marginal Effects at the Mean (âˆ‚P/âˆ‚x) represents the derivative of the probability of a positive outcome with respect to the continuous regressor, evaluated at sample averages.
                  </span>
                </div>

                {/* Average Marginal Effects Panel */}
                <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                    <div>
                      <h3 className="text-sm font-bold uppercase tracking-wider text-stone-900">
                        Average Marginal Effects (AME) via Python Statsmodels
                      </h3>
                      <p className="text-[11px] text-stone-500 font-mono mt-0.5">
                        Publication-grade estimates computed over all observations
                      </p>
                    </div>
                  </div>

                  {ameLoading ? (
                    <div className="flex flex-col items-center justify-center py-8 space-y-3">
                      <RefreshCw className="w-6 h-6 text-indigo-600 animate-spin" />
                      <span className="text-xs text-stone-500 font-mono">Computing AME in Python...</span>
                    </div>
                  ) : ameError ? (
                    <div className="p-4 bg-red-50 border border-red-200 rounded-xl space-y-1">
                      <span className="text-xs font-bold text-red-800 font-mono uppercase block">Backend Computation Error</span>
                      <p className="text-xs text-red-600">{ameError}</p>
                      <p className="text-[10px] text-stone-400 font-serif italic">Please make sure the Python server is active. The local MEM approximation is available in the table above.</p>
                    </div>
                  ) : ameResults ? (
                    <div className="space-y-4">
                      <div className="overflow-x-auto">
                        <table className="journal-table">
                          <thead>
                            <tr>
                              <th>Variable</th>
                              <th className="text-right">dy/dx</th>
                              <th className="text-right">Std Error</th>
                              <th className="text-right">z-stat</th>
                              <th className="text-right">p-value</th>
                              <th className="text-center">[95% Conf. Interval]</th>
                              <th className="text-center">Sig</th>
                            </tr>
                          </thead>
                          <tbody>
                            {ameResults.map((row: any) => {
                              let starStr = "";
                              if (row.p_value < 0.01) starStr = "***";
                              else if (row.p_value < 0.05) starStr = "**";
                              else if (row.p_value < 0.10) starStr = "*";

                              return (
                                <tr key={row.variable}>
                                  <td className="font-mono text-xs">{row.variable}</td>
                                  <td className="text-right font-medium">{row.dy_dx.toFixed(5)}</td>
                                  <td className="text-right text-stone-500">{row.std_err.toFixed(5)}</td>
                                  <td className="text-right text-stone-600">{row.z_stat.toFixed(3)}</td>
                                  <td className={`text-right font-bold ${row.p_value < 0.05 ? 'text-indigo-600' : 'text-stone-400'}`}>
                                    {row.p_value < 0.001 ? '< 0.001' : row.p_value.toFixed(4)}
                                  </td>
                                  <td className="text-center text-stone-500 text-xs">
                                    [{row.ci_low.toFixed(4)}, {row.ci_high.toFixed(4)}]
                                  </td>
                                  <td className="text-center font-bold text-indigo-600">{starStr}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="bg-stone-50 border border-stone-100 rounded-xl p-4 space-y-2">
                        <p className="text-[11px] text-stone-600 leading-relaxed font-serif">
                          Average Marginal Effects (AME) show the average change in probability for a one-unit change in each variable, averaged across all observations. These are suitable for publication.
                        </p>
                        <div className="text-[10px] font-mono text-stone-400 flex gap-4">
                          <span>*** p&lt;0.01</span>
                          <span>** p&lt;0.05</span>
                          <span>* p&lt;0.10</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center text-xs text-stone-400 py-4 italic font-serif">
                      Run estimation to populate Average Marginal Effects.
                    </div>
                  )}
                </div>

                <div className="mt-6">
                  <ShowCode 
                    parameters={{
                      modelType: lpModelType,
                      yVariable: lpOutcome,
                      xVariables: lpPredictors,
                      filePath: dataset?.name,
                      options: {}
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TOBIT */}
      {activeTab === 'tobit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 p-6 bg-white border border-stone-200 rounded-2xl shadow-sm space-y-4">
            <h3 className="text-sm font-bold uppercase tracking-wider text-stone-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-stone-600" />
              Tobit Specification
            </h3>

            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-bold text-stone-500 uppercase tracking-widest block mb-1">Outcome variable (Y)</label>
                <select
                  value={tobitOutcome}
                  onChange={(e) => {
                    const newY = e.target.value;
                    setTobitOutcome(newY);
                    setTobitPredictors(prev => prev.filter(v => v !== newY));
                  }}
                  className="w-full bg-stone-50 border border-stone-200 rounded-lg p-2.5 text-xs font-bold text-stone-800"
                >
                  <option value="">Select censored outcome...</option>
                  {numericVars.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-stone-500 uppercase tracking-widest block mb-1">Predictors (X)</label>
                <div className="max-h-40 overflow-y-auto border border-stone-200 rounded-lg p-2 space-y-1 bg-stone-50">
                  {numericVars.filter(v => v.name !== tobitOutcome).map(v => (
                    <label key={v.name} className="flex items-center gap-2 text-xs text-stone-700">
                      <input
                        type="checkbox"
                        checked={tobitPredictors.includes(v.name)}
                        onChange={(e) => {
                          if (e.target.checked) setTobitPredictors([...tobitPredictors, v.name]);
                          else setTobitPredictors(tobitPredictors.filter(c => c !== v.name));
                        }}
                        className="rounded text-[#1B2E41] focus:ring-[#1B2E41]"
                      />
                      {v.name}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-stone-500 uppercase tracking-widest block mb-1">Censoring Limit (default 0)</label>
                <input
                  type="number"
                  value={tobitCutoff}
                  onChange={(e) => setTobitCutoff(e.target.value)}
                  className="w-full bg-stone-50 border border-stone-200 rounded-lg p-2.5 text-xs font-bold text-stone-800"
                />
              </div>
            </div>

            <button
              onClick={handleEstimateTobit}
              disabled={!tobitOutcome || tobitPredictors.length === 0}
              className="w-full py-2.5 bg-[#1B2E41] hover:bg-[#243D54] disabled:bg-stone-300 text-white rounded-xl text-xs font-bold uppercase tracking-widest transition-colors flex items-center justify-center gap-2"
            >
              Analyze Censoring Bias <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="lg:col-span-8 space-y-6">
            {!tobitResult ? (
              <div className="p-12 text-center bg-stone-50 border border-stone-200 rounded-2xl h-full flex flex-col justify-center items-center">
                <Layers className="w-10 h-10 text-stone-300 mb-2" />
                <h4 className="text-sm font-bold text-stone-600">No Tobit Simulation</h4>
                <p className="text-xs text-stone-400 font-serif italic max-w-sm mt-1">Identify variables that have corner-solution piles (e.g. zeros in income, donation spending) to run estimates.</p>
              </div>
            ) : (
              <div className="space-y-6 animate-in fade-in duration-500">
                {/* Warning note */}
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3 text-amber-950 font-serif">
                  <Info className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider">Censoring Diagnostics</h4>
                    <p className="text-xs mt-0.5 leading-relaxed">
                      Your sample consists of <strong>{tobitResult.uncensoredCount}</strong> uncensored rows (<strong>{fmt(tobitResult.uncensoredFraction * 100, 1)}%</strong> of the total <strong>{tobitResult.totalCount}</strong> observations). Under a Type I Tobit setup, true parameters require Maximum Likelihood estimates because OLS coefficients estimated on either the full sample or only the uncensored sub-sample are biased toward zero.
                    </p>
                  </div>
                </div>

                {/* Compare OLS systems */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="bg-white border border-stone-200 rounded-2xl p-6">
                    <h4 className="text-xs font-bold text-stone-800 uppercase tracking-wider mb-3">OLS: Entire sample (Biased)</h4>
                    <table className="journal-table">
                      <thead>
                        <tr>
                          <th>Var</th>
                          <th>Coeff</th>
                          <th>p-val</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tobitResult.olsFull.coefficients.map((c: any) => (
                          <tr key={c.variable}>
                            <td className="font-mono text-xs">{c.variable}</td>
                            <td className="text-right">{fmt(c.estimate)}</td>
                            <td className="text-right">{fmtP(c.pValue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="bg-white border border-stone-200 rounded-2xl p-6">
                    <h4 className="text-xs font-bold text-stone-800 uppercase tracking-wider mb-3">OLS: Uncensored Only (Biased)</h4>
                    <table className="journal-table">
                      <thead>
                        <tr>
                          <th>Var</th>
                          <th>Coeff</th>
                          <th>p-val</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tobitResult.olsUncensored.coefficients.map((c: any) => (
                          <tr key={c.variable}>
                            <td className="font-mono text-xs">{c.variable}</td>
                            <td className="text-right">{fmt(c.estimate)}</td>
                            <td className="text-right">{fmtP(c.pValue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="bg-white border border-stone-200 rounded-2xl p-6 border-l-4 border-l-emerald-500">
                    <h4 className="text-xs font-bold text-stone-800 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                      Tobit MLE (Unbiased) <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    </h4>
                    <table className="journal-table">
                      <thead>
                        <tr>
                          <th>Var</th>
                          <th>Coeff</th>
                          <th>p-val</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tobitResult.tobitMLE.coefficients.map((c: any) => (
                          <tr key={c.variable} className={c.variable.includes('sigma') ? 'bg-stone-50 italic text-stone-500' : ''}>
                            <td className="font-mono text-xs">{c.variable}</td>
                            <td className="text-right">{fmt(c.estimate)}</td>
                            <td className="text-right">{fmtP(c.pValue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <ShowCode
                  parameters={{
                    modelType: "tobit",
                    yVariable: tobitOutcome,
                    xVariables: tobitPredictors,
                    filePath: dataset?.name,
                    options: { cutoff: tobitResult.cutoff }
                  }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ORDERED LOGIT */}
      {activeTab === 'ordered' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 p-6 bg-white border border-stone-200 rounded-2xl shadow-sm space-y-4">
            <h3 className="text-sm font-bold uppercase tracking-wider text-stone-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-stone-600" />
              Ordered Spec
            </h3>

            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-bold text-stone-500 uppercase tracking-widest block mb-1">Ordinal Outcome (Y)</label>
                <select
                  value={orderedOutcome}
                  onChange={(e) => {
                    const newY = e.target.value;
                    setOrderedOutcome(newY);
                    setOrderedPredictors(prev => prev.filter(v => v !== newY));
                  }}
                  className="w-full bg-stone-50 border border-stone-200 rounded-lg p-2.5 text-xs font-bold text-stone-800"
                >
                  <option value="">Select ordered scale...</option>
                  {numericVars.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-stone-500 uppercase tracking-widest block mb-1">Predictors (X)</label>
                <div className="max-h-40 overflow-y-auto border border-stone-200 rounded-lg p-2 space-y-1 bg-stone-50">
                  {numericVars.filter(v => v.name !== orderedOutcome).map(v => (
                    <label key={v.name} className="flex items-center gap-2 text-xs text-stone-700">
                      <input
                        type="checkbox"
                        checked={orderedPredictors.includes(v.name)}
                        onChange={(e) => {
                          if (e.target.checked) setOrderedPredictors([...orderedPredictors, v.name]);
                          else setOrderedPredictors(orderedPredictors.filter(c => c !== v.name));
                        }}
                        className="rounded text-[#1B2E41] focus:ring-[#1B2E41]"
                      />
                      {v.name}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <button
              onClick={handleEstimateOrdered}
              disabled={!orderedOutcome || orderedPredictors.length === 0}
              className="w-full py-2.5 bg-[#1B2E41] hover:bg-[#243D54] disabled:bg-stone-300 text-white rounded-xl text-xs font-bold uppercase tracking-widest transition-colors flex items-center justify-center gap-2"
            >
              Analyze Ordered Scales <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="lg:col-span-8 space-y-6">
            {!orderedResult ? (
              <div className="p-12 text-center bg-stone-50 border border-stone-200 rounded-2xl h-full flex flex-col justify-center items-center">
                <Layers className="w-10 h-10 text-stone-300 mb-2" />
                <h4 className="text-sm font-bold text-stone-600">No Ordered Estimate Run</h4>
                <p className="text-xs text-stone-400 font-serif italic max-w-sm mt-1">Specify ordered response variables (such as survey ratings, credit tiers) to map cutpoint boundaries.</p>
              </div>
            ) : (
              <div className="space-y-6 animate-in fade-in duration-500">
                {/* Proportional Odds assumption card */}
                <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl flex items-start gap-2.5 text-stone-600 font-serif">
                  <HelpCircle className="w-4 h-4 text-stone-500 mt-0.5 shrink-0" />
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-stone-800">Proportional Odds Assumption Note</h4>
                    <p className="text-xs mt-0.5 leading-relaxed">
                      This is a proportional-odds cumulative Logit MLE: one common slope vector is estimated across all category cutpoints. The parallel-lines assumption is required but is not automatically tested by this local estimator.
                    </p>
                  </div>
                </div>

                {/* Proportional-odds results */}
                <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-stone-900">
                    Proportional-Odds Ordered Logit Results
                  </h3>
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg"><span className="block text-[9px] uppercase font-bold text-stone-500">Valid N</span><span className="font-mono font-bold">{orderedResult.n}</span></div>
                    <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg"><span className="block text-[9px] uppercase font-bold text-stone-500">Log-Likelihood</span><span className="font-mono font-bold">{fmt(orderedResult.logLikelihood)}</span></div>
                    <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg"><span className="block text-[9px] uppercase font-bold text-stone-500">LR Ï‡Â² ({orderedResult.lrDf})</span><span className="font-mono font-bold">{fmt(orderedResult.lrStatistic)}</span></div>
                    <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg"><span className="block text-[9px] uppercase font-bold text-stone-500">LR test p-value</span><span className="font-mono font-bold">{fmtP(orderedResult.lrPValue)}</span></div>
                    <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg"><span className="block text-[9px] uppercase font-bold text-stone-500">McFadden pseudo-RÂ²</span><span className="font-mono font-bold">{fmt(orderedResult.pseudoRSquared)}</span></div>
                  </div>
                  <p className="text-[10px] leading-relaxed text-stone-500">A positive coefficient increases the odds of being in a higher response category, holding other predictors constant. Standard errors use the observed information matrix when it is invertible.</p>
                  <div className="overflow-x-auto">
                    <table className="journal-table">
                      <thead><tr><th>Variable</th><th className="text-right">Estimate</th><th className="text-right">Std. Error</th><th className="text-right">z</th><th className="text-right">p-value</th><th className="text-right">Odds Ratio</th></tr></thead>
                      <tbody>{orderedResult.coefficients.map((coef: any) => (
                        <tr key={coef.variable}>
                          <td className="font-mono text-xs">{coef.variable}</td>
                          <td className="text-right">{fmt(coef.estimate)}</td>
                          <td className="text-right">{coef.stdError == null ? 'N/A' : fmt(coef.stdError)}</td>
                          <td className="text-right">{coef.zStat == null ? 'N/A' : fmt(coef.zStat)}</td>
                          <td className="text-right">{coef.pValue == null ? 'N/A' : fmtP(coef.pValue)}</td>
                          <td className="text-right">{fmt(coef.oddsRatio)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <h4 className="text-[10px] font-bold uppercase tracking-wider text-stone-600 mb-2">Estimated cutpoints</h4>
                      <div className="flex flex-wrap gap-2">{orderedResult.cutpoints.map((cutpoint: number, idx: number) => <span key={idx} className="px-2 py-1 rounded bg-stone-100 text-[10px] font-mono">{orderedResult.categories[idx]} | {orderedResult.categories[idx + 1]}: {fmt(cutpoint)}</span>)}</div>
                    </div>
                    <div>
                      <h4 className="text-[10px] font-bold uppercase tracking-wider text-stone-600 mb-2">Average predicted category probabilities</h4>
                      <div className="flex flex-wrap gap-2">{orderedResult.averagePredictedProbabilities.map((entry: any) => <span key={entry.category} className="px-2 py-1 rounded bg-blue-50 text-[10px] font-mono">{entry.category}: {(entry.probability * 100).toFixed(1)}%</span>)}</div>
                    </div>
                  </div>
                </div>

                {orderedReplicationCode && (
                  <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                    <h3 className="text-sm font-bold uppercase tracking-wider text-stone-900">Replication Code (Proportional-Odds Ordered Logit)</h3>
                    <p className="text-xs text-stone-500 font-serif italic">
                      Export the active dataset as your_data.csv, place it in each program's working directory, and run the corresponding script. These scripts use the selected variables and response-category order; small differences may arise from optimizer tolerances.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Stata (.do)</span>
                        <pre className="mt-1 p-4 bg-slate-900 rounded-xl font-mono text-[11px] text-red-300 overflow-x-auto whitespace-pre-wrap">{orderedReplicationCode.stata}</pre>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">R (.R)</span>
                        <pre className="mt-1 p-4 bg-slate-900 rounded-xl font-mono text-[11px] text-blue-300 overflow-x-auto whitespace-pre-wrap">{orderedReplicationCode.r}</pre>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Python (.py)</span>
                        <pre className="mt-1 p-4 bg-slate-900 rounded-xl font-mono text-[11px] text-emerald-300 overflow-x-auto whitespace-pre-wrap">{orderedReplicationCode.python}</pre>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

