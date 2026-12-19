import React, { useState } from 'react';
import { Terminal, Copy, Check, FileDown, BookOpen } from 'lucide-react';
import { ModelHistoryItem } from '../../types';
import { ReplicationCodeAgent } from '../shared/ReplicationCodeAgent';
import { createCanonicalAnalysisSpec } from '../../lib/replication/analysisSpec';
import { generateOlsReplicationCode } from '../../lib/replication/olsCodegen';
import { generateQuantileReplicationCode } from '../../lib/replication/quantileCodegen';
import { generatePanelReplicationCode } from '../../lib/replication/panelCodegen';
import { generateArimaReplicationCode } from '../../lib/replication/arimaCodegen';
import { generateAdvancedTimeSeriesCode } from '../../lib/replication/advancedTimeSeriesCodegen';
import { generateLimitedCountReplicationCode } from '../../lib/replication/limitedCountCodegen';
import { generateCausalReplicationCode } from '../../lib/replication/causalCodegen';
import { generateStatModuleReplicationCode } from '../../lib/replication/statModulesCodegen';

interface ReplicationCodeTabProps {
  activeRun: ModelHistoryItem | null;
}

export const ReplicationCodeTab: React.FC<ReplicationCodeTabProps> = ({ activeRun }) => {
  const [lang, setLang] = useState<'stata' | 'r' | 'python'>('stata');
  const [copied, setCopied] = useState(false);

  if (!activeRun) {
    return (
      <div className="flex flex-col items-center justify-center p-6 sm:p-8 text-center bg-slate-50 border border-dashed border-slate-200 rounded-xl space-y-3">
        <Terminal className="w-8 h-8 text-slate-300" />
        <p className="text-xs font-serif italic text-slate-500">
          No model execution found in history to extract replication files.
        </p>
      </div>
    );
  }

  // Extract variables and options from activeRun
  const parseSpecification = (item: ModelHistoryItem) => {
    let yVar = 'y';
    let xVars: string[] = [];
    let modelType: 'ols' | 'quantile' | 'fe' | 'arima' | 'unit_root' | 'cointegration' | 'johansen' | 'var' | 'garch' | 'causal' | 'matching' | 'ridge' | 'lasso' | 'elasticnet' | 'kaplan_meier' | 'survival_cox' | 'pca' | 'jarque_bera' | 'durbin_watson' | 'ramsey_reset' | 'anova' | 'two_way_anova' | 'chi_square' | 'limited' | 'poisson' | 'negbin' | 'heckman' = 'ols';
    let options: any = {};

    const spec = item.specification || '';
    const moduleLower = (item.module ?? '').toLowerCase();

    if (moduleLower === 'ols') {
      const match = spec.match(/^(.+?)\s*~\s*(.+?)\s*\((OLS|Quantile:\s*([\d.]+))\)/i);
      if (match) {
        yVar = (match[1] ?? '').trim();
        xVars = (match[2] ?? '').split('+').map(x => x.trim()).filter(x => x && x !== 'Intercept');
        if (match[4]) {
          // Quantile regression run inside the OLS tab -- previously this
          // branch always hardcoded modelType = 'ols', so quantile runs
          // silently got OLS (lm()) replication code, with only the stale
          // "(Quantile: 0.5)" text in the header comment giving away the
          // mismatch. Route these to a dedicated quantreg/rq() branch.
          modelType = 'quantile';
          options.tau = parseFloat(match[4]);
        } else {
          modelType = 'ols';
        }
      } else {
        modelType = 'ols';
        const parts = spec.split('~');
        if (parts.length === 2) {
          yVar = (parts[0] ?? '').trim();
          const rhs = (parts[1] ?? '').split('(')[0] ?? '';
          xVars = rhs.split('+').map(x => x.trim()).filter(Boolean);
        }
      }
      if (item.results) {
        options.robust = !!item.results.robust || !!item.results.isRobust;
        options.cluster = item.results.clusterVar;
        options.seType = item.results.robustType || item.results.seType;
        options.quantileSe = item.results.quantileSe;
        options.bootstrapReps = item.results.bootstrapReps;
        options.seed = item.results.seed;
        options.missingCodes = item.results.missingCodes;
      }
    } else if (moduleLower === 'fe') {
      modelType = 'fe';
      const isRE = spec.toUpperCase().startsWith('RE');
      const isPooled = spec.toUpperCase().startsWith('POOLED');
      options.panelType = isRE ? 're' : (isPooled ? 'pooled' : 'fe');
      if (isRE) {
        options.includeHausman = true;
      }

      const match = spec.match(/^[A-Z]+\s+Model:\s*(.+?)\s*~\s*(.+?)\s*\((Entity:\s*([^,)]+),\s*Time:\s*([^,)]+)(?:,\s*Clustered SE by\s*([^)]+))?)\)/i);
      if (match) {
        yVar = (match[1] ?? '').trim();
        xVars = (match[2] ?? '').split('+').map(x => x.trim()).filter(Boolean);
        options.entity = (match[4] ?? '').trim();
        options.time = (match[5] ?? '').trim();
        if (match[6]) {
          options.cluster = match[6].trim();
        }
      } else {
        const parts = spec.split('~');
        if (parts.length === 2) {
          const lhs = (parts[0] ?? '').replace(/^[A-Z]+\s+Model:\s*/i, '').trim();
          yVar = lhs;
          const rhs = (parts[1] ?? '').split('(')[0] ?? '';
          xVars = rhs.split('+').map(x => x.trim()).filter(Boolean);
        }
        if (item.results) {
          options.entity = item.results.entityId || 'id';
          options.time = item.results.timeVar || 'year';
        }
      }
      if (item.results) {
        options.robust = !!item.results.robust || !!item.results.isRobust;
        options.cluster = options.cluster || item.results.clusterVar;
        options.seType = item.results.robustType || item.results.seType;
        options.missingCodes = item.results.missingCodes;
        if (item.results.timeEffects !== undefined) {
          options.timeEffects = !!item.results.timeEffects;
        }
        if (item.results.includeHausman !== undefined) {
          options.includeHausman = !!item.results.includeHausman;
        }
      }
      if (!options.entity || options.entity === 'N/A') options.entity = 'id';
      if (!options.time || options.time === 'N/A') options.time = 'year';
    } else if (moduleLower === 'arima') {
      modelType = 'arima';
      options.specText = spec;
      // spec: "ARIMA(1,1,1) on GDP | Horizon: 12"
      const match = spec.match(/on\s+(.+?)\s*\|/i);
      if (match) {
        yVar = (match[1] ?? '').trim();
      } else {
        const fallbackMatch = spec.match(/on\s+(.+)$/i);
        yVar = fallbackMatch && fallbackMatch[1] ? fallbackMatch[1].trim() : 'series';
      }
      const orderMatch = spec.match(/ARIMA\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
      if (orderMatch) {
        options.orders = [
          parseInt(orderMatch[1] ?? '1', 10),
          parseInt(orderMatch[2] ?? '1', 10),
          parseInt(orderMatch[3] ?? '1', 10),
        ];
      }
      const horizonMatch = spec.match(/Horizon:\s*(\d+)/i);
      if (horizonMatch) {
        options.horizon = parseInt(horizonMatch[1] ?? '12', 10);
      }
      if (item.results) {
        if (Array.isArray(item.results.orders) && item.results.orders.length === 3) {
          options.orders = item.results.orders;
        }
        if (typeof item.results.horizon === 'number') {
          options.horizon = item.results.horizon;
        }
        if (item.results.timeVar || item.results.timeId) {
          options.timeId = item.results.timeVar || item.results.timeId;
        }
        if (item.results.includeConstant !== undefined) {
          options.includeConstant = !!item.results.includeConstant;
        }
        if (item.results.includeDrift !== undefined) {
          options.includeDrift = !!item.results.includeDrift;
        }
        if (typeof item.results.confidenceLevel === 'number') {
          options.confidenceLevel = item.results.confidenceLevel;
        }
        if (item.results.missingCodes !== undefined) {
          options.missingCodes = item.results.missingCodes;
        }
      }
    } else if (moduleLower === 'adv-timeseries' || moduleLower === 'advanced_timeseries' || moduleLower === 'advanced-time-series') {
      const res = item.results || {};
      const rawType = String(res.tsType || res.type || '').trim().toLowerCase();
      let resolvedSub: 'unit_root' | 'cointegration' | 'johansen' | 'var' | 'garch' = 'var';
      if (rawType === 'johansen' || rawType === 'cointegration' || rawType === 'garch' || rawType === 'unit_root') {
        resolvedSub = rawType;
      } else if (rawType === 'var') {
        resolvedSub = 'var';
      } else if (/johansen/i.test(spec)) {
        resolvedSub = 'johansen';
      } else if (/engle|coint/i.test(spec)) {
        resolvedSub = 'cointegration';
      } else if (/garch/i.test(spec)) {
        resolvedSub = 'garch';
      } else if (/unit.?root|adf|kpss|phillips/i.test(spec)) {
        resolvedSub = 'unit_root';
      }

      modelType = resolvedSub;
      if (res.timeId || res.timeVar) {
        options.timeId = res.timeId || res.timeVar;
      }
      if (res.missingCodes !== undefined) {
        options.missingCodes = res.missingCodes;
      }

      if (resolvedSub === 'garch') {
        const garchMatch = spec.match(/GARCH\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)\s*(?:on|:)?\s*(.+)$/i);
        yVar = String(res.variable || res.varY1 || (garchMatch?.[3] ?? '')).trim() || 'y';
        xVars = [];
        options.garchOrder = Array.isArray(res.garchOrder) && res.garchOrder.length === 2
          ? res.garchOrder
          : garchMatch
            ? [parseInt(garchMatch[1] ?? '1', 10), parseInt(garchMatch[2] ?? '1', 10)]
            : [1, 1];
        options.meanModel = res.meanModel || 'constant';
        options.distribution = res.distribution || 'normal';
      } else if (resolvedSub === 'unit_root') {
        const urMatch = spec.match(/(ADF|KPSS|PP|PHILLIPS)\s+(?:on|:)?\s*(.+)$/i);
        yVar = String(res.variable || res.selectedVar || (urMatch?.[2] ?? '')).trim() || 'y';
        xVars = [];
        const rawUrTest = String(res.testType || urMatch?.[1] || 'adf').toLowerCase();
        options.testType = rawUrTest === 'kpss' ? 'kpss' : (rawUrTest === 'pp' || rawUrTest === 'phillips') ? 'pp' : 'adf';
        options.lags = typeof res.lags === 'number' ? res.lags : 1;
        options.trend = res.trend || 'constant';
      } else if (resolvedSub === 'johansen') {
        const listFromRes = Array.isArray(res.seriesVars)
          ? res.seriesVars
          : Array.isArray(res.cointVars)
            ? res.cointVars
            : [];
        const parsedList = spec.split(/[:|]/).pop()?.split(',').map(s => s.trim()).filter(Boolean) || [];
        const series = (listFromRes.length >= 2 ? listFromRes : parsedList.length >= 2 ? parsedList : ['y1', 'y2']).map(String);
        yVar = series[0]!;
        xVars = series.slice(1);
        options.seriesVars = series;
        options.lags = typeof res.lags === 'number'
          ? res.lags
          : typeof res.kArDiff === 'number'
            ? res.kArDiff + 1
            : 2;
        options.trend = res.trend || (res.detOrder === -1 ? 'none' : res.detOrder === 1 ? 'trend' : 'constant');
      } else if (resolvedSub === 'cointegration') {
        const listFromRes = Array.isArray(res.seriesVars)
          ? res.seriesVars
          : Array.isArray(res.cointVars)
            ? res.cointVars
            : [];
        const parsedList = spec.split(/[:|]/).pop()?.split(',').map(s => s.trim()).filter(Boolean) || [];
        const series = (listFromRes.length >= 2 ? listFromRes : parsedList.length >= 2 ? parsedList : ['y', 'x1']).map(String);
        yVar = String(res.outcome || series[0]!);
        xVars = Array.isArray(res.predictors) && res.predictors.length > 0
          ? res.predictors.map(String)
          : series.slice(1);
        options.seriesVars = [yVar, ...xVars];
        options.lags = typeof res.lags === 'number' ? res.lags : 1;
        options.trend = res.trend || 'constant';
      } else {
        const listFromRes = Array.isArray(res.seriesVars)
          ? res.seriesVars
          : [res.varY1, res.varY2].filter(Boolean);
        const varMatch = spec.match(/VAR\(\s*(\d+)\s*\)\s*(?:on|:)?\s*(.+)$/i);
        const parsedList = (varMatch?.[2] ?? '').split(/[,+]/).map(s => s.trim()).filter(Boolean);
        const series = (listFromRes.length >= 2 ? listFromRes : parsedList.length >= 2 ? parsedList : ['y1', 'y2']).map(String);
        yVar = series[0]!;
        xVars = series.slice(1);
        options.seriesVars = series;
        options.lags = typeof res.lagOrder === 'number'
          ? res.lagOrder
          : typeof res.lags === 'number'
            ? res.lags
            : varMatch
              ? parseInt(varMatch[1] ?? '1', 10)
              : 1;
        options.trend = res.trend || 'constant';
        if (res.includeGranger !== undefined) options.includeGranger = !!res.includeGranger;
        if (typeof res.irfHorizon === 'number') options.irfHorizon = res.irfHorizon;
      }
    } else if (moduleLower === 'stat-tests' && ['stationarity', 'kpss', 'phillips'].includes(String(item.results?.testType || '').toLowerCase())) {
      modelType = 'unit_root';
      const rawType = String(item.results?.testType || 'stationarity').toLowerCase();
      yVar = String(item.results?.selectedVar || 'y').trim() || 'y';
      xVars = [];
      options.testType = rawType === 'kpss' ? 'kpss' : rawType === 'phillips' ? 'pp' : 'adf';
      options.lags = typeof item.results?.lags === 'number' ? item.results.lags : 1;
      options.trend = item.results?.trend || 'constant';
    } else if (moduleLower === 'stat-tests') {
      const res = item.results || {};
      const rawType = String(res.testType || '').toLowerCase();
      if (rawType === 'normality' || /jarque/i.test(spec)) {
        modelType = 'jarque_bera';
        yVar = String(res.selectedVar || res.variable || 'y').trim();
        xVars = [];
      } else if (rawType === 'autocorrelation' || /durbin/i.test(spec)) {
        modelType = 'durbin_watson';
        yVar = String(res.selectedVar || res.variable || 'y').trim();
        xVars = res.selectedVarX ? [String(res.selectedVarX)] : [];
      } else if (rawType === 'specification' || /reset/i.test(spec)) {
        modelType = 'ramsey_reset';
        yVar = String(res.selectedVar || res.variable || 'y').trim();
        xVars = res.selectedVarX ? [String(res.selectedVarX)] : ['x'];
      } else if (/two-way anova/i.test(spec) || res.factorA) {
        modelType = 'two_way_anova';
        yVar = String(res.outcome || spec.split(/\s+by\s+/i)[0] || 'y').trim();
        options.factorA = String(res.factorA || 'factor_a').trim();
        options.factorB = String(res.factorB || 'factor_b').trim();
        xVars = [options.factorA, options.factorB];
      } else if (/one-way anova/i.test(spec) || res.factor) {
        modelType = 'anova';
        yVar = String(res.outcome || spec.split(/\s+by\s+/i)[0] || 'y').trim();
        options.factor = String(res.factor || 'group').trim();
        xVars = [options.factor];
      } else if (/chi-square/i.test(spec) || res.rowVariable) {
        modelType = 'chi_square';
        options.rowVariable = String(res.rowVariable || 'row_var').trim();
        options.columnVariable = String(res.columnVariable || 'col_var').trim();
        yVar = options.rowVariable;
        xVars = [options.columnVariable];
      } else {
        options.unsupportedModuleType = `stat-test: ${rawType || spec}`;
      }
    } else if (moduleLower === 'regularization') {
      const res = item.results || {};
      const m = String(res.method || spec || '').toLowerCase();
      modelType = m.includes('elastic') ? 'elasticnet' : m.includes('lasso') ? 'lasso' : 'ridge';
      yVar = String(res.depVar || 'y').trim();
      xVars = Array.isArray(res.indepVars) ? res.indepVars.map(String) : [];
      options.lambda = typeof res.lambda === 'number' ? res.lambda : 0.1;
      options.alpha = typeof res.alpha === 'number' ? res.alpha : (modelType === 'ridge' ? 0 : modelType === 'lasso' ? 1 : 0.5);
    } else if (moduleLower === 'survival' || moduleLower === 'survival-analysis') {
      const res = item.results || {};
      if (res.type === 'single' || res.type === 'grouped' || /kaplan/i.test(spec)) {
        modelType = 'kaplan_meier';
        options.timeVar = String(res.timeVar || 'time').trim();
        options.eventVar = String(res.eventVar || 'event').trim();
        if (res.groupVar && res.groupVar !== 'None') options.groupVar = String(res.groupVar);
        yVar = options.timeVar;
        xVars = [options.eventVar];
      } else {
        modelType = 'survival_cox';
        options.timeVar = String(res.timeVar || 'time').trim();
        options.eventVar = String(res.eventVar || 'event').trim();
        options.covariates = Array.isArray(res.covariates) ? res.covariates.map(String) : [];
        yVar = options.timeVar;
        xVars = [options.eventVar, ...options.covariates];
      }
    } else if (moduleLower === 'factor' || moduleLower === 'factor-analysis' || moduleLower === 'pca') {
      modelType = 'pca';
      const vars = Array.isArray(item.results?.variables) ? item.results.variables.map(String) : [];
      options.variables = vars;
      yVar = vars[0] || 'x1';
      xVars = vars.slice(1);
    } else if (moduleLower === 'causal') {
      modelType = 'causal';
      const res = item.results || {};
      const rawCausal = String(res.causalType || '').trim().toLowerCase();
      const inferredCausal = rawCausal
        || (/staggered/i.test(spec) ? 'staggered_did'
          : /synthetic control/i.test(spec) ? 'synthetic_control'
            : /rdd|discontinuity|\brd\b/i.test(spec) ? 'rd'
              : /gmm|arellano|blundell/i.test(spec) ? 'gmm'
                : /2sls|\biv\b/i.test(spec) ? 'iv'
                  : /difference-in-differences|\bdid\b/i.test(spec) ? 'did'
                    : '');
      const causalType = inferredCausal === 'synth' ? 'synthetic_control' : inferredCausal;
      options.causalType = causalType;
      if (causalType === 'did') {
        yVar = res.didOutcome || 'y';
        xVars = Array.isArray(res.didControls) ? res.didControls : [];
        options.didTreatment = res.didTreatment || 'treated';
        options.didTime = res.didTime || 'post';
        options.didControls = xVars;
        options.cluster = res.didClusterVar;
        options.robust = !res.didClusterVar;
      } else if (causalType === 'iv') {
        yVar = res.ivOutcome || 'y';
        const endog = res.ivEndogenous || 'x';
        const ivControls = Array.isArray(res.ivControls) ? res.ivControls : [];
        xVars = [endog, ...ivControls];
        options.ivEndogenous = endog;
        options.ivControls = ivControls;
        options.ivInstrument = res.ivInstrument || 'z';
        options.instruments = res.ivInstrument ? [res.ivInstrument] : ['z'];
        const secondStage = res.secondStage || {};
        options.robust = !!secondStage.robust || !!secondStage.isRobust;
        options.cluster = secondStage.clusterVar;
      } else if (causalType === 'rd') {
        yVar = res.rdOutcome || 'y';
        xVars = [];
        options.rdRunning = res.rdRunning || 'r';
        options.rdTreatment = res.rdTreatment || 'treated';
        options.rdDesign = res.design === 'fuzzy' || /fuzzy/i.test(spec) ? 'fuzzy' : 'sharp';
        options.rdEngine = res.engine === 'python' || /rdrobust/i.test(spec) ? 'python' : 'browser';
        options.rdCutoff = res.rdCutoff ?? res.cutoff ?? 0;
        options.rdBandwidth = res.rdBandwidth ?? res.bandwidth ?? 1;
        options.rdPolynomial = res.rdPolynomial || 'linear';
      } else if (causalType === 'gmm') {
        yVar = res.gmmDep || 'y';
        xVars = Array.isArray(res.gmmInstruments) ? res.gmmInstruments : [];
        options.gmmType = res.gmmType === 'system' ? 'system' : 'difference';
        options.gmmEntity = res.gmmEntity || 'id';
        options.gmmTime = res.gmmTime || 'year';
      } else if (causalType === 'staggered_did') {
        yVar = res.sdidOutcome || 'y';
        xVars = [];
        options.sdidId = res.sdidId || 'id';
        options.sdidTime = res.sdidTime || 'year';
        options.sdidGroup = res.sdidGroup || 'g';
        options.sdidControlGroup = res.sdidControlGroup || res.controlGroup || 'nevertreated';
      } else if (causalType === 'synthetic_control') {
        yVar = res.scOutcomeVar || 'y';
        xVars = [];
        options.scUnitVar = res.scUnitVar || 'unit';
        options.scTimeVar = res.scTimeVar || 'year';
        options.scTreatedUnit = res.scTreatedUnit || 'Treated';
        options.controlUnits = Array.isArray(res.controlUnits) ? res.controlUnits : [];
        options.scPreStart = res.scPreStart ?? 2000;
        options.scPreEnd = res.scPreEnd ?? 2009;
        options.scPostEnd = res.scPostEnd ?? 2014;
      } else {
        options.unsupportedModuleType = `causal estimator: ${causalType || 'unspecified'}`;
      }
    } else if (moduleLower === 'treatment' || moduleLower === 'treatment-effects' || moduleLower === 'matching') {
      modelType = 'matching';
      const res = item.results || {};
      yVar = String(res.outcomeVar || 'y').trim();
      const covs = Array.isArray(res.covariates) ? res.covariates.map(String) : [];
      xVars = covs;
      options.treatment = String(res.treatVar || 'treated').trim();
      options.covariates = covs;
      options.method = 'nearest';
      options.replacement = true;
    } else if (moduleLower === 'limited') {
      modelType = 'limited';
      const orderedMatch = spec.match(/^Proportional-Odds Ordered Logit:\s*(.+?)\s*~\s*(.+)$/i);
      if (orderedMatch) {
        options.limitedType = 'ordered';
        yVar = String(item.results?.yVar || (orderedMatch[1] ?? '').trim());
        xVars = Array.isArray(item.results?.xVars)
          ? item.results.xVars
          : (orderedMatch[2] ?? '').split('+').map(x => x.trim()).filter(Boolean);
        if (Array.isArray(item.results?.categories)) {
          options.categories = item.results.categories;
        }
      } else {
        const match = spec.match(/^(LOGIT|PROBIT|TOBIT(?:\s+TYPE\s+I)?)(?:\s+Model)?(?:\s*\(([^)]*)\))?:\s*(.+?)\s*~\s*(.+)$/i);
        if (match) {
          options.limitedType = (match[1] ?? '').toLowerCase().startsWith('tobit') ? 'tobit' : (match[1] ?? '').toLowerCase();
          yVar = String(item.results?.yVar || (match[3] ?? '').trim());
          xVars = Array.isArray(item.results?.xVars)
            ? item.results.xVars
            : (match[4] ?? '').split('+').map(x => x.trim()).filter(Boolean);
          if (typeof item.results?.cutoff === 'number') {
            options.cutoff = item.results.cutoff;
          } else if (match[2]) {
            const cutoffMatch = match[2].match(/Censored at\s*(-?\d+(?:\.\d+)?)/i);
            if (cutoffMatch) options.cutoff = parseFloat(cutoffMatch[1]!);
          }
          if (item.results?.binaryMap) {
            options.binaryMap = item.results.binaryMap;
          }
        } else {
          options.unsupportedModuleType = `limited-dependent specification: ${spec}`;
        }
      }
    } else if (moduleLower === 'glm') {
      const res = item.results || {};
      const familyRaw = String(res.family || spec.split(':')[0] || '').trim().toLowerCase();
      const formulaPart = spec.includes(':') ? spec.split(':').slice(1).join(':') : spec;
      const parts = formulaPart.split('~');
      const parsedY = (parts[0] ?? '').trim() || 'y';
      const parsedX = (parts[1] ?? '').split('+').map(x => x.trim()).filter(Boolean);
      yVar = String(res.yVar || parsedY);
      xVars = Array.isArray(res.xVars) && res.xVars.length > 0 ? res.xVars.map(String) : parsedX;
      if (familyRaw.includes('neg') || familyRaw === 'nb') {
        modelType = 'negbin';
      } else if (familyRaw.includes('logit')) {
        modelType = 'limited';
        options.limitedType = 'logit';
      } else if (familyRaw.includes('probit')) {
        modelType = 'limited';
        options.limitedType = 'probit';
      } else {
        modelType = 'poisson';
      }
    } else if (moduleLower === 'heckman') {
      modelType = 'heckman';
      const res = item.results || {};
      const heckMatch = spec.match(/HECKMAN[^:]*:\s*(.+?)\s*~\s*(.+?)\s*\[Selection:\s*(.+?)\s*~\s*(.+?)\]/i);
      yVar = String(res.outcomeY || (heckMatch?.[1] ?? 'y')).trim();
      const parsedOutcomeX = (heckMatch?.[2] ?? '').split('+').map(x => x.trim()).filter(Boolean);
      xVars = Array.isArray(res.outcomeX) && res.outcomeX.length > 0
        ? res.outcomeX.map(String)
        : (parsedOutcomeX.length > 0 ? parsedOutcomeX : ['x1']);
      options.outcomeCovariates = xVars;
      options.selection = String(res.selectionS || (heckMatch?.[3] ?? 'selected')).trim();
      const parsedSelectionX = (heckMatch?.[4] ?? '').split('+').map(x => x.trim()).filter(Boolean);
      options.exclusions = Array.isArray(res.exclusionZ)
        ? res.exclusionZ.map(String)
        : parsedSelectionX.filter(v => !xVars.includes(v));
    } else if (moduleLower) {
      // Unrecognized module type -- don't silently mislabel it as OLS.
      console.warn(`ReplicationCodeTab: no export template for module "${item.module}".`);
      options.unsupportedModuleType = item.module;
      const parts = spec.split('~');
      if (parts.length === 2) {
        yVar = (parts[0] ?? '').trim();
        xVars = (parts[1] ?? '').split('+').map(x => x.trim()).filter(x => x && x !== 'Intercept');
      }
    }

    return { yVar, xVars, modelType, options };
  };

  const { yVar: parsedYVar, xVars: parsedXVars, modelType, options: parsedOptions } = parseSpecification(activeRun);
  const auditEstimator = modelType === 'limited'
    ? parsedOptions.limitedType || 'logit'
    : modelType === 'causal'
      ? parsedOptions.causalType || 'did'
      : modelType === 'fe'
        ? parsedOptions.panelType === 're'
          ? 'panel_re'
          : parsedOptions.panelType === 'pooled'
            ? 'pooled'
            : 'panel_fe'
        : modelType;
  const rawSpec = createCanonicalAnalysisSpec({
    module: String(activeRun.module || ''),
    family: modelType,
    estimator: auditEstimator,
    outcome: parsedYVar,
    predictors: parsedXVars,
    datasetPath: activeRun.filePath || 'dataset.csv',
    robust: modelType === 'quantile' ? undefined : parsedOptions.robust,
    correction: parsedOptions.seType,
    clusterVar: parsedOptions.cluster,
    options: parsedOptions,
  });
  const safeExportPath = rawSpec.dataset.format === 'csv' && rawSpec.dataset.path
    ? rawSpec.dataset.path
    : 'dataset.csv';
  const analysisSpec = safeExportPath === rawSpec.dataset.path
    ? rawSpec
    : { ...rawSpec, dataset: { path: safeExportPath, format: 'csv' as const } };
  const options = analysisSpec.options as Record<string, any>;
  const yVar = analysisSpec.outcome;
  const xVars = analysisSpec.predictors;

  // Stata replication script builder
  const getStataReplicationCode = () => {
    const dateStr = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    let code = `*====================================================================
* STATA REPLICATION SCRIPT
* Generated by Econometric Lab
* Date: ${dateStr}
* Active Model Class: ${modelType.toUpperCase()}
* Specification: ${activeRun.specification}
*====================================================================

* 1. Load Dataset (Ensure your dataset is in Stata's working directory)
import delimited "${safeExportPath}", clear

`;

    if (options.unsupportedModuleType) {
      code += `* EXPORT NOT AVAILABLE
* No Stata template is mapped to the "${options.unsupportedModuleType}" module.
* No estimator has been substituted. Add and validate a dedicated Stata template
* before using this analysis as a replication script.
`;
    } else if (modelType === 'ols') {
      code += `* 2. Ordinary Least Squares Estimation
* Dependent Variable: ${yVar}
* Independent Variables: ${xVars.join(', ')}
`;
      let cmd = `regress ${yVar} ${xVars.join(' ')}`;
      if (options.cluster) {
        cmd += `, vce(cluster ${options.cluster})`;
      } else if (options.robust) {
        cmd += `, vce(robust)`;
      }
      code += `${cmd}\n\n`;
      code += `* Post-estimation diagnostics\nrvfplot, yline(0)\nestat imtest, white\n`;
    } else if (modelType === 'quantile') {
      const tau = options.tau ?? 0.5;
      code += `* 2. Quantile Regression (Conditional Quantile Estimation)
* Dependent Variable: ${yVar}
* Independent Variables: ${xVars.join(', ')}
* Quantile (Tau): ${tau}
qreg ${yVar} ${xVars.join(' ')}, quantile(${tau})

* Bootstrap standard errors (qreg's default analytic SEs are unreliable
* under heteroskedasticity/non-iid errors; bsqreg re-estimates via bootstrap)
bsqreg ${yVar} ${xVars.join(' ')}, quantile(${tau}) reps(200)
`;
    } else if (modelType === 'fe') {
      const entity = options.entity || 'id';
      const time = options.time || 'year';
      const panelType = options.panelType || 'fe';

      code += `* 2. Set Panel Structure
xtset ${entity} ${time}

`;
      if (panelType === 're') {
        code += `* 3. Random Effects Regression\nxtreg ${yVar} ${xVars.join(' ')}, re\nestimates store re_model\n\n`;
        code += `* 4. Fixed Effects Regression (for Hausman Test)\nxtreg ${yVar} ${xVars.join(' ')}, fe\nestimates store fe_model\n\n`;
        code += `* 5. Hausman Specification Test\nhausman fe_model re_model\n`;
      } else if (panelType === 'pooled') {
        code += `* 3. Pooled OLS Regression\nregress ${yVar} ${xVars.join(' ')}\n`;
      } else {
        code += `* 3. Fixed Effects Regression (Within Estimator)\nxtreg ${yVar} ${xVars.join(' ')}, fe\n`;
      }
    } else if (modelType === 'arima') {
      const spec = options.specText || '';
      const match = spec.match(/ARIMA\((\d+),(\d+),(\d+)\)/);
      const p = match ? match[1] : '1';
      const d = match ? match[2] : '1';
      const q = match ? match[3] : '1';
      const target = yVar || 'series';

      code += `* 2. Time Series ARIMA Model Setup
* Make sure your time variable is active and set
* tsset time_var

arima ${target}, arima(${p},${d},${q})
predict y_hat, y
`;
    } else if (modelType === 'causal') {
      const causalType = options.causalType || 'did';
      if (causalType === 'did') {
        const treatment = options.didTreatment || 'treated';
        const timeVar = options.didTime || 'post';
        const controls = xVars.join(' ');

        code += `* 2. Difference-in-Differences (DiD) Estimation
* Outcome: ${yVar}
* Treatment Indicator: ${treatment}
* Post-Treatment Indicator: ${timeVar}
* Controls: ${controls || 'None'}

* Method A: Classical Regression with Interaction
regress ${yVar} i.${treatment}##i.${timeVar} ${controls}

* Method B: Official Stata DiD command (Stata 17+)
* Not generated: didregress requires a group/assignment-unit identifier.
* The saved run has no separate group ID, so using ${treatment} as group() would be incorrect.
* To run didregress, supply the actual unit/group ID and cluster at that level.
`;
      } else if (causalType === 'iv') {
        const endogenous = options.ivEndogenous || 'endogenous_var';
        const instrument = options.ivInstrument || 'instrument_var';
        const controls = xVars.join(' ');

        code += `* 2. Two-Stage Least Squares (2SLS) Instrumental Variables (IV)
* Outcome: ${yVar}
* Endogenous Regressor: ${endogenous}
* Instrument: ${instrument}
* Exogenous Controls: ${controls || 'None'}

* Run Two-Stage Least Squares${options.cluster ? ` with clustered standard errors (by ${options.cluster})` : options.robust ? ' with robust standard errors' : ' with classical (homoskedastic) standard errors'}
ivregress 2sls ${yVar} ${controls} (${endogenous} = ${instrument})${options.cluster ? `, vce(cluster ${options.cluster})` : options.robust ? ', vce(robust)' : ''}

* Post-estimation Diagnostics
estat firststage   * Check for weak instruments (F-statistic)
estat overid       * Test overidentifying restrictions (if multiple instruments)
`;
      } else if (causalType === 'rd') {
        const running = options.rdRunning || 'running_var';
        const cutoff = options.rdCutoff ?? 0;
        const bandwidth = options.rdBandwidth ?? 1;
        const poly = options.rdPolynomial || 'linear';

        code += `* 2. Regression Discontinuity (RD) Design
* Outcome: ${yVar}
* Running Variable: ${running}
* Cutoff Boundary: ${cutoff}
* Local Bandwidth: ${bandwidth}

* Create centered running variable
gen r_centered = ${running} - ${cutoff}
gen treated = (r_centered >= 0)

* Create interaction terms for local linear/quadratic trends
gen int_term = treated * r_centered
`;
        if (poly === 'quadratic') {
          code += `gen r_centered_sq = r_centered^2\ngen int_term_sq = treated * r_centered_sq\n`;
        }

        code += `\n* Option A: Manual Parametric Local Polynomial within Bandwidth\n`;
        if (poly === 'quadratic') {
          code += `regress ${yVar} treated r_centered r_centered_sq int_term int_term_sq if abs(r_centered) <= ${bandwidth}, vce(robust)\n`;
        } else {
          code += `regress ${yVar} treated r_centered int_term if abs(r_centered) <= ${bandwidth}, vce(robust)\n`;
        }

        code += `\n* Option B: Non-Parametric Estimation using "rdrobust" package
* To install: ssc install rdrobust, replace
rdrobust ${yVar} ${running}, c(${cutoff}) h(${bandwidth})
`;
      } else if (causalType === 'gmm') {
        const entity = options.gmmEntity || 'id';
        const time = options.gmmTime || 'year';
        const controls = xVars.join(' ');
        const isSystem = options.gmmType === 'system';

        code += `* 2. Dynamic Panel GMM for ${yVar}
* Entity: ${entity}, Time: ${time}
* Exogenous controls: ${controls || 'None'}

xtset ${entity} ${time}

`;
        if (isSystem) {
          code += `* Blundell-Bond (1998) System GMM
* Instruments the differenced lagged DV with its own lagged levels (Arellano-Bond
* moment conditions) AND instruments the level-equation lagged DV with its own
* lagged first-difference (the Blundell-Bond/Arellano-Bover addition), so both
* the differenced and level equations are estimated jointly ("system").
xtabond2 ${yVar} L.${yVar} ${controls}, gmm(L.${yVar}, lag(2 .)) iv(${controls}) robust small
`;
        } else {
          code += `* Arellano-Bond (1991) Difference GMM
* First-differences the model to sweep out fixed effects, then instruments
* the differenced lagged DV with its own second-and-deeper lags in levels.
xtabond2 ${yVar} L.${yVar} ${controls}, gmm(L.${yVar}, lag(2 .)) iv(${controls}) nolevel robust small
* Equivalently, using Stata's older, narrower xtabond command:
* xtabond ${yVar} ${controls}, lags(1) robust
`;
        }
      }
    } else if (modelType === 'limited') {
      const type = options.limitedType || 'logit';
      const controls = xVars.join(' ');

      code += `* 2. Limited Dependent Variable Model (${type.toUpperCase()})
* Outcome: ${yVar}
* Predictors: ${controls}

`;
      if (type === 'logit') {
        code += `logit ${yVar} ${controls}\n* Calculate odds ratios\nlogit ${yVar} ${controls}, or\n* Average Marginal Effects\nmargins, dydx(*)\n`;
      } else if (type === 'probit') {
        code += `probit ${yVar} ${controls}\n* Average Marginal Effects\nmargins, dydx(*)\n`;
      } else if (type === 'tobit') {
        const cutoff = options.cutoff || 0;
        code += `tobit ${yVar} ${controls}, ll(${cutoff})\n* Marginal effects on uncensored expected value\nmargins, dydx(*) predict(ys(0,.))\n`;
      } else {
        code += `ologit ${yVar} ${controls}\n* Average Marginal Effects\nmargins, dydx(*)\n`;
      }
    }

    code += `\n*====================================================================\n* End of replication script\n*====================================================================`;
    return code;
  };

  // R replication script builder
  const getRReplicationCode = () => {
    const dateStr = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    let code = `# ====================================================================
# R REPLICATION SCRIPT
# Generated by Econometric Lab
# Date: ${dateStr}
# Active Model Class: ${modelType.toUpperCase()}
# Specification: ${activeRun.specification}
# ====================================================================

# 1. Load Packages & Install if Missing
required_packages <- c("sandwich", "lmtest", "ggplot2", "dplyr"`;

    if (modelType === 'fe') {
      code += `, "fixest", "plm"`;
    } else if (modelType === 'quantile') {
      code += `, "quantreg"`;
    } else if (modelType === 'arima') {
      code += `, "forecast"`;
    } else if (modelType === 'causal') {
      const causalType = options.causalType || 'did';
      if (causalType === 'did') {
        code += `, "fixest", "did"`;
      } else if (causalType === 'iv') {
        code += `, "AER", "fixest"`;
      } else if (causalType === 'rd') {
        code += `, "rdrobust"`;
      } else if (causalType === 'gmm') {
        code += `, "plm"`;
      }
    } else if (modelType === 'limited') {
      const limitedType = options.limitedType || 'logit';
      if (limitedType === 'ordered') code += `, "ordinal"`;
      else if (limitedType === 'tobit') code += `, "AER"`;
      else if (limitedType === 'logit' || limitedType === 'probit') code += `, "mfx"`;
    }

    code += `)
new_packages <- required_packages[!(required_packages %in% installed.packages()[, "Package"])]
if (length(new_packages)) install.packages(new_packages)

library(ggplot2)
library(dplyr)
library(sandwich)
library(lmtest)
`;

    if (modelType === 'quantile') {
      code += `library(quantreg)\n`;
    }

    code += `
# 2. Load Dataset (Ensure your dataset is in R's active working directory)
# setwd("path/to/your/folder")
df <- read.csv("${safeExportPath}")

`;

    if (options.unsupportedModuleType) {
      code += `# EXPORT NOT AVAILABLE
# No R template is mapped to the "${options.unsupportedModuleType}" module.
# No estimator has been substituted. Add and validate a dedicated R template
# before using this analysis as a replication script.
`;
    } else if (modelType === 'ols') {
      code += `# 3. Ordinary Least Squares Estimation
# Dependent Variable: ${yVar}
# Independent Variables: ${xVars.join(', ')}

ols_model <- lm(${yVar} ~ ${xVars.join(' + ')}, data = df)
summary(ols_model)

`;
      if (options.cluster) {
        code += `# Robust Standard Errors clustered by ${options.cluster} (using sandwich)
coeftest(ols_model, vcov = vcovCL(ols_model, cluster = df$${options.cluster}))
`;
      } else if (options.robust) {
        code += `# Robust Standard Errors (HC1 White-robust standard errors)
coeftest(ols_model, vcov = vcovHC(ols_model, type = "HC1"))
`;
      } else {
        code += `# Homoskedastic standard errors (Default)
# To check for heteroskedasticity:
# bptest(ols_model)
`;
      }
    } else if (modelType === 'quantile') {
      const tau = options.tau ?? 0.5;
      code += `# 3. Quantile Regression (Conditional Quantile Estimation)
# Dependent Variable: ${yVar}
# Independent Variables: ${xVars.join(', ')}
# Quantile (Tau): ${tau}

qr_model <- rq(${yVar} ~ ${xVars.join(' + ')}, tau = ${tau}, data = df)

# Bootstrap standard errors (recommended: rq()'s default rank-based CIs
# assume iid errors, which rarely holds for real economic data)
summary(qr_model, se = "boot")
`;
    } else if (modelType === 'fe') {
      const entity = options.entity || 'id';
      const time = options.time || 'year';
      const panelType = options.panelType || 'fe';

      if (panelType === 're') {
        code += `# 3. Random Effects Model (plm)
library(plm)
re_model <- plm(${yVar} ~ ${xVars.join(' + ')}, data = df, index = c("${entity}", "${time}"), model = "random")
summary(re_model)

# 4. Fixed Effects Model (plm)
fe_model <- plm(${yVar} ~ ${xVars.join(' + ')}, data = df, index = c("${entity}", "${time}"), model = "within")
summary(fe_model)

# 5. Hausman Specification Test
phtest(fe_model, re_model)
`;
      } else if (panelType === 'pooled') {
        code += `# 3. Pooled OLS Model
pooled_model <- lm(${yVar} ~ ${xVars.join(' + ')}, data = df)
summary(pooled_model)
`;
      } else {
        code += `# 3. Fixed Effects Estimation using fixest (High-dimensional FE, recommended)
library(fixest)
fe_model <- feols(${yVar} ~ ${xVars.join(' + ')} | ${entity}, data = df)
summary(fe_model)

# Option B: Fixed Effects via plm (traditional Econometrics package)
# library(plm)
# plm_fe <- plm(${yVar} ~ ${xVars.join(' + ')}, data = df, index = c("${entity}", "${time}"), model = "within")
# summary(plm_fe)
`;
      }
    } else if (modelType === 'arima') {
      const spec = options.specText || '';
      const match = spec.match(/ARIMA\((\d+),(\d+),(\d+)\)/);
      const p = match ? match[1] : '1';
      const d = match ? match[2] : '1';
      const q = match ? match[3] : '1';
      const target = yVar || 'series';

      code += `# 3. ARIMA Modeling (using forecast package)
library(forecast)

arima_model <- Arima(df$${target}, order = c(${p}, ${d}, ${q}))
summary(arima_model)

# Plot Forecast residuals
checkresiduals(arima_model)
`;
    } else if (modelType === 'causal') {
      const causalType = options.causalType || 'did';
      if (causalType === 'did') {
        const treatment = options.didTreatment || 'treated';
        const timeVar = options.didTime || 'post';
        const controls = xVars.join(' + ');

        code += `# 3. Difference-in-Differences (DiD) Design
# Outcome: ${yVar}
# Treatment: ${treatment}
# Time: ${timeVar}
# Controls: ${controls || 'None'}

# Method A: OLS Interaction model
did_model <- lm(${yVar} ~ ${treatment} * ${timeVar} ${controls ? `+ ${controls}` : ''}, data = df)
summary(did_model)

# Method B: two-way fixed effects. The saved run has no separate unit ID for
# clustered inference, so this does not cluster by the binary treatment flag.
library(fixest)
did_twfe <- feols(${yVar} ~ ${treatment}:${timeVar}${controls ? ` + ${controls}` : ''} | ${treatment} + ${timeVar}, data = df)
summary(did_twfe)
`;
      } else if (causalType === 'iv') {
        const endogenous = options.ivEndogenous || 'endogenous_var';
        const instrument = options.ivInstrument || 'instrument_var';
        const controls = xVars.length ? xVars.join(' + ') : '1';

        code += `# 3. Two-Stage Least Squares (2SLS) Instrumental Variables (IV)
# Outcome: ${yVar}
# Endogenous: ${endogenous}
# Instrument: ${instrument}
# Exogenous Controls: ${controls}
# Standard errors: ${options.cluster ? `clustered by ${options.cluster}` : options.robust ? 'robust (HC1)' : 'classical (homoskedastic)'}

# Method A: Using "AER" package (ivreg)
library(AER)
iv_model <- ivreg(${yVar} ~ ${endogenous} + ${controls} | ${instrument} + ${controls}, data = df)
${options.cluster
  ? `coeftest(iv_model, vcov = vcovCL(iv_model, cluster = df$${options.cluster}))`
  : options.robust
  ? `coeftest(iv_model, vcov = vcovHC(iv_model, type = "HC1"))`
  : `summary(iv_model, diagnostics = TRUE)`}

# Method B: Using "fixest" package (feols - highly efficient)
library(fixest)
iv_fixest <- feols(${yVar} ~ ${controls} | [${endogenous}] ~ ${instrument}, data = df${options.cluster ? `, cluster = ~${options.cluster}` : options.robust ? ', vcov = "HC1"' : ', vcov = "iid"'})
summary(iv_fixest)
`;
      } else if (causalType === 'rd') {
        const running = options.rdRunning || 'running_var';
        const cutoff = options.rdCutoff ?? 0;
        const bandwidth = options.rdBandwidth ?? 1;
        const poly = options.rdPolynomial || 'linear';

        code += `# 3. Regression Discontinuity (RD) Estimation
# Outcome: ${yVar}
# Running Variable: ${running}
# Cutoff: ${cutoff}
# Bandwidth: ${bandwidth}

# Prepare data centering
df_rd <- df %>%
  mutate(
    r_centered = ${running} - ${cutoff},
    treated = as.numeric(r_centered >= 0),
    int_term = treated * r_centered
  )
`;
        if (poly === 'quadratic') {
          code += `df_rd <- df_rd %>% mutate(r_centered_sq = r_centered^2, int_term_sq = treated * r_centered_sq)\n`;
        }

        code += `\n# Filter to Local Bandwidth
df_local <- df_rd %>% filter(abs(r_centered) <= ${bandwidth})

# Method A: Manual Parametric Local Regression
`;
        if (poly === 'quadratic') {
          code += `rd_model <- lm(${yVar} ~ treated + r_centered + r_centered_sq + int_term + int_term_sq, data = df_local)\n`;
        } else {
          code += `rd_model <- lm(${yVar} ~ treated + r_centered + int_term, data = df_local)\n`;
        }
        code += `coeftest(rd_model, vcov = vcovHC(rd_model, type = "HC1"))

# Method B: Non-Parametric Estimation using "rdrobust" package
library(rdrobust)
rd_nonparam <- rdrobust(y = df$${yVar}, x = df$${running}, c = ${cutoff}, h = ${bandwidth})
summary(rd_nonparam)
`;
      } else if (causalType === 'gmm') {
        const entity = options.gmmEntity || 'id';
        const time = options.gmmTime || 'year';
        const controls = xVars.length ? ' + ' + xVars.join(' + ') : '';
        const isSystem = options.gmmType === 'system';

        code += `# 3. Dynamic Panel GMM (plm::pgmm)
# Entity: ${entity}, Time: ${time}
library(plm)
pdata <- pdata.frame(df, index = c("${entity}", "${time}"))

`;
        if (isSystem) {
          code += `# Blundell-Bond (1998) System GMM: transformation = "ld" (levels AND
# differences) estimates the stacked difference + level equations jointly,
# instrumenting the differenced lagged DV with its own lagged levels and the
# level-equation lagged DV with its own lagged first-difference.
gmm_system <- pgmm(${yVar} ~ lag(${yVar}, 1)${controls} | lag(${yVar}, 2:99),
                    data = pdata, effect = "twoways", model = "onestep",
                    transformation = "ld")
summary(gmm_system, robust = TRUE)
`;
        } else {
          code += `# Arellano-Bond (1991) Difference GMM: transformation = "d" (the plm
# default) first-differences the model and instruments the differenced
# lagged DV with its own second-and-deeper lags in levels.
gmm_diff <- pgmm(${yVar} ~ lag(${yVar}, 1)${controls} | lag(${yVar}, 2:99),
                  data = pdata, effect = "twoways", model = "onestep",
                  transformation = "d")
summary(gmm_diff, robust = TRUE)
`;
        }
      }
    } else if (modelType === 'limited') {
      const type = options.limitedType || 'logit';
      const controls = xVars.join(' + ');

      code += `# 3. Limited Dependent Variable Model (${type.toUpperCase()})
# Outcome: ${yVar}
# Predictors: ${controls}

`;
      if (type === 'logit') {
        code += `logit_model <- glm(${yVar} ~ ${controls}, family = binomial(link = "logit"), data = df)
summary(logit_model)

# Average Marginal Effects (using mfx package)
library(mfx)
logitmfx(${yVar} ~ ${controls}, data = df)
`;
      } else if (type === 'probit') {
        code += `probit_model <- glm(${yVar} ~ ${controls}, family = binomial(link = "probit"), data = df)
summary(probit_model)

# Average Marginal Effects
library(mfx)
probitmfx(${yVar} ~ ${controls}, data = df)
`;
      } else if (type === 'tobit') {
        const cutoff = options.cutoff || 0;
        code += `library(AER)
tobit_model <- tobit(${yVar} ~ ${controls}, left = ${cutoff}, data = df)
summary(tobit_model)
`;
      } else if (type === 'ordered') {
        code += `library(ordinal)
# Keep the response categories in their numeric low-to-high order.
df$${yVar} <- ordered(df$${yVar}, levels = sort(unique(df$${yVar})))
ordered_model <- clm(${yVar} ~ ${controls}, data = df, link = "logit")
summary(ordered_model)
AIC(ordered_model)
BIC(ordered_model)
logLik(ordered_model)
`;
      } else {
        code += `library(MASS)
# Fit Ordered Logistic Regression (polr)
# Ensure the response's factor levels are in the intended low-to-high order
# before estimation; ordered() preserves the current level order.
df$${yVar} <- ordered(df$${yVar})
ol_model <- polr(${yVar} ~ ${controls}, data = df, Hess = TRUE)
summary(ol_model)
`;
      }
    }

    code += `\n# ====================================================================\n# End of replication script\n# ====================================================================`;
    return code;
  };

  const getPythonReplicationCode = (): { code: string; unsupportedTarget?: string } => {
    const dateStr = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    const header = `# ====================================================================
# PYTHON REPLICATION SCRIPT
# Generated by Econometric Lab
# Date: ${dateStr}
# Active Model Class: ${modelType.toUpperCase()}
# Specification: ${activeRun.specification}
# ====================================================================

`;
    const footer = `\n# ====================================================================\n# End of replication script\n# ====================================================================`;

    if (options.unsupportedModuleType) {
      return {
        unsupportedTarget: String(options.unsupportedModuleType),
        code: `${header}# EXPORT NOT AVAILABLE\n# No Python template is mapped to the "${options.unsupportedModuleType}" module.\n# No estimator has been substituted.${footer}`,
      };
    }

    const xCols = xVars.map(v => `'${v}'`).join(', ');
    const xFrame = xVars.length ? `df[[${xCols}]]` : 'pd.DataFrame(index=df.index)';

    if (modelType === 'fe') {
      const entity = options.entity || 'id';
      const time = options.time || 'year';
      const panelType = options.panelType || 'fe';
      if (panelType === 'pooled') {
        return {
          code: `${header}import pandas as pd\nimport statsmodels.api as sm\n\ndf = pd.read_csv("${safeExportPath}")\nY = df['${yVar}']\nX = sm.add_constant(${xFrame}, has_constant="add")\nmodel = sm.OLS(Y, X)\nresults = model.fit()\nprint(results.summary())${footer}`,
        };
      }
      const cls = panelType === 're' ? 'RandomEffects' : 'PanelOLS';
      const extraArg = panelType === 're' ? '' : ', entity_effects=True';
      return {
        code: `${header}import pandas as pd\nfrom linearmodels.panel import ${cls}\n\ndf = pd.read_csv("${safeExportPath}")\ndf = df.set_index(['${entity}', '${time}'])\nmodel = ${cls}(df['${yVar}'], df[[${xCols}]]${extraArg})\nresults = model.fit()\nprint(results.summary)${footer}`,
      };
    }

    if (modelType === 'arima') {
      const spec = options.specText || '';
      const match = spec.match(/ARIMA\((\d+),(\d+),(\d+)\)/);
      const p = match ? match[1] : '1';
      const d = match ? match[2] : '1';
      const q = match ? match[3] : '1';
      const target = yVar || 'series';
      return {
        code: `${header}import pandas as pd\nfrom statsmodels.tsa.arima.model import ARIMA\n\ndf = pd.read_csv("${safeExportPath}")\nmodel = ARIMA(df['${target}'], order=(${p}, ${d}, ${q}))\nresults = model.fit()\nprint(results.summary())${footer}`,
      };
    }

    if (modelType === 'causal') {
      const causalType = options.causalType || 'did';
      if (causalType === 'did') {
        const treatment = options.didTreatment || 'treated';
        const timeVar = options.didTime || 'post';
        const controls = xVars.length ? ` + ${xVars.join(' + ')}` : '';
        return {
          code: `${header}import pandas as pd\nimport statsmodels.formula.api as smf\n\ndf = pd.read_csv("${safeExportPath}")\nmodel = smf.ols("${yVar} ~ C(${treatment}) * C(${timeVar})${controls}", data=df)\nresults = model.fit()\nprint(results.summary())${footer}`,
        };
      }
      if (causalType === 'iv') {
        const endogenous = options.ivEndogenous || 'endogenous_var';
        const instrument = options.ivInstrument || 'instrument_var';
        const fitCov = options.cluster
          ? `cov_type='clustered', clusters=df['${options.cluster}']`
          : options.robust
            ? `cov_type='robust'`
            : `cov_type='unadjusted'`;
        return {
          code: `${header}import pandas as pd\nfrom linearmodels.iv import IV2SLS\n\ndf = pd.read_csv("${safeExportPath}")\nexog = ${xVars.length ? `df[[${xCols}]].copy()` : 'pd.DataFrame(index=df.index)'}\nexog.insert(0, 'const', 1.0)\nmodel = IV2SLS(df['${yVar}'], exog, df['${endogenous}'], df['${instrument}'])\nresults = model.fit(${fitCov})\nprint(results.summary)${footer}`,
        };
      }
      return {
        unsupportedTarget: `causal (${causalType})`,
        code: `${header}# EXPORT NOT AVAILABLE\n# No standalone Python replication template is mapped to "${causalType}" in ReplicationCodeTab.\n# Use the Stata or R tab for a validated replication script.${footer}`,
      };
    }

    if (modelType === 'limited') {
      const type = options.limitedType || 'logit';
      if (type === 'logit' || type === 'probit') {
        const cls = type === 'probit' ? 'Probit' : 'Logit';
        return {
          code: `${header}import pandas as pd\nimport statsmodels.api as sm\n\ndf = pd.read_csv("${safeExportPath}")\nY = df['${yVar}']\nX = sm.add_constant(${xFrame}, has_constant="add")\nmodel = sm.${cls}(Y, X)\nresults = model.fit()\nprint(results.summary())${footer}`,
        };
      }
      return {
        unsupportedTarget: `limited-dependent (${type})`,
        code: `${header}# EXPORT NOT AVAILABLE\n# statsmodels has no built-in ${type} template mapped here.\n# Use the Stata or R tab for a validated replication script.${footer}`,
      };
    }

    return {
      unsupportedTarget: modelType,
      code: `${header}# EXPORT NOT AVAILABLE\n# No Python template is mapped to "${modelType}".${footer}`,
    };
  };

  const isAdvTsModel = modelType === 'unit_root'
    || modelType === 'cointegration'
    || modelType === 'johansen'
    || modelType === 'var'
    || modelType === 'garch';
  const isLimitedCountModel = !options.unsupportedModuleType && (
    modelType === 'limited'
    || modelType === 'poisson'
    || modelType === 'negbin'
    || modelType === 'heckman'
  );
  const isCausalCodegenModel = !options.unsupportedModuleType && (
    modelType === 'causal' || modelType === 'matching'
  );
  const isStatModuleModel = !options.unsupportedModuleType && (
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
  );
  const auditLanguage = lang;
  const pythonResult = lang === 'python' && modelType !== 'ols' && modelType !== 'quantile' && modelType !== 'fe' && modelType !== 'arima' && !isAdvTsModel && !isLimitedCountModel && !isCausalCodegenModel && !isStatModuleModel
    ? getPythonReplicationCode()
    : null;
  const unsupportedTarget = options.unsupportedModuleType || pythonResult?.unsupportedTarget;
  const isExportSupported = !unsupportedTarget;
  const activeScript = modelType === 'ols'
    ? generateOlsReplicationCode(analysisSpec, auditLanguage)
    : modelType === 'quantile'
      ? generateQuantileReplicationCode(analysisSpec, auditLanguage)
      : modelType === 'fe'
        ? generatePanelReplicationCode(analysisSpec, auditLanguage)
        : modelType === 'arima'
          ? generateArimaReplicationCode(analysisSpec, auditLanguage)
          : isAdvTsModel
            ? generateAdvancedTimeSeriesCode(analysisSpec, auditLanguage)
            : isLimitedCountModel
              ? generateLimitedCountReplicationCode(analysisSpec, auditLanguage)
              : isCausalCodegenModel
                ? generateCausalReplicationCode(analysisSpec, auditLanguage)
                : isStatModuleModel
                  ? generateStatModuleReplicationCode(analysisSpec, auditLanguage)
                  : lang === 'stata'
                    ? getStataReplicationCode()
                    : lang === 'r'
                      ? getRReplicationCode()
                      : pythonResult!.code;
  const filename = lang === 'stata'
    ? 'replicate_analysis.do'
    : lang === 'r'
      ? 'replicate_analysis.R'
      : 'replicate_analysis.py';

  const handleCopy = () => {
    navigator.clipboard.writeText(activeScript);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([activeScript], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-start gap-3">
        <BookOpen className="w-5 h-5 text-blue-600 mt-0.5 flex-shrink-0" />
        <div className="space-y-1">
          <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Replication Standard Operating Procedure</h4>
          <p className="text-[11px] text-slate-500 leading-relaxed font-serif">
            Export availability depends on the estimator. Each template still needs comparison with the app result using the same data and options.
          </p>
        </div>
      </div>

      <div className={`rounded-lg border px-3 py-2 text-[11px] ${isExportSupported ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-red-200 bg-red-50 text-red-800'}`} role="status">
        <strong>{isExportSupported ? 'Template available · result matching not yet certified' : 'Export unavailable for this analysis'}</strong>
        <span className="ml-1">{isExportSupported
          ? 'Run the script on the same CSV and compare its output with this model run.'
          : `No ${lang === 'r' ? 'R' : lang === 'python' ? 'Python' : 'Stata'} estimator template is mapped to “${unsupportedTarget}”. The app will not substitute OLS.`}</span>
      </div>

      {/* Language Toggle */}
      <div className="flex bg-slate-100 p-1 rounded-lg gap-1">
        <button
          onClick={() => setLang('stata')}
          className={`flex-1 py-2.5 sm:py-1.5 px-2 text-[10px] font-black uppercase tracking-wider rounded-md transition-all whitespace-nowrap ${
            lang === 'stata' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          Stata (.do)
        </button>
        <button
          onClick={() => setLang('r')}
          className={`flex-1 py-2.5 sm:py-1.5 px-2 text-[10px] font-black uppercase tracking-wider rounded-md transition-all whitespace-nowrap ${
            lang === 'r' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          R (.R)
        </button>
        <button
          onClick={() => setLang('python')}
          className={`flex-1 py-2.5 sm:py-1.5 px-2 text-[10px] font-black uppercase tracking-wider rounded-md transition-all whitespace-nowrap ${
            lang === 'python' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          Python (.py)
        </button>
      </div>

      {/* Script block */}
      <div className="relative border border-slate-800 bg-slate-950 rounded-xl overflow-hidden shadow-md flex flex-col">
        {/* Terminal Header */}
        <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500/80 shrink-0" />
            <span className="w-2.5 h-2.5 rounded-full bg-yellow-500/80 shrink-0" />
            <span className="w-2.5 h-2.5 rounded-full bg-green-500/80 shrink-0" />
            <span className="text-[9px] font-mono text-slate-400 ml-2 uppercase tracking-widest truncate">
              {filename}
            </span>
          </div>
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              onClick={handleCopy}
              disabled={!isExportSupported}
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-all"
              title={isExportSupported ? 'Copy code' : 'Export unavailable for this estimator'}
            >
              {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={handleDownload}
              disabled={!isExportSupported}
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-all"
              title={isExportSupported ? 'Download script' : 'Export unavailable for this estimator'}
            >
              <FileDown className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Code Content */}
        <div className="p-4 overflow-x-auto max-h-[380px] custom-scrollbar">
          <pre className="text-[11px] font-mono text-slate-300 leading-relaxed text-left select-text whitespace-pre">
            {activeScript}
          </pre>
        </div>
      </div>

      {isExportSupported && (
        <ReplicationCodeAgent
          language={auditLanguage}
          code={activeScript}
          spec={analysisSpec}
        />
      )}

      <div className="text-center">
        <p className="text-[9px] text-slate-400 font-mono italic">
          "Standardize estimations across Stata, R, and peer-reviewed journals."
        </p>
      </div>
    </div>
  );
};
