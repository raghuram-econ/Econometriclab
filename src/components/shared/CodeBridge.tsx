import React from 'react';
import { Terminal, Copy, Check } from 'lucide-react';
import { cn, copyTextToClipboard } from '../../lib/utils';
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
  };
}

export const CodeBridge: React.FC<CodeBridgeProps> = ({ modelType, yVar, xVars, filePath, options }) => {
  const [copied, setCopied] = React.useState<string | null>(null);
  const candidateFilePath = (filePath || 'dataset.csv')
    .replace(/^Uploaded:\s*/, '')
    .replace(/\\/g, '/');
  const safeFilePath = /\.csv$/i.test(candidateFilePath) ? candidateFilePath : 'dataset.csv';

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
        let cmd = `regress ${yVar} ${xVars.join(' ')}`;
        if (options?.cluster) cmd += `, vce(cluster ${options.cluster})`;
        else if (options?.robust) {
          // Stata's regress has no native HC0 option (vce(robust) applies
          // the n/(n-k) small-sample correction, i.e. HC1); hc2/hc3 are
          // separately supported vcetype values.
          if (options.seType === 'HC2') cmd += `, vce(hc2)`;
          else if (options.seType === 'HC3') cmd += `, vce(hc3)`;
          else if (options.seType === 'HC0') cmd += `, vce(robust)  // Note: Stata has no native HC0 for regress; vce(robust) here is HC1, not HC0`;
          else cmd += `, vce(robust)`;
        }
        return cmd;
      case 'fe':
        let feCmd = `xtset ${options?.entity} ${options?.time}\nxtreg ${yVar} ${xVars.join(' ')}, fe`;
        if (options?.cluster) feCmd += ` vce(cluster ${options.cluster})`;
        return feCmd;
      case 'quantile':
        const tauStata = options?.tau ?? 0.5;
        return `qreg ${yVar} ${xVars.join(' ')}, quantile(${tauStata})\nbsqreg ${yVar} ${xVars.join(' ')}, quantile(${tauStata}) reps(200)`;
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
        let cmd = `model <- lm(${yVar} ~ ${xVars.join(' + ')}, data = df)`;
        if (options?.cluster) {
          cmd += `\n# Using sandwich package for clustered SEs\nlibrary(sandwich)\nlibrary(lmtest)\ncoeftest(model, vcov = vcovCL(model, cluster = ~${options.cluster}))`;
        } else if (options?.robust) {
          const hcType = options.seType || 'HC1';
          cmd += `\n# Using sandwich package for robust SEs\nlibrary(sandwich)\nlibrary(lmtest)\ncoeftest(model, vcov = vcovHC(model, type = "${hcType}"))`;
        }
        return cmd;
      case 'fe':
        const vcovArg = options?.cluster ? `, vcov = ~${options.cluster}` : `, vcov = "iid"`;
        return `library(fixest)\nfe_model <- feols(${yVar} ~ ${xVars.join(' + ')} | ${options?.entity}, data = df${vcovArg})`;
      case 'quantile':
        const tauR = options?.tau ?? 0.5;
        return `library(quantreg)\nqr_model <- rq(${yVar} ~ ${xVars.join(' + ')}, tau = ${tauR}, data = df)\nsummary(qr_model, se = "boot")`;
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
        const xList = xVars.map(v => `'${v}'`).join(', ');
        let code = `import statsmodels.api as sm\n\nY = df['${yVar}']\nX = df[[${xList}]]\nX = sm.add_constant(X)\n\nmodel = sm.OLS(Y, X)\n`;
        if (options?.cluster) code += `results = model.fit(cov_type='cluster', cov_kwds={'groups': df['${options.cluster}']})`;
        else if (options?.robust) code += `results = model.fit(cov_type='${options.seType || 'HC1'}')`;
        else code += `results = model.fit()`;
        code += `\nprint(results.summary())`;
        return code;
      case 'fe':
        const fitArgs = options?.cluster
          ? `cov_type='clustered', clusters=df['${options.cluster}']`
          : options?.robust ? `cov_type='robust'` : `cov_type='unadjusted'`;
        return `from linearmodels import PanelOLS\n\n# Entity and Time indices must be set\ndf = df.set_index(['${options?.entity}', '${options?.time}'])\nmodel = PanelOLS(df['${yVar}'], df[[${xVars.map(v => `'${v}'`).join(', ')}]], entity_effects=True)\nresults = model.fit(${fitArgs})\nprint(results)`;
      case 'quantile':
        const tauPy = options?.tau ?? 0.5;
        const xListQ = xVars.map(v => `'${v}'`).join(', ');
        return `import statsmodels.formula.api as smf\n\nmodel = smf.quantreg('${yVar} ~ ${xVars.join(' + ')}', df)\nresults = model.fit(q=${tauPy})\nprint(results.summary())`;
      case 'arima':
        const [p, d, q] = options?.orders || [1, 1, 1];
        return `from statsmodels.tsa.arima.model import ARIMA\n\nmodel = ARIMA(df['${yVar}'], order=(${p}, ${d}, ${q}))\nresults = model.fit()\nprint(results.summary())`;
      default:
        return '';
    }
  };

  const stataCode = `import delimited "${safeFilePath}", clear\n\n${getStataCode()}`;
  const rCode = `df <- read.csv(file.choose(), check.names = FALSE)\ndata <- df\n\n${getRCode()}`;
  const pythonCode = `import pandas as pd\ndf = pd.read_csv("${safeFilePath}")\n\n${getPythonCode()}`;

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
          estimator={modelType}
          outcome={yVar}
          predictors={xVars}
          robust={options?.robust}
          clusterVar={options?.cluster}
        />
        <ReplicationCodeAgent
          language="r"
          code={rCode}
          estimator={modelType}
          outcome={yVar}
          predictors={xVars}
          robust={options?.robust}
          clusterVar={options?.cluster}
        />
        <ReplicationCodeAgent
          language="python"
          code={pythonCode}
          estimator={modelType}
          outcome={yVar}
          predictors={xVars}
          robust={options?.robust}
          clusterVar={options?.cluster}
        />
      </div>
      
      <p className="text-[9px] text-slate-400 font-serif italic text-center">
        "Transition from AI-guided clicks to industry-standard reproducible scripts."
      </p>
    </div>
  );
};
