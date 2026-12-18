import React, { useState } from 'react';
import { Check, Code2, Copy } from 'lucide-react';
import { CanonicalAnalysisSpec } from '../../lib/replication/analysisSpec';
import { ReplicationCodeAgent } from './ReplicationCodeAgent';

export type CodeLanguage = 'R' | 'Stata' | 'Python';

interface CodeExportPanelProps {
  title: string;
  code: Record<CodeLanguage, string>;
  spec: CanonicalAnalysisSpec;
}

export default function CodeExportPanel({ title, code, spec }: CodeExportPanelProps) {
  const [language, setLanguage] = useState<CodeLanguage>('R');
  const [copied, setCopied] = useState(false);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code[language]);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (error) {
      console.error('Could not copy the replication code:', error);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-slate-950 text-slate-100 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 py-3">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
          <Code2 className="h-4 w-4 text-indigo-300" /> {title}
        </h3>
        <div className="flex items-center gap-2">
          {(['R', 'Stata', 'Python'] as const).map(item => (
            <button
              type="button"
              key={item}
              onClick={() => { setLanguage(item); setCopied(false); }}
              className={`rounded px-2.5 py-1 text-[10px] font-bold ${language === item ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
            >
              {item}
            </button>
          ))}
          <button type="button" onClick={copyCode} className="rounded bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700" title="Copy code">
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
      <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap p-4 text-[11px] leading-relaxed text-slate-200"><code>{code[language]}</code></pre>
      <div className="px-4 pb-4">
        <ReplicationCodeAgent
          language={language === 'R' ? 'r' : language === 'Stata' ? 'stata' : 'python'}
          code={code[language]}
          spec={spec}
        />
      </div>
      <p className="border-t border-slate-800 px-4 py-2 text-[10px] text-slate-400">R scripts prompt you to choose a CSV. Stata and Python scripts use the dataset filename shown in the code.</p>
    </section>
  );
}
