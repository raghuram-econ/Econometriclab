import React, { useState, useMemo } from 'react';
import { 
  Heart, 
  HelpCircle, 
  Info, 
  Play, 
  Binary, 
  RefreshCw, 
  BrainCircuit,
  LayoutGrid,
  BookOpen,
  LineChart
} from 'lucide-react';
import { Dataset } from '../../types';
import { generateMasterDataset } from '../../lib/dataGenerators';
import { ModuleIntroCard } from '../shared/ModuleIntroCard';
import CodeExportPanel from '../shared/CodeExportPanel';
import { createCanonicalAnalysisSpec } from '../../lib/replication/analysisSpec';
import { runCoxPH } from '../../services/apiClient';
import { calculateKM } from '../../lib/econometrics/survival';
import { ResponsiveContainer, LineChart as RecLineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';

interface SurvivalAnalysisLabProps {
  dataset: Dataset | null;
  onRunComplete?: (results: any, spec: string) => void;
}

export default function SurvivalAnalysisLab({ dataset: propDataset, onRunComplete }: SurvivalAnalysisLabProps) {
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
    return activeDataset.variables.filter(v => v.type === 'numeric').map(v => v.name);
  }, [activeDataset]);

  const [timeVar, setTimeVar] = useState<string>('');
  const [eventVar, setEventVar] = useState<string>('');
  const [groupVar, setGroupVar] = useState<string>('None');
  const [results, setResults] = useState<any | null>(null);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'selection' | 'curves' | 'table' | 'cox'>('selection');
  const [survivalError, setSurvivalError] = useState<string | null>(null);

  // Cox Proportional Hazards (Python / lifelines) state
  const [coxCovars, setCoxCovars] = useState<string[]>([]);
  const survivalFile = activeDataset?.name?.toLowerCase().endsWith('.csv') ? activeDataset.name : 'dataset.csv';
  const kmFormulaR = groupVar && groupVar !== 'None' ? `Surv(${timeVar}, ${eventVar}) ~ ${groupVar}` : `Surv(${timeVar}, ${eventVar}) ~ 1`;
  const kmCode = {
    R: `library(survival)\ndata <- read.csv(file.choose())\nfit <- survfit(${kmFormulaR}, data = data)\nprint(fit)\nsummary(fit)$table`,
    Stata: `import delimited "${survivalFile}", clear\nstset ${timeVar}, failure(${eventVar})\n${groupVar && groupVar !== 'None' ? `sts graph, by(${groupVar})\nsts list, by(${groupVar})` : 'sts graph\nsts list'}`,
    Python: `import pandas as pd\nfrom lifelines import KaplanMeierFitter\ndf = pd.read_csv("${survivalFile}")\nkm = KaplanMeierFitter()\n${groupVar && groupVar !== 'None' ? `for label, group in df.groupby("${groupVar}"):\n    km.fit(group["${timeVar}"], event_observed=group["${eventVar}"], label=str(label))\n    print(label, "median survival:", km.median_survival_time_)` : `km.fit(df["${timeVar}"], event_observed=df["${eventVar}"], label="All")\nprint(km.median_survival_time_)\nprint(km.survival_function_)`}`,
  };
  const coxFormulaR = coxCovars.join(' + ') || '1';
  const coxCode = {
    R: `library(survival)\ndata <- read.csv(file.choose())\nmodel <- coxph(Surv(${timeVar}, ${eventVar}) ~ ${coxFormulaR}, data = data)\nsummary(model)`,
    Stata: `import delimited "${survivalFile}", clear\nstset ${timeVar}, failure(${eventVar})\nstcox ${coxCovars.join(' ')}`,
    Python: `# pip install lifelines\nimport pandas as pd\nfrom lifelines import CoxPHFitter\ndf = pd.read_csv("${survivalFile}")\nmodel = CoxPHFitter()\nmodel.fit(df[["${timeVar}", "${eventVar}", ${coxCovars.map(v => `"${v}"`).join(', ')}]].dropna(), duration_col="${timeVar}", event_col="${eventVar}")\nmodel.print_summary()`,
  };
  const [coxResults, setCoxResults] = useState<any | null>(null);
  const [coxRunning, setCoxRunning] = useState<boolean>(false);
  const [coxError, setCoxError] = useState<string | null>(null);
  const toggleCoxCovar = (v: string) =>
    setCoxCovars(prev => (prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]));

  React.useEffect(() => {
    if (numericVariables.length > 1) {
      if (!timeVar || !numericVariables.includes(timeVar)) {
        setTimeVar(numericVariables.find(v => v === 'exper') || numericVariables[0] || '');
      }
      if (!eventVar || !numericVariables.includes(eventVar)) {
        setEventVar(numericVariables.find(v => v === 'employment' || v === 'training') || numericVariables[1] || '');
      }
    }
    // Prune any Cox PH covariates that no longer exist in the active dataset
    // (e.g. after switching datasets) - otherwise stale variable names
    // silently survive with no checkbox to un-select them, since the picker
    // only lists the current dataset's columns.
    setCoxCovars(prev => prev.filter(v => numericVariables.includes(v)));
  }, [numericVariables]);

  // Clear stale results whenever the active dataset changes, so a previous
  // dataset's survival curves/Cox estimates never linger on screen looking
  // current. Also reset activeTab back to 'selection' - the tab switcher
  // itself only renders when `results || coxResults` is truthy, so clearing
  // both while activeTab was still 'curves'/'table'/'cox' would leave the
  // page blank with no controls and no way back short of a reload.
  const activeDatasetKey = activeDataset?.name ?? null;
  React.useEffect(() => {
    setResults(null);
    setCoxResults(null);
    setSurvivalError(null);
    setCoxError(null);
    setActiveTab('selection');
  }, [activeDatasetKey]);

  const handleRunSurvival = () => {
    if (!activeDataset || !timeVar || !eventVar) return;

    // The Kaplan-Meier step function only counts a row as an event when its
    // indicator is exactly 1 (see calculateKM below) - any other non-zero
    // value (2, 3, ...) is silently folded into "censored" rather than
    // flagged, which would quietly misrepresent the survival curve.
    const eventValues = Array.from(new Set(
      (activeDataset.data || []).map(row => parseInt(row[eventVar])).filter(v => !isNaN(v))
    ));
    const isBinary = eventValues.every(v => v === 0 || v === 1);
    if (!isBinary) {
      setSurvivalError(`Event Indicator "${eventVar}" must be binary (0 or 1). It has values: ${eventValues.slice(0, 6).join(', ')}${eventValues.length > 6 ? '...' : ''}. Kaplan-Meier only recognizes exactly 1 as "event occurred" - any other value would be silently treated as censored.`);
      return;
    }
    setSurvivalError(null);
    setIsRunning(true);

    setTimeout(() => {
      try {
        if (groupVar === 'None') {
          const { kmPoints, plotPoints } = calculateKM(activeDataset.data, timeVar, eventVar);
          const medianSurvival = kmPoints.find(pt => pt.survival <= 0.5)?.time || "N/A";

          setResults({
            type: 'single',
            timeVar,
            eventVar,
            medianSurvival,
            kmPoints: kmPoints.slice(0, 30), // Limit table display
            plotData: plotPoints
          });
        } 
        else {
          // Split by group variable (binary splits)
          const groupVals = Array.from(new Set(activeDataset.data.map(row => row[groupVar])));
          if (groupVals.length > 5) {
            throw new Error("Grouping variable has too many categories. Please select a binary indicator.");
          }

          const curves: Record<string, any[]> = {};
          const medians: Record<string, any> = {};

          groupVals.forEach(val => {
            const groupData = activeDataset.data.filter(row => row[groupVar] === val);
            const { kmPoints, plotPoints } = calculateKM(groupData, timeVar, eventVar);
            curves[String(val)] = plotPoints;
            medians[String(val)] = kmPoints.find(pt => pt.survival <= 0.5)?.time || "N/A";
          });

          // Align plotting series for Recharts
          // Combine time keys
          const allTimes = Array.from(new Set(
            Object.values(curves).flatMap(arr => arr.map(pt => pt.time))
          )).sort((a, b) => a - b);

          const plotData = allTimes.map(t => {
            const point: any = { time: t };
            groupVals.forEach(val => {
              // Find closest survival at or before t
              const valCurves = curves[String(val)] || [];
              const matches = valCurves.filter(pt => pt.time <= t);
              const lastMatch = matches[matches.length - 1];
              point[`survival_group_${val}`] = lastMatch ? lastMatch.survival : 1.0;
            });
            return point;
          });

          setResults({
            type: 'grouped',
            timeVar,
            eventVar,
            groupVar,
            groups: groupVals.map(v => String(v)),
            medians,
            plotData
          });
        }

        setActiveTab('curves');
      } catch (err: any) {
        alert(err.message || "An error occurred during Survival Kaplan-Meier estimation.");
      } finally {
        setIsRunning(false);
      }
    }, 600);
  };

  const handleRunCox = async () => {
    if (!activeDataset || !timeVar || !eventVar || coxCovars.length === 0) return;

    // Cox needs a binary event indicator (1 = event, 0 = censored), same as KM.
    const eventValues = Array.from(new Set(
      (activeDataset.data || []).map(row => parseInt(row[eventVar])).filter(v => !isNaN(v))
    ));
    if (!eventValues.every(v => v === 0 || v === 1)) {
      setCoxError(`Event Indicator "${eventVar}" must be binary (0 = censored, 1 = event). Found: ${eventValues.slice(0, 6).join(', ')}.`);
      return;
    }

    // Keep only rows where duration, event and every covariate are finite numbers.
    const cols = [timeVar, eventVar, ...coxCovars];
    const clean = (activeDataset.data || []).filter(row =>
      cols.every(c => row[c] !== undefined && row[c] !== null && !isNaN(parseFloat(row[c])))
    );
    if (clean.length < coxCovars.length + 2) {
      setCoxError(`Not enough complete observations (${clean.length}) for ${coxCovars.length} covariate(s).`);
      return;
    }

    setCoxError(null);
    setCoxRunning(true);
    try {
      const res = await runCoxPH({
        time: clean.map(r => parseFloat(r[timeVar])),
        event: clean.map(r => parseInt(r[eventVar])),
        covariates: clean.map(r => coxCovars.map(c => parseFloat(r[c]))),
        covarNames: coxCovars,
      });
      setCoxResults(res);
      setActiveTab('cox');
      onRunComplete?.(res, `Cox PH: ${timeVar} ~ ${coxCovars.join(' + ')} (event: ${eventVar})`);
    } catch (err: any) {
      setCoxError(err?.message || 'Cox estimation failed. Ensure the Python backend is running.');
    } finally {
      setCoxRunning(false);
    }
  };

  return (
    <div id="survival-analysis-lab" className="max-w-5xl mx-auto px-4 py-8 space-y-8 animate-in fade-in duration-700">
      <ModuleIntroCard 
        title="Survival Analysis Lab"
        description="Model the duration until events occur (time-to-event analysis). Calculate exact Kaplan-Meier survival curves and track attrition rates, adjusting dynamically for censored observations."
        useWhen="You are analyzing spells, such as duration of unemployment, time until college completion, or survival rates under clinical treatments."
        requires={["A continuous numeric duration variable (Time)", "A binary event censor variable (1 = Event occurred, 0 = Censored)", "Subjects under observation over continuous intervals"]}
        youWillGet={["Kaplan-Meier survival probability steps", "Median survival time estimators", "Multi-group comparative survival plots"]}
        pitfalls={["Disregarding censoring leading to survival underestimation", "Selecting non-time variables as durations", "Small sample sizes at high time horizons inflating survival variance"]}
        example="S(t) = ∏ [1 - d_i / n_i]"
      />

      {!activeDataset ? (
        <div className="p-12 text-center bg-white border border-stone-200 rounded-2xl shadow-sm space-y-4 max-w-xl mx-auto">
          <Heart className="w-12 h-12 text-indigo-500 mx-auto animate-pulse" />
          <h3 className="text-lg font-serif font-bold text-stone-900">Active Dataset Required</h3>
          <p className="text-sm text-stone-500 max-w-md mx-auto">
            Please load an active dataset from the Data module or click below to automatically load the Master Econometrics sample panel.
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
          {(results || coxResults) && (
            <div className="flex bg-stone-100 p-1 rounded-xl w-full sm:w-fit mx-auto overflow-x-auto custom-scrollbar">
              {[
                { id: 'selection', label: '1. Duration Parameters', icon: Binary },
                { id: 'curves', label: '2. Kaplan-Meier Curves', icon: LineChart },
                { id: 'table', label: '3. Attrition Life Table', icon: LayoutGrid },
                ...(coxResults ? [{ id: 'cox', label: '4. Cox Hazard Model', icon: BrainCircuit }] : []),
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

          {activeTab === 'selection' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              {/* Form card */}
              <div className="lg:col-span-4 space-y-6">
                <div className="bg-white border border-stone-200 rounded-2xl p-6 shadow-sm space-y-6">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-400 font-mono">Survival Settings</h3>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-stone-700">Duration Variable (t)</label>
                    <select
                      value={timeVar}
                      onChange={(e) => setTimeVar(e.target.value)}
                      className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-xs text-stone-800 font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      {numericVariables.map(v => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-stone-700">Event Indicator (d)</label>
                    <p className="text-[10px] text-stone-400">1 = Event (unemployed to employed), 0 = Censored (stayed unemployed).</p>
                    <select
                      value={eventVar}
                      onChange={(e) => setEventVar(e.target.value)}
                      className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-xs text-stone-800 font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      {numericVariables.filter(v => v !== timeVar).map(v => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-stone-700">Stratifying Variable (Optional)</label>
                    <select
                      value={groupVar}
                      onChange={(e) => setGroupVar(e.target.value)}
                      className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-xs text-stone-800 font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      <option value="None">None (Single Curve)</option>
                      {numericVariables.filter(v => v !== timeVar && v !== eventVar).map(v => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                  </div>

                  <button
                    onClick={handleRunSurvival}
                    disabled={isRunning || !timeVar || !eventVar}
                    className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold font-mono tracking-wider uppercase transition shadow-sm disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isRunning ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Calculating survival...
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" /> Plot Kaplan-Meier
                      </>
                    )}
                  </button>
                  {survivalError && (
                    <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg p-3 leading-relaxed">
                      {survivalError}
                    </p>
                  )}
                </div>

                {/* Cox Proportional Hazards settings */}
                <div className="bg-white border border-stone-200 rounded-2xl p-6 shadow-sm space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-400 font-mono">Cox Proportional Hazards</h3>
                  <p className="text-[10px] text-stone-400 leading-relaxed">
                    Estimate how covariates shift the hazard rate, using the same Duration (t) and Event (d) above. Runs on the Python (lifelines) engine.
                  </p>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-stone-700">Covariates (X)</label>
                    <div className="max-h-44 overflow-y-auto custom-scrollbar border border-stone-100 rounded-xl p-2 space-y-1">
                      {numericVariables.filter(v => v !== timeVar && v !== eventVar).map(v => {
                        const on = coxCovars.includes(v);
                        return (
                          <button
                            key={v}
                            type="button"
                            onClick={() => toggleCoxCovar(v)}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[11px] font-medium transition ${on ? 'bg-indigo-600 text-white' : 'bg-stone-50 text-stone-600 hover:bg-stone-100'}`}
                          >
                            <span className="font-mono">{v}</span>
                            <span className={`w-2 h-2 rounded-full ${on ? 'bg-white' : 'bg-stone-300'}`} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <button
                    onClick={handleRunCox}
                    disabled={coxRunning || !timeVar || !eventVar || coxCovars.length === 0}
                    className="w-full py-3 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-bold font-mono tracking-wider uppercase transition shadow-sm disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {coxRunning ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Fitting Cox model...
                      </>
                    ) : (
                      <>
                        <BrainCircuit className="w-3.5 h-3.5" /> Fit Cox Model
                      </>
                    )}
                  </button>
                  {coxError && (
                    <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg p-3 leading-relaxed">
                      {coxError}
                    </p>
                  )}
                </div>
              </div>

              {/* Informative description */}
              <div className="lg:col-span-8 space-y-6">
                <div className="bg-white border border-stone-200 rounded-2xl p-8 shadow-sm space-y-6">
                  <h4 className="text-lg font-serif font-bold text-stone-900">Understanding Kaplan-Meier Survival Analysis</h4>
                  <p className="text-xs text-stone-600 leading-relaxed font-serif">
                    Unemployment spell and clinical study timelines present a unique econometric challenge: some individuals remain in the state until the very end of the research study. This is called **right-censoring**. 
                  </p>
                  <p className="text-xs text-stone-600 leading-relaxed font-serif">
                    If we exclude censored cases, we introduce selection bias. If we treat them as if the event occurred immediately, we underestimate duration. The **Kaplan-Meier product-limit estimator** adjusts at each event step by scaling survival probabilities by the *number of individuals at risk* just before that moment.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'curves' && results && (
            <div className="bg-white border border-stone-200 rounded-2xl p-8 shadow-sm space-y-8">
              <div className="border-b border-stone-100 pb-4">
                <h4 className="text-lg font-serif font-bold text-stone-900">Kaplan-Meier Survival Probability Steps</h4>
                <p className="text-xs text-stone-500 font-mono mt-1">
                  Time Variable: {results.timeVar} | Event Indicator: {results.eventVar} 
                  {results.groupVar && ` | Stratified by: ${results.groupVar}`}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                <div className="md:col-span-3 bg-stone-50/50 border border-stone-100 p-4 rounded-xl">
                  <h5 className="text-xs font-bold font-mono uppercase text-stone-400 mb-4 text-center">Survival Step Curve [S(t)]</h5>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <RecLineChart data={results.plotData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis dataKey="time" stroke="#888" label={{ value: 'Duration (t)', position: 'insideBottom', offset: -5, fontSize: 10, fill: '#666' }} style={{ fontSize: 10, fontFamily: 'monospace' }} />
                        <YAxis domain={[0, 1]} stroke="#888" label={{ value: 'S(t)', angle: -90, position: 'insideLeft', fontSize: 10, fill: '#666' }} style={{ fontSize: 10, fontFamily: 'monospace' }} />
                        <Tooltip contentStyle={{ fontSize: 11, fontFamily: 'monospace' }} />
                        <Legend wrapperStyle={{ fontSize: 10 }} />
                        
                        {results.type === 'single' ? (
                          <Line type="step" dataKey="survival" name="Overall Survival Probability S(t)" stroke="#4f46e5" strokeWidth={2.5} dot={false} />
                        ) : (
                          results.groups.map((grp: string, idx: number) => {
                            const colors = ['#4f46e5', '#06b6d4', '#e11d48', '#10b981'];
                            return (
                              <Line 
                                key={grp}
                                type="step" 
                                dataKey={`survival_group_${grp}`} 
                                name={`Group: ${results.groupVar} = ${grp}`} 
                                stroke={colors[idx % colors.length]} 
                                strokeWidth={2.5} 
                                dot={false} 
                              />
                            );
                          })
                        )}
                      </RecLineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="space-y-4">
                  <h5 className="text-xs font-bold font-mono uppercase text-stone-400">Median Survival Threshold</h5>
                  {results.type === 'single' ? (
                    <div className="bg-stone-50 border border-stone-100 p-4 rounded-xl text-center space-y-1">
                      <span className="text-[10px] font-mono font-bold uppercase text-stone-400 block">Overall Median Duration</span>
                      <span className="text-xl font-mono font-bold text-stone-800">{results.medianSurvival}</span>
                      <span className="text-[10px] text-stone-400 block font-serif">(Time where S(t) drops ≤ 0.5)</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {results.groups.map((grp: string) => (
                        <div key={grp} className="bg-stone-50 border border-stone-100 p-3 rounded-xl flex justify-between items-center">
                          <span className="text-[10px] font-mono font-bold uppercase text-stone-500 truncate">{results.groupVar} = {grp}</span>
                          <span className="text-sm font-mono font-bold text-stone-800">{results.medians[grp]}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-4 text-[11px] text-stone-600 font-serif leading-relaxed italic">
                    Median survival denotes the duration at which exactly 50% of the sample has exited the initial spell. A larger value represents longer average duration in the state.
                  </div>
                </div>
              </div>
              <CodeExportPanel title="Kaplan–Meier Replication Code" code={kmCode} spec={createCanonicalAnalysisSpec({ module: 'survival-analysis', family: 'kaplan-meier', estimator: 'kaplan_meier', outcome: timeVar, predictors: [eventVar, ...(groupVar !== 'None' ? [groupVar] : [])], datasetPath: survivalFile, options: { timeVar, eventVar, groupVar } })} />
            </div>
          )}

          {activeTab === 'table' && results && (
            <div className="bg-white border border-stone-200 rounded-2xl p-8 shadow-sm space-y-6">
              <h4 className="text-lg font-serif font-bold text-stone-900">Life Attrition Table Output</h4>
              
              {results.type === 'single' ? (
                <div className="overflow-x-auto border border-stone-100 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="bg-stone-50 text-stone-500 uppercase text-[10px] border-b border-stone-100">
                        <th className="p-3 font-bold">Event Time (t)</th>
                        <th className="p-3 font-bold text-right">Subjects At Risk (n)</th>
                        <th className="p-3 font-bold text-right">Events Observed (d)</th>
                        <th className="p-3 font-bold text-right">Survival Probability [S(t)]</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-50">
                      {results.kmPoints.map((row: any) => (
                        <tr key={row.time} className="hover:bg-stone-50">
                          <td className="p-3 font-bold text-stone-900">{row.time}</td>
                          <td className="p-3 text-right text-stone-600">{row.atRisk}</td>
                          <td className="p-3 text-right text-rose-600 font-bold">{row.events}</td>
                          <td className="p-3 text-right text-indigo-700 font-bold">{(row.survival * 100).toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="bg-stone-50 p-6 rounded-xl border border-stone-100 text-center text-xs text-stone-500 font-serif">
                   लाइफ table is only detailed in single curve mode. Switch your stratifying variable to "None" to output detailed survival tables.
                </div>
              )}
            </div>
          )}

          {activeTab === 'cox' && coxResults && (
            <div className="bg-white border border-stone-200 rounded-2xl p-8 shadow-sm space-y-6">
              <div className="border-b border-stone-100 pb-4">
                <h4 className="text-lg font-serif font-bold text-stone-900">Cox Proportional Hazards Model</h4>
                <p className="text-xs text-stone-500 font-mono mt-1">
                  Duration: {timeVar} | Event: {eventVar} | Covariates: {coxCovars.join(', ')}
                </p>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: 'Observations (n)', value: coxResults.n },
                  { label: 'Events', value: coxResults.nEvents },
                  { label: 'Concordance', value: typeof coxResults.concordanceIndex === 'number' ? coxResults.concordanceIndex.toFixed(3) : '—' },
                  { label: 'Log-Likelihood', value: typeof coxResults.logLikelihood === 'number' ? coxResults.logLikelihood.toFixed(2) : '—' },
                ].map(stat => (
                  <div key={stat.label} className="bg-stone-50 border border-stone-100 rounded-xl p-4 text-center">
                    <span className="text-[10px] font-mono font-bold uppercase text-stone-400 block">{stat.label}</span>
                    <span className="text-lg font-mono font-bold text-stone-800">{stat.value}</span>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto border border-stone-100 rounded-xl">
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead>
                    <tr className="bg-stone-50 text-stone-500 uppercase text-[10px] border-b border-stone-100">
                      <th className="p-3 font-bold">Covariate</th>
                      <th className="p-3 font-bold text-right">Coef (β)</th>
                      <th className="p-3 font-bold text-right">Hazard Ratio</th>
                      <th className="p-3 font-bold text-right">Std. Error</th>
                      <th className="p-3 font-bold text-right">p-value</th>
                      <th className="p-3 font-bold text-right">95% CI (HR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-50">
                    {(coxResults.coefficients || []).map((c: any) => (
                      <tr key={c.variable} className="hover:bg-stone-50">
                        <td className="p-3 font-bold text-stone-900">{c.variable}</td>
                        <td className="p-3 text-right text-stone-600">{typeof c.estimate === 'number' ? c.estimate.toFixed(4) : '—'}</td>
                        <td className="p-3 text-right text-indigo-700 font-bold">{typeof c.hazardRatio === 'number' ? c.hazardRatio.toFixed(4) : '—'}{c.stars}</td>
                        <td className="p-3 text-right text-stone-600">{typeof c.stdError === 'number' ? c.stdError.toFixed(4) : '—'}</td>
                        <td className="p-3 text-right text-stone-600">{typeof c.pValue === 'number' ? c.pValue.toFixed(4) : '—'}</td>
                        <td className="p-3 text-right text-stone-500">
                          {typeof c.confLow === 'number' && typeof c.confHigh === 'number' ? `[${c.confLow.toFixed(3)}, ${c.confHigh.toFixed(3)}]` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-4 text-[11px] text-stone-600 font-serif leading-relaxed">
                A hazard ratio above 1 means the covariate raises the instantaneous risk of the event (shorter survival); below 1 means it lowers the risk (longer survival). Significance markers: * p&lt;0.1, ** p&lt;0.05, *** p&lt;0.01.
              </div>
              <CodeExportPanel title="Cox Proportional Hazards Replication Code" code={coxCode} spec={createCanonicalAnalysisSpec({ module: 'survival-analysis', family: 'cox', estimator: 'survival_cox', outcome: timeVar, predictors: [eventVar, ...coxCovars], datasetPath: survivalFile, options: { timeVar, eventVar, covariates: coxCovars } })} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
