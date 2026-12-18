import React from 'react';
import { Terminal, Copy, Check } from 'lucide-react';
import { cn, copyTextToClipboard } from '../../lib/utils';
import { createCanonicalAnalysisSpec } from '../../lib/replication/analysisSpec';
import { generateOlsReplicationCode } from '../../lib/replication/olsCodegen';
import { generateQuantileReplicationCode } from '../../lib/replication/quantileCodegen';
import { ReplicationCodeAgent } from './ReplicationCodeAgent';

interface CodeBridgeProps {
  modelType: 'ols' | 'quantile' | 'fe' | 'arima';
  yVar: string;
  xVars: string[];
  filePath?: string;
  options?: {
    robust?: boolean;
    cluster?: string;
    entity?: string;
    time?: string;
    orders?: [number, number, number];
    seType?: 'HC0' | 'HC1' | 'HC2' | 'HC3';
    tau?: number;
    quantileSe?: string;
    bootstrapReps?: number;
    seed?: number;
    missingCodes?: number[];
  };
}

export const CodeBridge: React.FC<CodeBridgeProps> = ({ modelType: inputModelType, yVar: inputYVar, xVars: inputXVars, filePath, options: inputOptions }) => {
  const [copied, setCopied] = React.useState<string | null>(null);
  const rawSpec = createCanonicalAnalysisSpec({
    module: inputModelType,
    family: inputModelType,
    estimator: inputModelType,
    outcome: inputYVar,
    predictors: inputXVars,
    datasetPath: filePath || 'dataset.csv',
    robust: inputModelType === 'quantile' ? undefined : inputOptions?.robust,
    correction: inputModelType === 'quantile' ? undefined : inputOptions?.seType,
    clusterVar: inputOptions?.cluster,
    options: inputOptions,
  });
  const safeFilePath = rawSpec.dataset.format === 'csv' && rawSpec.dataset.path
    ? rawSpec.dataset.path
    : 'dataset.csv';
  const analysisSpec = safeFilePath === rawSpec.dataset.path
    ? rawSpec
    : { ...rawSpec, dataset: { path: safeFilePath, format: 'csv' as const } };
  const modelType = analysisSpec.family as CodeBridgeProps['modelType'];
  const yVar = analysisSpec.outcome;
  const xVars = analysisSpec.predictors;
  const options = {
    ...(analysisSpec.options as CodeBridgeProps['options']),
    robust: analysisSpec.inference.mode !== 'classical' && analysisSpec.inference.mode !== 'clustered',
    cluster: analysisSpec.inference.cluster,
  };

  const copyToClipboard = (text: string, type: string) => {
    copyTextToClipboard(text).then(success => {
      if (success) {
        setCopied(type);
        setTimeout(() => setCopied(null), 2000);
      } else {
        alert("Failed to copy code. Please copy manually.");
      }
    });
  };

  const getStataCode = () => {
    switch (modelType) {
      case 'ols':
        return '';
      case 'fe':
        let feCmd = `xtset ${options?.entity} ${options?.time}\nxtreg ${yVar} ${xVars.join(' ')}, fe`;
        if (options?.cluster) feCmd += ` vce(cluster ${options.cluster})`;
        return feCmd;
      case 'quantile':
        return '';
      case 'arima':
        const [p, d, q] = options?.orders || [1, 1, 1];
        return `arima ${yVar}, arima(${p},${d},${q})`;
      default:
        return '';
    }
  };

  const getRCode = () => {
    switch (modelType) {
      case 'ols':
        return '';
      case 'fe':
        const vcovArg = options?.cluster ? `, vcov = ~${options.cluster}` : `, vcov = "iid"`;
        return `library(fixest)\nfe_model <- feols(${yVar} ~ ${xVars.join(' + ')} | ${options?.entity}, data = df${vcovArg})`;
      case 'quantile':
        return '';
      case 'arima':
        const [p, d, q] = options?.orders || [1, 1, 1];
        return `library(forecast)\narima_model <- Arima(df$${yVar}, order = c(${p},${d},${q}))`;
      default:
        return '';
    }
  };

  const getPythonCode = () => {
    switch (modelType) {
      case 'ols':
        return '';
      case 'fe':
        const fitArgs = options?.cluster
          ? `cov_type='clustered', clusters=df['${options.cluster}']`
          : options?.robust ? `cov_type='robust'` : `cov_type='unadjusted'`;
        return `from linearmodels import PanelOLS\n\n# Entity and Time indices must be set\ndf = df.set_index(['${options?.entity}', '${options?.time}'])\nmodel = PanelOLS(df['${yVar}'], df[[${xVars.map(v => `'${v}'`).join(', ')}]], entity_effects=True)\nresults = model.fit(${fitArgs})\nprint(results)`;
      case 'quantile':
        return '';
      case 'arima':
        const [p, d, q] = options?.orders || [1, 1, 1];
        return `from statsmodels.tsa.arima.model import ARIMA\n\nmodel = ARIMA(df['${yVar}'], order=(${p}, ${d}, ${q}))\nresults = model.fit()\nprint(results.summary())`;
      default:
        return '';
    }
  };

  const stataCode = modelType === 'ols'
    ? generateOlsReplicationCode(analysisSpec, 'stata')
    : modelType === 'quantile'
      ? generateQuantileReplicationCode(analysisSpec, 'stata')
      : `import delimited "${safeFilePath}", clear\n\n${getStataCode()}`;
  const rCode = modelType === 'ols'
    ? generateOlsReplicationCode(analysisSpec, 'r')
    : modelType === 'quantile'
      ? generateQuantileReplicationCode(analysisSpec, 'r')
      : `df <- read.csv(file.choose(), check.names = FALSE)\ndata <- df\n\n${getRCode()}`;
  const pythonCode = modelType === 'ols'
    ? generateOlsReplicationCode(analysisSpec, 'python')
    : modelType === 'quantile'
      ? generateQuantileReplicationCode(analysisSpec, 'python')
      : `import pandas as pd\ndf = pd.read_csv("${safeFilePath}")\n\n${getPythonCode()}`;

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-blue-500" />
          <h3 className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Professional Syntax Bridge</h3>
        </div>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Stata Bridge */}
        <div className="bg-slate-900 rounded-xl overflow-hidden border border-slate-800">
          <div className="px-4 py-2 bg-slate-800 flex items-center justify-between">
            <span className="text-[9px] font-bold text-blue-400 uppercase tracking-widest">Stata (.do)</span>
            <button 
              onClick={() => copyToClipboard(stataCode, 'stata')}
              className="text-slate-400 hover:text-white transition-colors"
            >
              {copied === 'stata' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            </button>
          </div>
          <div className="p-4">
            <code className="text-[11px] font-mono text-slate-300 block whitespace-pre-wrap leading-relaxed">
              {stataCode}
            </code>
          </div>
        </div>

        {/* R Bridge */}
        <div className="bg-slate-900 rounded-xl overflow-hidden border border-slate-800">
          <div className="px-4 py-2 bg-slate-800 flex items-center justify-between">
            <span className="text-[9px] font-bold text-indigo-400 uppercase tracking-widest">R (.R)</span>
            <button 
              onClick={() => copyToClipboard(rCode, 'r')}
              className="text-slate-400 hover:text-white transition-colors"
            >
              {copied === 'r' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            </button>
          </div>
          <div className="p-4">
            <code className="text-[11px] font-mono text-slate-300 block whitespace-pre-wrap leading-relaxed">
              {rCode}
            </code>
          </div>
        </div>

        {/* Python Bridge */}
        <div className="bg-slate-900 rounded-xl overflow-hidden border border-slate-800">
          <div className="px-4 py-2 bg-slate-800 flex items-center justify-between">
            <span className="text-[9px] font-bold text-emerald-400 uppercase tracking-widest">Python (.py)</span>
            <button 
              onClick={() => copyToClipboard(pythonCode, 'python')}
              className="text-slate-400 hover:text-white transition-colors"
            >
              {copied === 'python' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            </button>
          </div>
          <div className="p-4">
            <code className="text-[11px] font-mono text-slate-300 block whitespace-pre-wrap leading-relaxed">
              {pythonCode}
            </code>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <ReplicationCodeAgent
          language="stata"
          code={stataCode}
          spec={analysisSpec}
        />
        <ReplicationCodeAgent
          language="r"
          code={rCode}
          spec={analysisSpec}
        />
        <ReplicationCodeAgent
          language="python"
          code={pythonCode}
          spec={analysisSpec}
        />
      </div>
      
      <p className="text-[9px] text-slate-400 font-serif italic text-center">
        "Transition from AI-guided clicks to industry-standard reproducible scripts."
      </p>
    </div>
  );
};
