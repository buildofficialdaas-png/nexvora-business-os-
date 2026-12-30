import React, { useMemo, useState, useEffect } from 'react';
import { Target, TrendingUp, CheckCircle2, AlertTriangle, ArrowRight, Clock, ShieldCheck, Zap } from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { generateStrategicInsights } from '../services/businessIntelligenceService';
import { queryProjectTaskLedgers, saveProjectTaskLedger, ProjectTaskLedgerRecord } from '../services/projectMemoryService';
import { runDailyGrowthScanner } from '../services/dailyGrowthScanner';
import { PageHeader, KpiCard, StatusBadge } from './ui/DesignSystem';
import { formatInr } from '../lib/indiaBusiness';

interface GrowthInsightsDashboardProps {
  onNavigateModule?: (moduleKey: string) => void;
}

const mapActionToModuleKey = (actionKey?: string): string => {
  if (!actionKey) return 'invoices';
  if (actionKey.includes('inventory') || actionKey.includes('restock')) return 'inventory';
  if (actionKey.includes('receivable') || actionKey.includes('invoice') || actionKey.includes('collect')) return 'invoices';
  if (actionKey.includes('lead') || actionKey.includes('crm') || actionKey.includes('followup')) return 'crm';
  if (actionKey.includes('handover') || actionKey.includes('staff') || actionKey.includes('workforce')) return 'workforce';
  return 'invoices';
};

