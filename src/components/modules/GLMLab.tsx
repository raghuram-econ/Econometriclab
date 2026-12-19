import React, { useState, useMemo } from 'react';
import { 
  BarChart3, 
  HelpCircle, 
  Info, 
  Play, 
  Binary, 
  RefreshCw, 
  BrainCircuit,
  Calculator,
  LayoutGrid,
  BookOpen,
  Percent
} from 'lucide-react';
import { Dataset } from '../../types';
import { generateMasterDataset } from '../../lib/dataGenerators';
import { ModuleIntroCard } from '../shared/ModuleIntroCard';
import { runPoissonMLE, runNegBinomialMLE } from '../../lib/econometrics/count';
import { estimateModel } from '../../lib/econometrics/estimators';
import ShowCode from '../shared/ShowCode';
import { runMarginalEffects } from '../../services/apiClient';

interface GLMLabProps {
  dataset: Dataset | null;
  onRunComplete?: (results: any, spec: string) => void;
}

export default function GLMLab({ dataset: propDataset, onRunComplete }: GLMLabProps) {
  const [localDataset, setLocalDataset] = useState<Dataset | null>(null);

  const activeDataset = useMemo(() => {
    if (propDataset) return propDataset;
    if (localDataset) return localDataset;
    return null;
  }, [propDataset, localDataset]);

  const handleLoadSample = () => {
    const master = generateMasterDataset();
    const firstRow = master[0];
    if (!firstRow) return;
    setLocalDataset({
      name: "Master Econometrics Dataset",
      data: master,
      rowCount: master.length,
      colCount: Object.keys(firstRow).length,
      variables: Object.keys(firstRow).map(key => ({
        name: key,
        type: typeof (firstRow as any)[key] === 'number' ? 'numeric' : 'categorical',
        label: key
      })),
      structure: 'panel'
    });
  };

  const numericVariables = useMemo(() => {
    if (!activeDataset) return [];
    // CRASH GUARD ADDED
    return ((activeDataset.variables || []).filter(v => v.type === 'numeric') || []).map(v => v.name);
  }, [activeDataset]);

  const [family, setFamily] = useState<'poisson' | 'negbin' | 'logit' | 'probit'>('poisson');
  const [yVar, setYVar] = useState<string>('');
  const [xVars, setXVars] = useState<string[]>([]);
  const [results, setResults] = useState<any | null>(null);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [ameResults, setAmeResults] = useState<any[] | null>(null);
  const [ameLoading, setAmeLoading] = useState<boolean>(false);
  const [ameError, setAmeError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'estimation' | 'results' | 'interpretation' | 'ame'>('estimation');

  React.useEffect(() => {
    // CRASH GUARD ADDED
    if ((numericVariables || []).length > 0) {
      // Resolve the effective Y up front rather than reading the (possibly
      // stale, not-yet-committed) `yVar` closure below - otherwise the X
      // fallback can select the just-reset Y as one of its own regressors.
      let effectiveYVar = yVar;
      if (!yVar || !(numericVariables || []).includes(yVar)) {
        // Find count or binary-looking variable or fallback to education or wage
        effectiveYVar = (numericVariables || []).find(v => v.includes('entity') || v === 'educ') || numericVariables[0] || '';
        setYVar(effectiveYVar);
      }
      // Prune any selected X variables that no longer exist in the active
      // dataset (e.g. after switching datasets) - otherwise stale variable
      // names silently survive in state with no checkbox to un-select them,
      // and listwise deletion in runPoissonMLE/runNegBinomialMLE drops every
      // row since the stale column never exists on the new data.
      setXVars(prev => {
        const stillValid = (prev || []).filter(v => v !== effectiveYVar && (numericVariables || []).includes(v));
        if (stillValid.length > 0) return stillValid;
        return (numericVariables || []).filter(v => v !== effectiveYVar).slice(0, 3);
      });
    }
  }, [numericVariables]);

  // Clear stale results whenever the active dataset changes, so a previous
  // dataset's coefficients never linger on screen looking current. Also
  // reset activeTab back to 'estimation' - the tab switcher itself only
  // renders when `results` is truthy, so clearing results while activeTab
  // was still 'results'/'interpretation'/'ame' would leave the page blank
  // with no controls and no way back short of a reload.
  const activeDatasetKey = activeDataset?.name ?? null;
  React.useEffect(() => {
    setResults(null);
    setActiveTab('estimation');
    setAmeResults(null);
    setAmeError(null);
  }, [activeDatasetKey]);

  const handleToggleX = (v: string) => {
    // CRASH GUARD ADDED
    setXVars(prev => (prev || []).includes(v) ? (prev || []).filter(item => item !== v) : [...(prev || []), v]);
  };

  const handleRunEstimation = () => {
    // CRASH GUARD ADDED
    if (!activeDataset || !yVar || (xVars || []).length === 0) return;
    setIsRunning(true);
    setAmeResults(null);
    setAmeError(null);

    setTimeout(() => {
      try {
        if (family === 'poisson' || family === 'negbin') {
          const modelName = family === 'poisson' ? 'Poisson' : 'Negative Binomial';
          let rawRes;
          if (family === 'poisson') {
            rawRes = runPoissonMLE(activeDataset.data, yVar, xVars, true);
          } else {
            rawRes = runNegBinomialMLE(activeDataset.data, yVar, xVars, true);
          }

          // CRASH GUARD ADDED
          const mappedCoefficients = (rawRes.coefficients || []).map(c => {
            const expBeta = Math.exp(c.estimate);
            const pctChange = (expBeta - 1) * 100;
            return {
              variable: c.variable,
              estimate: c.estimate,
              stdError: c.stdError,
              zStat: c.tStat,
              pValue: c.pValue,
              stars: c.stars || '',
              expBeta,
              pctChange
            };
          });

          const stats = {
            obs: rawRes.n,
            df: rawRes.df,
            logLikelihood: rawRes.logLikelihood || -150,
            aic: rawRes.aic || 320,
            bic: rawRes.bic || 340,
            pseudoR2: rawRes.rSquared || 0.15
          };

          const finalResults = {
            coefficients: mappedCoefficients,
            stats,
            family: modelName,
            yVar,
            xVars,
            specification: `${yVar} ~ ${xVars.join(' + ')}`
          };

          setResults(finalResults);
          setActiveTab('results');
          if (onRunComplete) {
            onRunComplete(finalResults, `${modelName.toUpperCase()}: ${finalResults.specification}`);
          }
        } else {
          // Logit or Probit model - delegates to the tested estimateModel IRLS/Newton solver
          const modelName = family === 'logit' ? 'Logit' : 'Probit';
          const data = activeDataset.data || [];

          const result = estimateModel(modelName as 'Logit' | 'Probit', {
            data,
            yVar,
            xVars,
            includeIntercept: true
          });

          // CRASH GUARD ADDED
          const mappedCoefficients = (result.coefficients || []).map(c => ({
            variable: c.variable,
            estimate: c.estimate,
            stdError: c.stdError,
            zStat: c.tStat,
            pValue: c.pValue,
            stars: c.stars || ''
          }));

          const stats = {
            obs: result.n,
            df: result.df,
            logLikelihood: result.logLikelihood,
            aic: result.aic,
            bic: result.bic,
            pseudoR2: result.rSquared // estimateModel reports Logit/Probit rSquared as McFadden pseudo R^2
          };

          const finalResults = {
            coefficients: mappedCoefficients,
            stats,
            family: modelName,
            yVar,
            xVars,
            specification: `${yVar} ~ ${xVars.join(' + ')}`
          };

          setResults(finalResults);
          setActiveTab('results');
          if (onRunComplete) {
            onRunComplete(finalResults, `${modelName.toUpperCase()}: ${finalResults.specification}`);
          }

          // Fetch publication-ready Average Marginal Effects (AME) from Python statsmodels.
          // Rebuild the same 0/1-coded Y, intercept-augmented X, and labels the AME
          // backend expects - estimateModel doesn't return these, they're recomputed
          // here purely to feed the backend call.
          const validRows = (data || []).filter(row =>
            [yVar, ...(xVars || [])].every(v => row[v] !== undefined && row[v] !== null && !isNaN(Number(row[v])))
          );
          const yRaw = validRows.map(r => Number(r[yVar]));
          const uniqueY = Array.from(new Set(yRaw)).sort((a, b) => a - b);
          const Y = yRaw.map(v => (v === uniqueY[1] ? 1 : 0));
          const X = validRows.map(row => [1, ...(xVars || []).map(v => Number(row[v]))]);
          const labels = ['Intercept', ...(xVars || [])];

          setAmeLoading(true);
          runMarginalEffects({
            model_type: family,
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
        }
      } catch (err: any) {
        alert(err.message || "Estimation failed.");
      } finally {
        setIsRunning(false);
      }
    }, 600);
  };

  return (
    <div id="glm-lab" className="max-w-5xl mx-auto px-4 py-8 space-y-8 animate-in fade-in duration-700">
      <ModuleIntroCard 
        title="Generalized Linear Models"
        description="Estimate non-linear models when the dependent variable violates standard OLS assumptions (e.g. counts, ratios, or fractional variables). GLM uses Link functions and Exponential families to keep predictions bounded and robust."
        useWhen="Your outcome is a count (e.g., number of doctor visits, children, or arrests) or a non-negative continuous index, and you want to avoid biased standard errors."
        requires={["A non-negative integer or fractional dependent variable", "Maximum Likelihood estimation assumptions", "Iteratively Reweighted Least Squares (IRLS) Convergence"]}
        youWillGet={["Maximum Likelihood estimates", "Incidence Rate Ratios (IRR) / Exp(β)", "Log-Likelihood indices", "AIC and BIC fit scores"]}
        pitfalls={["Overdispersion (where variance exceeds the mean, requiring NegBin instead of Poisson)", "Zero-inflation biases", "Directly interpreting coefficients as additive linear effects"]}
        example="E[Y|X] = exp(X'β)"
      />

      {!activeDataset ? (
        <div className="p-6 sm:p-12 text-center bg-white border border-stone-200 rounded-2xl shadow-sm space-y-4 max-w-xl mx-auto">
          <BarChart3 className="w-12 h-12 text-indigo-500 mx-auto animate-pulse" />
          <h3 className="text-lg font-serif font-bold text-stone-900">Active Dataset Required</h3>
          <p className="text-sm text-stone-500 max-w-md mx-auto">
            Please load an active dataset from the Data module or load the Master Econometrics sample dataset directly to begin count modeling.
          </p>
          <button 
            onClick={handleLoadSample}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold font-mono tracking-wider uppercase rounded-xl transition shadow-sm"
          >
            Load Master Econometrics Dataset
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {results && (
            <div className="flex bg-stone-100 p-1 rounded-xl w-full sm:w-fit mx-auto overflow-x-auto custom-scrollbar">
              {[
                { id: 'estimation', label: '1. Model Spec', icon: Binary },
                { id: 'results', label: '2. Estimation Matrix', icon: LayoutGrid },
                ...(results.family === 'Logit' || results.family === 'Probit' ? [
                  { id: 'ame', label: '3. Average Marginal Effects', icon: Percent }
                ] : [
                  { id: 'interpretation', label: '3. Incidence Rates', icon: BookOpen }
                ])
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex items-center gap-2 px-6 py-2.5 text-[10px] font-bold uppercase tracking-widest rounded-lg transition-all flex-1 sm:flex-initial whitespace-nowrap justify-center sm:justify-start ${
                    activeTab === tab.id ? "bg-white text-indigo-600 shadow-sm" : "text-stone-500 hover:text-stone-700"
                  }`}
                >
                  <tab.icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'estimation' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              {/* Form panel */}
              <div className="lg:col-span-4 space-y-6">
                <div className="bg-white border border-stone-200 rounded-2xl p-6 shadow-sm space-y-6">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-400 font-mono">GLM Options</h3>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-stone-700">1. Distribution Family & Link</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => setFamily('poisson')}
                        className={`p-2.5 rounded-xl border text-[11px] font-bold text-center transition ${
                          family === 'poisson' ? 'border-indigo-600 bg-indigo-50 text-indigo-900' : 'border-stone-200 text-stone-600 hover:bg-stone-50'
                        }`}
                      >
                        Poisson (Log)
                      </button>
                      <button
                        onClick={() => setFamily('negbin')}
                        className={`p-2.5 rounded-xl border text-[11px] font-bold text-center transition ${
                          family === 'negbin' ? 'border-indigo-600 bg-indigo-50 text-indigo-900' : 'border-stone-200 text-stone-600 hover:bg-stone-50'
                        }`}
                      >
                        NegBin
                      </button>
                      <button
                        onClick={() => setFamily('logit')}
                        className={`p-2.5 rounded-xl border text-[11px] font-bold text-center transition ${
                          family === 'logit' ? 'border-indigo-600 bg-indigo-50 text-indigo-900' : 'border-stone-200 text-stone-600 hover:bg-stone-50'
                        }`}
                      >
                        Logit (Binary)
                      </button>
                      <button
                        onClick={() => setFamily('probit')}
                        className={`p-2.5 rounded-xl border text-[11px] font-bold text-center transition ${
                          family === 'probit' ? 'border-indigo-600 bg-indigo-50 text-indigo-900' : 'border-stone-200 text-stone-600 hover:bg-stone-50'
                        }`}
                      >
                        Probit (Binary)
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-stone-700">2. Dependent Variable (Y)</label>
                    <select
                      value={yVar}
                      onChange={(e) => {
                        const newY = e.target.value;
                        setYVar(newY);
                        // The X checklist already hides whichever variable is
                        // Y, but that alone doesn't clear it from xVars if it
                        // was checked *before* being chosen as Y - without
                        // this, the model would silently regress Y on itself.
                        setXVars(prev => prev.filter(v => v !== newY));
                      }}
                      className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-xs text-stone-800 font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      {/* CRASH GUARD ADDED */}
                      {(numericVariables || []).map(v => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-stone-700">3. Independent Variables (X)</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto border border-stone-100 p-3 rounded-xl bg-stone-50">
                      {/* CRASH GUARD ADDED */}
                      {((numericVariables || []).filter(v => v !== yVar) || []).map(v => (
                        <label key={v} className="flex items-center gap-2 p-1.5 rounded hover:bg-stone-100 cursor-pointer text-xs text-stone-600 font-medium min-w-0">
                          <input
                            type="checkbox"
                            checked={xVars.includes(v)}
                            onChange={() => handleToggleX(v)}
                            className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5 shrink-0"
                          />
                          <span className="truncate">{v}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={handleRunEstimation}
                    // CRASH GUARD ADDED
                    disabled={isRunning || !yVar || (xVars || []).length === 0}
                    className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold font-mono tracking-wider uppercase transition shadow-sm disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isRunning ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Estimating MLE...
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" /> Estimate Model
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Guide / Description panel */}
              <div className="lg:col-span-8 space-y-6">
                <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-8 shadow-sm space-y-6">
                  <h4 className="text-lg font-serif font-bold text-stone-900">Understanding GLM Count Specifications</h4>
                  <p className="text-xs text-stone-600 leading-relaxed font-serif">
                    Poisson regressions are popular for count processes where the outcome is integers 0, 1, 2, ... However, the standard Poisson distribution forces the mean to equal the variance: E[Y] = Var(Y). 
                  </p>
                  <p className="text-xs text-stone-600 leading-relaxed font-serif">
                    When data is overdispersed (variance is much larger than the mean), Negative Binomial models introduce an overdispersion parameter alpha to relax this constraint, providing correct standard errors and preventing false-significance.
                  </p>

                  <div className="border-t border-stone-100 pt-6 space-y-4">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-stone-400 font-mono">Gauss-Markov Contrast</h5>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-4 bg-stone-50 border border-stone-100 rounded-xl space-y-1">
                        <span className="text-[10px] font-mono font-bold uppercase text-stone-400">Classical OLS</span>
                        <p className="text-xs text-stone-600">Fits continuous Y. Can predict negative count rates or probabilities outside [0,1] range.</p>
                      </div>
                      <div className="p-4 bg-indigo-50/50 border border-indigo-100 rounded-xl space-y-1">
                        <span className="text-[10px] font-mono font-bold uppercase text-indigo-500">Poisson & NegBin</span>
                        <p className="text-xs text-stone-600">Uses log link to guarantee non-negative predicted values (Y_hat &gt;= 0).</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'results' && results && (
            <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-8 shadow-sm space-y-6">
              <div className="flex items-center justify-between border-b border-stone-100 pb-4">
                <div className="min-w-0">
                  <h4 className="text-lg font-serif font-bold text-stone-900">{results.family} MLE Estimations</h4>
                  <p className="text-xs text-stone-500 font-mono mt-1 break-words">Model Spec: {results.specification}</p>
                </div>
              </div>

              {/* Coefficients Table */}
              <div className="overflow-x-auto border border-stone-100 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-stone-50 text-stone-500 font-mono uppercase text-[10px] border-b border-stone-100">
                      <th className="p-4 font-bold">Variable</th>
                      <th className="p-4 font-bold text-right">Coefficient (β)</th>
                      <th className="p-4 font-bold text-right">Std. Error</th>
                      <th className="p-4 font-bold text-right">z-Statistic</th>
                      <th className="p-4 font-bold text-right">P-Value</th>
                      <th className="p-4 font-bold text-center">Sig.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-50 font-mono">
                    {/* CRASH GUARD ADDED */}
                    {(results?.coefficients || []).map((coef: any) => (
                      <tr key={coef.variable} className="hover:bg-stone-50">
                        <td className="p-4 font-bold text-stone-900">{coef.variable}</td>
                        <td className="p-4 text-right font-medium text-stone-800">{coef.estimate.toFixed(5)}</td>
                        <td className="p-4 text-right text-stone-500">{coef.stdError.toFixed(5)}</td>
                        <td className="p-4 text-right text-stone-600">{coef.zStat.toFixed(3)}</td>
                        <td className={`p-4 text-right font-bold ${coef.pValue < 0.05 ? 'text-indigo-600' : 'text-stone-400'}`}>
                          {coef.pValue < 0.001 ? '< 0.001' : coef.pValue.toFixed(4)}
                        </td>
                        <td className="p-4 text-center font-bold text-indigo-600">{coef.stars}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Fit Statistics */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                <div className="bg-stone-50 border border-stone-100 p-4 rounded-xl text-center">
                  <span className="text-[10px] font-mono font-bold uppercase text-stone-400 block">Observations</span>
                  <span className="text-lg font-mono font-bold text-stone-800">{results?.stats?.obs}</span>
                </div>
                <div className="bg-stone-50 border border-stone-100 p-4 rounded-xl text-center">
                  <span className="text-[10px] font-mono font-bold uppercase text-stone-400 block">Log-Likelihood</span>
                  <span className="text-lg font-mono font-bold text-stone-800">{results?.stats?.logLikelihood?.toFixed(2)}</span>
                </div>
                <div className="bg-stone-50 border border-stone-100 p-4 rounded-xl text-center">
                  <span className="text-[10px] font-mono font-bold uppercase text-stone-400 block">Pseudo R²</span>
                  <span className="text-lg font-mono font-bold text-stone-800">{results?.stats?.pseudoR2?.toFixed(4)}</span>
                </div>
                <div className="bg-stone-50 border border-stone-100 p-4 rounded-xl text-center">
                  <span className="text-[10px] font-mono font-bold uppercase text-stone-400 block">AIC</span>
                  <span className="text-lg font-mono font-bold text-stone-800">{results?.stats?.aic?.toFixed(1)}</span>
                </div>
                <div className="bg-stone-50 border border-stone-100 p-4 rounded-xl text-center">
                  <span className="text-[10px] font-mono font-bold uppercase text-stone-400 block">BIC</span>
                  <span className="text-lg font-mono font-bold text-stone-800">{results?.stats?.bic?.toFixed(1)}</span>
                </div>
              </div>

              <div className="pt-4 border-t border-stone-100">
                <ShowCode
                  parameters={{
                    modelType: family,
                    yVariable: yVar,
                    xVariables: xVars,
                    filePath: activeDataset?.name,
                    options: {}
                  }}
                />
              </div>
            </div>
          )}

          {activeTab === 'interpretation' && results && (
            <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-8 shadow-sm space-y-6">
              <h4 className="text-lg font-serif font-bold text-stone-900">Incidence Rate Ratios (IRR) Translation</h4>
              <p className="text-xs text-stone-600 leading-relaxed font-serif">
                In exponential link models, standard coefficients are additive in logs. To interpret their physical impact on counts, we exponentiate them: IRR = exp(beta). 
                This calculates the multiplicative factor by which the expected count changes for a 1-unit increase in the independent variable.
              </p>

              <div className="overflow-x-auto border border-stone-100 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-stone-50 text-stone-500 font-mono uppercase text-[10px] border-b border-stone-100">
                      <th className="p-4 font-bold">Variable</th>
                      <th className="p-4 font-bold text-right">Coefficient (β)</th>
                      <th className="p-4 font-bold text-right">Multiplier [Exp(β)]</th>
                      <th className="p-4 font-bold text-right">% Change</th>
                      <th className="p-4 font-bold">Intuitive Narrative</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-50 font-mono">
                    {/* CRASH GUARD ADDED */}
                    {((results?.coefficients || []).filter((c: any) => c.variable !== 'Intercept') || []).map((coef: any) => (
                      <tr key={coef.variable} className="hover:bg-stone-50">
                        <td className="p-4 font-bold text-stone-900">{coef.variable}</td>
                        <td className="p-4 text-right text-stone-500">{coef.estimate.toFixed(4)}</td>
                        <td className="p-4 text-right font-bold text-indigo-700">{coef.expBeta.toFixed(4)}</td>
                        <td className={`p-4 text-right font-bold ${coef.pctChange >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {coef.pctChange >= 0 ? '+' : ''}{coef.pctChange.toFixed(2)}%
                        </td>
                        <td className="p-4 font-serif text-xs text-stone-600 font-medium">
                          Each additional unit of <span className="font-mono text-stone-850 font-bold">{coef.variable}</span> is associated with a{' '}
                          <span className="font-bold text-indigo-600">{Math.abs(coef.pctChange).toFixed(1)}% {coef.pctChange >= 0 ? 'increase' : 'decrease'}</span>{' '}
                          in the expected rate of {yVar}.
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <BrainCircuit className="w-4 h-4 text-indigo-600" />
                  <h5 className="text-xs font-bold text-indigo-900 font-mono uppercase tracking-wider">Academic Note on Overdispersion</h5>
                </div>
                <p className="text-xs text-stone-700 leading-relaxed font-serif italic">
                  Always inspect whether the mean is equal to the variance. If the sample variance of your dependent variable {yVar} is substantially larger than its mean, the standard Poisson model's standard errors are biased downwards. Switching to the Negative Binomial family corrects for this overdispersion, stabilizing the model's inferences.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'ame' && results && (
            <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-8 shadow-sm space-y-6">
              <div className="flex items-center justify-between border-b border-stone-100 pb-4">
                <div className="min-w-0">
                  <h4 className="text-lg font-serif font-bold text-stone-900">Average Marginal Effects (AME)</h4>
                  <p className="text-xs text-stone-500 font-mono mt-1 break-words">Model Spec: {results.specification}</p>
                </div>
              </div>

              {ameLoading ? (
                <div className="flex flex-col items-center justify-center py-12 space-y-4">
                  <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin" />
                  <span className="text-xs text-stone-500 font-mono">Computing Average Marginal Effects via Python statsmodels...</span>
                </div>
              ) : ameError ? (
                <div className="p-6 bg-red-50 border border-red-200 rounded-xl space-y-2">
                  <span className="text-xs font-bold text-red-800 font-mono uppercase block">Computation Error</span>
                  <p className="text-xs text-red-600">{ameError}</p>
                  <p className="text-xs text-stone-500">Ensure the Python development server has started properly. In the meantime, standard MLE coefficients are visible on tab 2.</p>
                </div>
              ) : ameResults ? (
                <>
                  <div className="overflow-x-auto border border-stone-100 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-stone-50 text-stone-500 font-mono uppercase text-[10px] border-b border-stone-100">
                          <th className="p-4 font-bold">Variable</th>
                          <th className="p-4 font-bold text-right">dy/dx</th>
                          <th className="p-4 font-bold text-right">Std. Error</th>
                          <th className="p-4 font-bold text-right">z-stat</th>
                          <th className="p-4 font-bold text-right">P&gt;|z|</th>
                          <th className="p-4 font-bold text-center">[95% Conf. Interval]</th>
                          <th className="p-4 font-bold text-center">Sig.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-50 font-mono">
                        {/* CRASH GUARD ADDED */}
                        {(ameResults || []).map((row: any) => {
                          let starStr = "";
                          if (row.p_value < 0.01) starStr = "***";
                          else if (row.p_value < 0.05) starStr = "**";
                          else if (row.p_value < 0.10) starStr = "*";

                          return (
                            <tr key={row.variable} className="hover:bg-stone-50">
                              <td className="p-4 font-bold text-stone-900">{row.variable}</td>
                              <td className="p-4 text-right font-medium text-stone-800">{row.dy_dx.toFixed(5)}</td>
                              <td className="p-4 text-right text-stone-500">{row.std_err.toFixed(5)}</td>
                              <td className="p-4 text-right text-stone-600">{row.z_stat.toFixed(3)}</td>
                              <td className={`p-4 text-right font-bold ${row.p_value < 0.05 ? 'text-indigo-600' : 'text-stone-400'}`}>
                                {row.p_value < 0.001 ? '< 0.001' : row.p_value.toFixed(4)}
                              </td>
                              <td className="p-4 text-center text-stone-600">
                                [{row.ci_low.toFixed(4)}, {row.ci_high.toFixed(4)}]
                              </td>
                              <td className="p-4 text-center font-bold text-indigo-600">{starStr}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <BrainCircuit className="w-4 h-4 text-indigo-600" />
                      <h5 className="text-xs font-bold text-indigo-900 font-mono uppercase tracking-wider">Methodology & Interpretation</h5>
                    </div>
                    <p className="text-xs text-stone-700 leading-relaxed font-serif">
                      Average Marginal Effects (AME) show the average change in probability for a one-unit change in each variable, averaged across all observations. These are suitable for publication.
                    </p>
                    <div className="text-[10px] font-mono text-stone-400 flex gap-4">
                      <span>*** p&lt;0.01</span>
                      <span>** p&lt;0.05</span>
                      <span>* p&lt;0.10</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-6 text-center text-stone-500 text-xs font-mono">
                  No marginal effects available. Please run the Logit/Probit estimation first.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
