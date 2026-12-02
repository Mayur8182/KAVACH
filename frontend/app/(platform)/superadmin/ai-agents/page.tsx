'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  Play,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { PromptDialog } from '@/components/ui/PromptDialog';
import { toast } from '@/lib/toast';

export default function SuperAdminAIAgentsPage() {
  const [overview, setOverview] = useState<any>(null);
  const [agents, setAgents] = useState<any[]>([]);
  const [executions, setExecutions] = useState<any[]>([]);
  const [providersData, setProvidersData] = useState<any>(null);

  // Routing form state
  const [primaryProvider, setPrimaryProvider] = useState('auto');
  const [groqModel, setGroqModel] = useState('openai/gpt-oss-120b');
  const [openrouterModel, setOpenrouterModel] = useState('openrouter/free');
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash-lite');
  const [savingRouting, setSavingRouting] = useState(false);

  // Live Inference Probe state
  const [probeProvider, setProbeProvider] = useState('groq');
  const [probePrompt, setProbePrompt] = useState(
    'Briefly explain why OPA deterministic policy checks must sit in front of autonomous AI agents.'
  );
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<any>(null);
  const [probeError, setProbeError] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [killTargetId, setKillTargetId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, reg, execs, prov] = await Promise.all([
        api.superadmin.getAiAgentsOverview(),
        api.superadmin.getAiAgentRegistry(),
        api.superadmin.listAgentExecutions({ limit: 30 }),
        api.superadmin.getAiProvidersStatus().catch(() => null),
      ]);
      setOverview(ov);
      setAgents(reg?.agents || []);
      setExecutions(execs?.executions || []);
      if (prov) {
        setProvidersData(prov);
        if (prov.routing) {
          setPrimaryProvider(prov.routing.primary_provider || 'auto');
          setGroqModel(prov.routing.groq_model || 'openai/gpt-oss-120b');
          setOpenrouterModel(prov.routing.openrouter_model || 'openrouter/free');
          setGeminiModel(prov.routing.gemini_model || 'gemini-2.5-flash-lite');
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load AI Agent governance telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveRouting = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRouting(true);
    try {
      await api.superadmin.updateAiProviderRouting({
        primary_provider: primaryProvider,
        groq_model: groqModel,
        openrouter_model: openrouterModel,
        gemini_model: geminiModel,
      });
      toast.success('LLM routing configuration persisted to database.');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save routing configuration.');
    } finally {
      setSavingRouting(false);
    }
  };

  const handleRunLiveProbe = async () => {
    if (!probePrompt.trim()) return;
    setProbing(true);
    setProbeError(null);
    setProbeResult(null);
    try {
      const res = await api.superadmin.testAiProvider({
        provider: probeProvider,
        prompt: probePrompt.trim(),
      });
      setProbeResult(res);
      toast.success(`Live inference verified via ${res?.provider} (${res?.latency_ms}ms)`);
    } catch (err: any) {
      setProbeError(err?.message || 'Live provider test failed.');
      toast.error(err?.message || 'Live provider test failed.');
    } finally {
      setProbing(false);
    }
  };

  const handleConfirmKill = async (reason: string) => {
    if (!killTargetId) return;
    try {
      const res = await api.superadmin.killAgentExecution(killTargetId, reason);
      toast.success(res?.message || 'Agent session terminated deterministically.');
      setKillTargetId(null);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to kill agent execution.');
    }
  };

  const providersList: any[] = providersData?.providers || [];

  return (
    <SuperAdminShell
      title="AI Agents, LLM Gateway & MCP Governance"
      subtitle="Configure Groq, OpenRouter & Gemini routing, probe live model inference, and enforce kill-switches"
      actions={
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Probe All
        </button>
      }
    >
      <div className="space-y-6 animate-fadeIn">
        {error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">{error}</div>
        )}

        {/* Overview Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 kv-tabular">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="text-xs text-slate-500">Total Governed Sessions</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{loading ? '—' : overview?.total_sessions ?? 0}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="text-xs text-slate-500">Active Sessions</div>
            <div className="text-2xl font-bold text-emerald-700 mt-1">{loading ? '—' : overview?.active_sessions ?? 0}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="text-xs text-slate-500">LLM Providers Operational</div>
            <div className="text-2xl font-bold text-indigo-700 mt-1">
              {loading ? '—' : `${providersList.filter((p) => p.status === 'OPERATIONAL').length} / ${providersList.length || 4}`}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="text-xs text-slate-500">MCP Tool Invocations</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{loading ? '—' : overview?.total_mcp_tool_calls ?? 0}</div>
          </div>
        </div>

        {/* Multi-Provider LLM Gateway Control Panel (Groq · OpenRouter · Gemini · Ollama) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Cpu className="w-4 h-4 text-indigo-600" />
                <span>Multi-Provider LLM Gateway (Groq · OpenRouter · Gemini)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live HTTP health checks and DB-persisted model routing powering autonomous security agents, RAG assistant, AutoFix &amp; QA.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px] font-semibold">
              Primary: {primaryProvider.toUpperCase()}
            </span>
          </div>

          {/* Provider Status Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 kv-tabular">
            {providersList.map((p) => {
              const ok = p.status === 'OPERATIONAL';
              const authErr = p.status === 'AUTH FAILED';
              return (
                <div
                  key={p.provider}
                  className={`p-3.5 rounded-xl border space-y-2 ${
                    ok
                      ? 'bg-emerald-50/40 border-emerald-200'
                      : authErr
                      ? 'bg-amber-50/50 border-amber-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{p.label}</span>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[9.5px] font-bold ${
                        ok
                          ? 'bg-emerald-100 text-emerald-800'
                          : authErr
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 truncate">
                    Model: {p.active_model || '—'}
                  </div>
                  <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-500">
                    <span>Key: {p.masked_key || 'Not set'}</span>
                    <span>{p.latency_ms != null ? `${p.latency_ms}ms` : '—'}</span>
                  </div>
                  {p.models_count != null && (
                    <div className="text-[10.5px] text-emerald-700 font-semibold">
                      {p.models_count} models reachable live
                    </div>
                  )}
                  {p.error && (
                    <div className="text-[10.5px] text-rose-700 leading-snug line-clamp-2">{p.error}</div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Routing Form + Live Inference Test */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-slate-100">
            <form onSubmit={handleSaveRouting} className="lg:col-span-6 space-y-3">
              <div className="text-xs font-bold text-slate-900">Active Routing &amp; Default Models</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Primary Strategy</label>
                  <select
                    value={primaryProvider}
                    onChange={(e) => setPrimaryProvider(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 min-h-[36px]"
                  >
                    <option value="auto">Auto Failover (Groq → OpenRouter → Gemini)</option>
                    <option value="groq">Groq First</option>
                    <option value="openrouter">OpenRouter First</option>
                    <option value="gemini">Google Gemini First</option>
                    <option value="ollama">Local Ollama First</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Groq Active Model</label>
                  <select
                    value={groqModel}
                    onChange={(e) => setGroqModel(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 min-h-[36px] font-mono"
                  >
                    {(providersList.find((x) => x.provider === 'groq')?.models?.length
                      ? providersList.find((x) => x.provider === 'groq').models
                      : ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']
                    ).map((m: string) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">OpenRouter Active Model</label>
                  <select
                    value={openrouterModel}
                    onChange={(e) => setOpenrouterModel(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 min-h-[36px] font-mono"
                  >
                    {(providersList.find((x) => x.provider === 'openrouter')?.models?.length
                      ? providersList.find((x) => x.provider === 'openrouter').models
                      : ['openrouter/free', 'google/gemini-2.0-flash-001', 'openai/gpt-4o-mini']
                    ).map((m: string) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Gemini Active Model</label>
                  <select
                    value={geminiModel}
                    onChange={(e) => setGeminiModel(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 min-h-[36px] font-mono"
                  >
                    {(providersList.find((x) => x.provider === 'gemini')?.models?.length
                      ? providersList.find((x) => x.provider === 'gemini').models
                      : ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash']
                    ).map((m: string) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingRouting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingRouting ? 'Saving...' : 'Save Routing Config'}</span>
              </button>
            </form>

            {/* Live Inference Diagnostic */}
            <div className="lg:col-span-6 space-y-3 bg-slate-50/70 border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600" /> Live Inference Diagnostic Probe
                </span>
                <select
                  value={probeProvider}
                  onChange={(e) => setProbeProvider(e.target.value)}
                  className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white text-slate-800 min-h-[30px]"
                >
                  <option value="groq">Groq</option>
                  <option value="openrouter">OpenRouter</option>
                  <option value="gemini">Gemini</option>
                  <option value="auto">Auto Failover</option>
                </select>
              </div>

              <textarea
                rows={2}
                value={probePrompt}
                onChange={(e) => setProbePrompt(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
              />

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleRunLiveProbe}
                  disabled={probing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{probing ? 'Running Inference...' : 'Test Live Provider'}</span>
                </button>
                {probeResult && (
                  <span className="text-[11px] font-mono text-emerald-700 font-semibold">
                    {probeResult.provider} · {probeResult.model} · {probeResult.latency_ms}ms
                  </span>
                )}
              </div>

              {probeError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-mono text-rose-800">
                  {probeError}
                </div>
              )}

              {(probeResult?.content || probeResult?.reasoning) && (
                <div className="p-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 leading-relaxed max-h-36 overflow-y-auto whitespace-pre-wrap">
                  {probeResult.content || probeResult.reasoning}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Agent Capability Registry */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <h2 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
            <Bot className="w-4 h-4 text-indigo-600" /> Specialist Security Agents Registry
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {agents.map((ag) => (
              <div key={ag.name} className="p-3 rounded-lg border border-slate-200 bg-slate-50/50">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 truncate">{ag.label}</span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-mono text-[9.5px] font-bold">
                    {ag.status}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1 line-clamp-2">{ag.role}</div>
                <div className="text-[10px] font-mono text-slate-400 mt-1.5">Risk Tier: {ag.risk_level}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Governed Executions Table */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600" /> Live &amp; Historical Agent Sessions
            </h2>
          </div>

          {executions.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              No AI agent governance sessions recorded yet. Sessions appear when agents run MCP tools.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-5 py-3">Session ID</th>
                    <th className="px-4 py-3">Agent / Project</th>
                    <th className="px-4 py-3">Environment</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Started</th>
                    <th className="px-5 py-3 text-right">Kill Switch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {executions.map((ex) => {
                    const isRevoked = (ex.status || '').toUpperCase() === 'REVOKED';
                    const isCompleted = (ex.status || '').toUpperCase() === 'COMPLETED';
                    return (
                      <tr key={ex.id} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3.5 font-mono text-slate-900">{ex.id.slice(0, 12)}...</td>
                        <td className="px-4 py-3.5 font-mono text-slate-600">
                          {ex.agent_id?.slice(0, 8)} · {ex.project_id?.slice(0, 8)}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-700">{ex.environment}</td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                              isRevoked
                                ? 'bg-rose-50 text-rose-700'
                                : isCompleted
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {isRevoked ? <XCircle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                            {ex.status}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-500">
                          {ex.started_at ? new Date(ex.started_at).toLocaleString() : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {!isRevoked && !isCompleted && (
                            <button
                              type="button"
                              onClick={() => setKillTargetId(ex.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold hover:bg-rose-100"
                            >
                              <ShieldAlert className="w-3 h-3" /> Terminate
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <PromptDialog
        isOpen={Boolean(killTargetId)}
        title="Deterministic Agent Kill-Switch"
        description="Immediately terminate this AI agent session and emit an immutable revocation audit event."
        label="Mandatory Revocation Reason"
        defaultValue="Emergency policy enforcement by SuperAdmin"
        placeholder="Reason for terminating agent session..."
        minLength={3}
        confirmLabel="Terminate Agent Session"
        tone="danger"
        onSubmit={handleConfirmKill}
        onCancel={() => setKillTargetId(null)}
      />
    </SuperAdminShell>
  );
}