export const GrowthInsightsDashboard: React.FC<GrowthInsightsDashboardProps> = ({ onNavigateModule }) => {
  const { records, activeWorkspace, securityContext, notify, notifyError } = useTenant();
  const [tasks, setTasks] = useState<ProjectTaskLedgerRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);

  // 1. Fetch Insights (Deterministic)
  const insights = useMemo(() => {
    if (!activeWorkspace) return [];
    return generateStrategicInsights(records, activeWorkspace.workspaceId);
  }, [records, activeWorkspace]);

  // 2. Fetch Growth Tasks (Persisted)
  const refreshTasks = () => {
    if (!securityContext) return;
    setLoading(true);
    queryProjectTaskLedgers(securityContext, { status: 'planned' })
      .then(setTasks)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    refreshTasks();
  }, [securityContext]);

  const handleRunScanner = async () => {
    if (!securityContext) return;
    setScanning(true);
    try {
      const result = await runDailyGrowthScanner(securityContext, records);
      if (result.tasksCreated > 0) {
        notify('info', 'Growth Scan Complete', `Identified ${result.newInsightsCount} insights and created ${result.tasksCreated} actionable tasks.`);
        refreshTasks();
      } else {
        notify('info', 'Growth Scan Complete', 'No new growth opportunities detected since last scan.');
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setScanning(false);
    }
  };

  const handleUpdateTaskStatus = async (task: ProjectTaskLedgerRecord, status: 'verified_complete' | 'failed') => {
    if (!securityContext) return;
    try {
      await saveProjectTaskLedger(securityContext, {
        taskId: task.taskId,
        title: task.title,
        description: task.description,
        status: status,
        evidence: task.evidence,
        changedFiles: task.changedFiles,
        testResults: {
            passed: status === 'verified_complete',
            summary: `Owner marked growth action as ${status === 'verified_complete' ? 'successful' : 'unsuccessful'}.`
        }
      });
      setTasks(prev => prev.filter(t => t.taskId !== task.taskId));
      notify('info', 'Task Ledger Updated', `Growth action status synchronized.`);
    } catch (err) {
      notifyError(err);
    }
  };

  const dataQualityScore = useMemo(() => {
    if (!records || records.length === 0) return null;
    const validCount = records.filter(
      (r) => Boolean(r.code?.trim()) && Boolean(r.title?.trim()) && Boolean(r.status?.trim()) && Boolean(r.dateIso?.trim())
    ).length;
    return Math.round((validCount / records.length) * 100);
  }, [records]);

  if (!activeWorkspace) return null;

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <PageHeader 
        title="Business Growth & Operational Advisor" 
        description="Data-driven insights to optimize revenue, control costs, and scale operations." 
        actions={
          <button
            onClick={handleRunScanner}
            disabled={scanning}
            className="px-4 py-2 text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg flex items-center gap-2 transition-all shadow-md active:scale-95 disabled:opacity-50"
          >
            {scanning ? <Clock className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
            <span>{scanning ? 'Scanning Workspace...' : 'Scan for Opportunities'}</span>
          </button>
        }
      />
      
      {/* 1. Automated Business Health Pulse */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <KpiCard 
          label="Growth Insights" 
          value={insights.length} 
          sublabel="Deterministic data findings"
          tone={insights.length > 0 ? 'amber' : 'emerald'} 
        />
        <KpiCard 
          label="Pending Growth Actions" 
          value={tasks.length} 
          sublabel="In Project Ledger"
          tone="sky" 
        />
        <KpiCard 
          label="Data Quality Score" 
          value={dataQualityScore === null ? '0%' : `${dataQualityScore}%`} 
          sublabel={dataQualityScore === null ? 'No records recorded yet' : `Audited across ${records.length} records`}
          tone={dataQualityScore !== null && dataQualityScore >= 80 ? 'emerald' : 'amber'} 
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mt-4">
        {/* Left Column: Real-time Insights */}
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2 px-1">
            <Zap className="w-5 h-5 text-amber-500" />
            Detected Opportunities & Risks
          </h2>
          
          {insights.length === 0 ? (
            <div className="p-12 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-center">
              <ShieldCheck className="w-10 h-10 text-emerald-500 mx-auto mb-3 opacity-50" />
              <p className="text-slate-500 text-sm">No critical operational risks or growth gaps detected.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {insights.map(insight => (
                <div key={insight.insightId} className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm hover:border-indigo-500/30 transition-all">
                  <div className="flex justify-between items-start mb-2">
                    <StatusBadge status={insight.severity.toUpperCase() as any} />
                    <span className="text-[10px] font-mono text-slate-400 uppercase tracking-tighter">{insight.category}</span>
                  </div>
                  <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm mb-1">{insight.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-4">{insight.summary}</p>
                  
                  <div className="bg-slate-50 dark:bg-slate-800/50 p-3 rounded-lg border border-slate-100 dark:border-slate-800 mb-4">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block mb-2">Evidence Summary</span>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-300 mb-3">{insight.evidence}</p>
                    
                    {insight.dataPoints && insight.dataPoints.length > 0 && (
                      <div className="space-y-2 mt-2 pt-2 border-t border-slate-200/50 dark:border-slate-700/50">
                        <span className="text-[9px] text-slate-400 uppercase font-bold block">Performance Trend (4m)</span>
                        <div className="flex items-end gap-1 h-12 pt-2">
                          {insight.dataPoints.map((dp, idx) => {
                            const maxVal = Math.max(...insight.dataPoints!.map(d => d.value), 1);
                            const height = (dp.value / maxVal) * 100;
                            return (
                              <div key={idx} className="flex-1 flex flex-col items-center gap-1 group/bar">
                                <div 
                                  className={`w-full rounded-t-sm transition-all duration-500 ${insight.category === 'revenue' ? 'bg-emerald-500/40 group-hover/bar:bg-emerald-500/60' : 'bg-rose-500/40 group-hover/bar:bg-rose-500/60'}`}
                                  style={{ height: `${Math.max(4, height)}%` }}
                                  title={`${dp.label}: ${formatInr(dp.value)}`}
                                />
                                <span className="text-[8px] text-slate-400 font-mono">{dp.label}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {insight.recommendedActionKey && (
                    <button
                      type="button"
                      onClick={() => onNavigateModule?.(mapActionToModuleKey(insight.recommendedActionKey))}
                      className="flex items-center gap-2 text-xs font-semibold text-indigo-500 hover:text-indigo-600 cursor-pointer group bg-transparent border-0 p-0"
                    >
                      <span>Jump to linked workflow</span>
                      <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Column: Growth Action Ledger */}
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2 px-1">
            <TrendingUp className="w-5 h-5 text-indigo-500" />
            Growth Advisor Plan
          </h2>
          
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex items-center justify-between">
               <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Active Advisor Tasks</span>
               {loading && <Clock className="w-3 h-3 animate-spin text-slate-400" />}
            </div>

            {tasks.length === 0 ? (
                <div className="p-12 text-center">
                    <p className="text-sm text-slate-500">Run the "Growth Advisor" from the dashboard to generate actionable tasks.</p>
                </div>
            ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {tasks.map(task => (
                        <div key={task.taskId} className="p-5 hover:bg-slate-50/50 dark:hover:bg-slate-800/20 transition-colors">
                            <div className="flex justify-between items-start gap-4 mb-3">
                                <div>
                                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{task.title}</p>
                                    <p className="text-[11px] text-slate-500 mt-1 leading-relaxed line-clamp-3">{task.description}</p>
                                </div>
                                <div className="flex shrink-0 gap-1.5 mt-1">
                                    <button 
                                      onClick={() => handleUpdateTaskStatus(task, 'verified_complete')} 
                                      className="p-1.5 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 rounded border border-emerald-100 dark:border-emerald-500/20 hover:bg-emerald-100 transition-colors"
                                      title="Mark as Success"
                                    >
                                        <CheckCircle2 className="w-4 h-4" />
                                    </button>
                                    <button 
                                      onClick={() => handleUpdateTaskStatus(task, 'failed')} 
                                      className="p-1.5 bg-rose-50 dark:bg-rose-500/10 text-rose-600 rounded border border-rose-100 dark:border-rose-500/20 hover:bg-rose-100 transition-colors"
                                      title="Mark as Unsuccessful"
                                    >
                                        <AlertTriangle className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                            
                            <div className="flex items-center gap-3 mt-4 pt-4 border-t border-slate-50 dark:border-slate-800/50">
                                <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono">
                                    <Clock className="w-3 h-3" />
                                    <span>Plan Generated: {new Date(task.createdAt?.seconds * 1000 || Date.now()).toLocaleDateString()}</span>
                                </div>
                                <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono">
                                    <Target className="w-3 h-3" />
                                    <span>Goal: {task.claimType}</span>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

