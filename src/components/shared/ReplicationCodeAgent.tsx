import React from 'react';
import { CheckCircle2, CircleAlert, ShieldCheck } from 'lucide-react';
import { auditReplicationCode, ReplicationLanguage } from '../../lib/replication/codeAudit';

interface ReplicationCodeAgentProps {
  language: ReplicationLanguage;
  code: string;
  estimator: string;
  outcome?: string;
  predictors?: string[];
  robust?: boolean;
  clusterVar?: string;
}

export const ReplicationCodeAgent: React.FC<ReplicationCodeAgentProps> = (props) => {
  const checks = auditReplicationCode(props);
  const passedCount = checks.filter(check => check.passed).length;
  const allPassed = checks.length > 0 && passedCount === checks.length;
  const languageName = props.language === 'r' ? 'R' : props.language === 'python' ? 'Python' : 'Stata';

  return (
    <section className="mt-4 rounded-xl border border-slate-700 bg-slate-900/80 p-4 text-slate-100" aria-label={`${languageName} replication code checks`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-cyan-300" />
          <h4 className="text-[11px] font-bold uppercase tracking-wider">Replication Code Agent · {languageName}</h4>
        </div>
        <span className={`rounded-full px-2 py-1 text-[9px] font-bold uppercase ${allPassed ? 'bg-emerald-950 text-emerald-300' : 'bg-amber-950 text-amber-300'}`}>
          Static checks {passedCount}/{checks.length}
        </span>
      </div>

      <ul className="mt-3 space-y-2">
        {checks.map((check) => (
          <li key={check.label} className="flex items-start gap-2 text-[10px] leading-relaxed">
            {check.passed
              ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              : <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />}
            <span><strong>{check.label}:</strong> {check.detail}</span>
          </li>
        ))}
      </ul>

      <p className="mt-3 border-t border-slate-700 pt-2 text-[9px] leading-relaxed text-slate-400">
        This local check scans the script text. It does not execute the code or certify that the other software reproduces the app’s numerical results.
      </p>
    </section>
  );
};
