'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Check,
  Play,
  GitBranch,
  GitPullRequest,
  Sparkles,
  Shield,
  ExternalLink,
  Loader2,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Box,
  Database,
  FileCode2,
  Server,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import {
  ACCENT,
  SEV_STYLES,
  STATUS_STYLES,
  TARGET_LABEL,
  TYPE_LABEL,
  type ContainerLayerItem,
  type ContainerRepoDiscovery,
  type ContainerTargetConfig,
  type ContainerWorkspaceFinding,
  type ContainerWorkspaceScan,
} from './containerTypes';

/* ============================================================================
 * 1. RUN CONTAINER SCAN MODAL POPUP (Modeled after Code Security Run Scan Popup)
 * ==========================================================================*/

interface RunScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string | null;
  repositoryId: string | null;
  config: ContainerTargetConfig;
  repository: ContainerRepoDiscovery;
  tools: Record<string, boolean>;
  onScanComplete: () => Promise<void>;
  onOpenFinding: (finding: ContainerWorkspaceFinding) => void;
}

export const RunContainerScanModal: React.FC<RunScanModalProps> = ({
  isOpen,
  onClose,
  projectId,
  repositoryId,
  config,
  repository,
  tools,
  onScanComplete,
  onOpenFinding,
}) => {
  const [stage, setStage] = useState<'config' | 'running' | 'done'>('config');
  const [targets, setTargets] = useState(config.targets);
  const [imageRef, setImageRef] = useState(config.image_ref || '');
  const [registryProvider, setRegistryProvider] = useState(config.registry_provider || 'Docker Hub');
  const [registryRepo, setRegistryRepo] = useState(config.registry_repo || '');
  const [dockerfilePath, setDockerfilePath] = useState(config.dockerfile_path || 'Dockerfile');
  const [k8sPath, setK8sPath] = useState(config.k8s_path || 'k8s/');
  const [checks, setChecks] = useState(config.checks);
  const [showInlineInput, setShowInlineInput] = useState(false);
  const [inlineDockerfile, setInlineDockerfile] = useState('');
  const [inlineK8s, setInlineK8s] = useState('');

  const [scanJob, setScanJob] = useState<ContainerWorkspaceScan | null>(null);
  const [scanFindings, setScanFindings] = useState<ContainerWorkspaceFinding[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [logsExpanded, setLogsExpanded] = useState(false);
  const [savingOnly, setSavingOnly] = useState(false);
  const abortRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      setTargets(config.targets);
      setImageRef(config.image_ref || '');
      setRegistryProvider(config.registry_provider || 'Docker Hub');
      setRegistryRepo(config.registry_repo || '');
      setDockerfilePath(config.dockerfile_path || repository.dockerfiles[0] || 'Dockerfile');
      setK8sPath(config.k8s_path || repository.k8s_files[0] || 'k8s/');
      setChecks(config.checks);
      setStage('config');
      setErrorMsg(null);
      setScanJob(null);
      abortRef.current = false;
    }
    return () => {
      abortRef.current = true;
    };
  }, [isOpen, config, repository]);

  if (!isOpen) return null;

  const selectedTargetsCount = Object.values(targets).filter(Boolean).length;
  const checksEnabledCount = Object.values(checks).filter(Boolean).length;

  const buildPayload = () => ({
    project_id: projectId || undefined,
    repository_id: repositoryId || undefined,
    targets,
    image_ref: imageRef.trim(),
    registry_provider: registryProvider,
    registry_repo: registryRepo.trim(),
    dockerfile_path: dockerfilePath.trim() || 'Dockerfile',
    k8s_path: k8sPath.trim() || 'k8s/',
    checks,
    ...(showInlineInput && inlineDockerfile.trim() ? { inline_dockerfile: inlineDockerfile } : {}),
    ...(showInlineInput && inlineK8s.trim() ? { inline_k8s: inlineK8s } : {}),
  });

  const handleSaveOnly = async () => {
    setSavingOnly(true);
    setErrorMsg(null);
    try {
      await api.containers.workspace.saveConfig(buildPayload());
      await onScanComplete();
      onClose();
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to save configuration');
    } finally {
      setSavingOnly(false);
    }
  };

  const handleStartScan = async () => {
    if (selectedTargetsCount === 0 || checksEnabledCount === 0) return;
    setErrorMsg(null);
    setStage('running');
    abortRef.current = false;

    try {
      const triggered: ContainerWorkspaceScan = await api.containers.workspace.triggerScan(buildPayload());
      setScanJob(triggered);

      // Poll real backend worker until terminal status
      for (let i = 0; i < 120; i++) {
        if (abortRef.current) break;
        await new Promise((r) => setTimeout(r, 1100));
        if (abortRef.current) break;

        const polled: ContainerWorkspaceScan = await api.containers.workspace.scanStatus(triggered.id);
        setScanJob(polled);

        if (polled.status === 'COMPLETED' || polled.status === 'FAILED' || polled.status === 'CANCELLED') {
          if (polled.status === 'FAILED') {
            setErrorMsg(polled.error_message || 'Container scan failed');
          }
          await onScanComplete();
          const st = await api.containers.workspace.state({ projectId, repositoryId }).catch(() => null);
          if (st?.findings) setScanFindings(st.findings);
          setStage('done');
          return;
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to execute container scan');
      setStage('config');
    }
  };

  const handleCancelScan = async () => {
    abortRef.current = true;
    if (scanJob?.id) {
      await api.containers.workspace.cancelScan(scanJob.id).catch(() => null);
    }
    setStage('config');
  };

  const targetDefs = [
    { key: 'image' as const, label: 'Docker image', hint: 'Scan OS & app packages (e.g. nginx:1.27)', icon: Box },
    { key: 'registry' as const, label: 'Container registry', hint: 'Docker Hub, AWS ECR or GHCR', icon: Database },
    { key: 'dockerfile' as const, label: 'Dockerfile', hint: 'Connected repo build instructions', icon: FileCode2 },
    { key: 'k8s' as const, label: 'Kubernetes YAML', hint: 'Deployment & pod manifests', icon: Server, optional: true },
  ];

  const checkDefs = [
    { key: 'cve' as const, label: 'Vulnerability scanning (CVEs)', desc: 'Known OS & dependency CVEs via Syft/Trivy + OSV', applies: 'Image' },
    { key: 'dockerfile' as const, label: 'Dockerfile security', desc: 'Root USER, curl|bash, unpinned stages & Checkov rules', applies: 'Dockerfile' },
    { key: 'misconfig' as const, label: 'Container misconfigurations', desc: 'Privileged mode, runAsNonRoot, host namespaces & limits', applies: 'K8s YAML' },
    { key: 'secrets' as const, label: 'Exposed secrets', desc: 'Credentials in image ENV layers, Dockerfiles & manifests', applies: 'All' },
    { key: 'base' as const, label: 'Base image security', desc: 'Mutable :latest tags & unpinned digests', applies: 'Image, DF' },
  ];

  const sevBreakdown = ['Critical', 'High', 'Medium', 'Low'].map((s) => ({
    label: s,
    dot: SEV_STYLES[s as keyof typeof SEV_STYLES].dot,
    n: scanFindings.filter((f) => f.severity === s).length,
  }));

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,18,34,0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1100,
        padding: '16px',
      }}
    >
      <div
        role="dialog"
        aria-label="Run container security scan"
        style={{
          width: '660px',
          maxWidth: '96vw',
          maxHeight: '90vh',
          background: '#FFFFFF',
          borderRadius: '14px',
          boxShadow: '0 24px 60px rgba(15,18,34,0.18), 0 2px 6px rgba(15,18,34,0.06)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', padding: '18px 22px 14px', borderBottom: '1px solid #EEF0F5' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#0F1222' }}>
              {stage === 'config' && 'Run container security scan'}
              {stage === 'running' && 'Scanning container targets...'}
              {stage === 'done' && (scanJob?.status === 'FAILED' ? 'Container scan failed' : 'Container scan complete')}
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#5B6175' }}>
              {stage === 'config' && 'Configure targets, repository files and deterministic security checks'}
              {stage === 'running' && (scanJob?.current_step || 'Executing security scanners')}
              {stage === 'done' && `${scanJob?.findings_count || 0} real findings persisted to workspace`}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{ width: '30px', height: '30px', border: 0, background: 'transparent', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5B6175', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* STAGE: CONFIG */}
        {stage === 'config' && (
          <>
            <div style={{ flex: 1, overflowY: 'auto', padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {errorMsg && (
                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#FDE8E8', border: '1px solid #F9C6C6', color: '#B42318', fontSize: '12.5px', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Repo banner */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', border: '1px solid #E6E8EF', borderRadius: '10px', background: '#FAFBFD' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <GitBranch size={15} color="#0F1222" />
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F1222', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {repository.connected && repository.repository_name ? repository.repository_name : 'Local Workspace (No GitHub Repo Linked)'}
                  </div>
                </div>
                <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#5B6175', background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '6px', padding: '2px 8px' }}>
                  {repository.branch || 'main'}
                </span>
              </div>

              {/* Targets selector */}
              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '8px' }}>
                  Target type
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '8px' }}>
                  {targetDefs.map((t) => {
                    const Icon = t.icon;
                    const active = targets[t.key];
                    return (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setTargets((p) => ({ ...p, [t.key]: !p[t.key] }))}
                        style={{
                          textAlign: 'left',
                          padding: '10px 12px',
                          borderRadius: '10px',
                          border: active ? '1.5px solid #0F1222' : '1px solid #E6E8EF',
                          background: active ? '#FAFBFD' : '#FFFFFF',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '10px',
                        }}
                      >
                        <div style={{ display: 'flex', gap: '9px', minWidth: 0 }}>
                          <Icon size={16} color={active ? '#0F1222' : '#5B6175'} style={{ flexShrink: 0, marginTop: '2px' }} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F1222', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              {t.label}
                              {t.optional && <span style={{ fontSize: '10px', fontWeight: 600, color: '#5B6175', background: '#F0F1F6', padding: '1px 5px', borderRadius: '4px' }}>Optional</span>}
                            </div>
                            <div style={{ fontSize: '11.5px', color: '#5B6175', marginTop: '2px' }}>{t.hint}</div>
                          </div>
                        </div>
                        <span style={{
                          width: '16px',
                          height: '16px',
                          borderRadius: '50%',
                          flexShrink: 0,
                          marginTop: '2px',
                          background: active ? '#111322' : 'transparent',
                          border: active ? 'none' : '1.5px solid #CBD0DD',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}>
                          {active && <Check size={10} color="#fff" strokeWidth={3} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Target Details Inputs */}
              <div style={{ border: '1px solid #E6E8EF', borderRadius: '10px', overflow: 'hidden' }}>
                <div style={{ padding: '8px 14px', background: '#FAFBFD', fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>
                  Target details
                </div>
                {targets.image && (
                  <div style={{ padding: '10px 14px', borderTop: '1px solid #EEF0F5', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0F1222', width: '130px', flexShrink: 0 }}>Container image</span>
                    <input
                      value={imageRef}
                      onChange={(e) => setImageRef(e.target.value)}
                      placeholder="e.g. nginx:1.27 or alpine:3.19"
                      style={{ flex: 1, minWidth: '180px', height: '34px', padding: '0 10px', border: '1px solid #D9DCE6', borderRadius: '8px', fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#0F1222' }}
                    />
                  </div>
                )}
                {targets.registry && (
                  <div style={{ padding: '10px 14px', borderTop: '1px solid #EEF0F5', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0F1222', width: '130px', flexShrink: 0 }}>Registry</span>
                    <div style={{ display: 'flex', background: '#F0F1F6', padding: '2px', borderRadius: '8px', gap: '2px' }}>
                      {['Docker Hub', 'AWS ECR', 'GHCR'].map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setRegistryProvider(p)}
                          style={{
                            border: 0,
                            borderRadius: '6px',
                            height: '28px',
                            padding: '0 9px',
                            fontSize: '11.5px',
                            fontWeight: registryProvider === p ? 600 : 500,
                            background: registryProvider === p ? '#FFFFFF' : 'transparent',
                            color: registryProvider === p ? '#0F1222' : '#5B6175',
                            cursor: 'pointer',
                          }}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                    <input
                      value={registryRepo}
                      onChange={(e) => setRegistryRepo(e.target.value)}
                      placeholder="org/image:tag"
                      style={{ flex: 1, minWidth: '140px', height: '34px', padding: '0 10px', border: '1px solid #D9DCE6', borderRadius: '8px', fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#0F1222' }}
                    />
                  </div>
                )}
                {targets.dockerfile && (
                  <div style={{ padding: '10px 14px', borderTop: '1px solid #EEF0F5', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0F1222', width: '130px', flexShrink: 0 }}>Dockerfile path</span>
                      <input
                        value={dockerfilePath}
                        onChange={(e) => setDockerfilePath(e.target.value)}
                        placeholder="Dockerfile"
                        style={{ flex: 1, minWidth: '180px', height: '34px', padding: '0 10px', border: '1px solid #D9DCE6', borderRadius: '8px', fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#0F1222' }}
                      />
                    </div>
                    {repository.dockerfiles.length > 0 && (
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', paddingLeft: '142px' }}>
                        {repository.dockerfiles.slice(0, 4).map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setDockerfilePath(p)}
                            style={{ fontSize: '11px', fontFamily: "'JetBrains Mono', monospace", padding: '2px 7px', borderRadius: '5px', border: '1px solid #E6E8EF', background: dockerfilePath === p ? '#ECEBFD' : '#FAFBFD', color: dockerfilePath === p ? '#3730A3' : '#5B6175', cursor: 'pointer' }}
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {targets.k8s && (
                  <div style={{ padding: '10px 14px', borderTop: '1px solid #EEF0F5', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0F1222', width: '130px', flexShrink: 0 }}>Kubernetes YAML</span>
                      <input
                        value={k8sPath}
                        onChange={(e) => setK8sPath(e.target.value)}
                        placeholder="k8s/deployment.yaml or k8s/"
                        style={{ flex: 1, minWidth: '180px', height: '34px', padding: '0 10px', border: '1px solid #D9DCE6', borderRadius: '8px', fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#0F1222' }}
                      />
                    </div>
                    {repository.k8s_files.length > 0 && (
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', paddingLeft: '142px' }}>
                        {repository.k8s_files.slice(0, 4).map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setK8sPath(p)}
                            style={{ fontSize: '11px', fontFamily: "'JetBrains Mono', monospace", padding: '2px 7px', borderRadius: '5px', border: '1px solid #E6E8EF', background: k8sPath === p ? '#ECEBFD' : '#FAFBFD', color: k8sPath === p ? '#3730A3' : '#5B6175', cursor: 'pointer' }}
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Optional Direct Manifest Input toggle */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowInlineInput((v) => !v)}
                  style={{ border: 0, background: 'transparent', padding: 0, fontSize: '12px', fontWeight: 600, color: ACCENT, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  {showInlineInput ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  Or paste Dockerfile / Kubernetes YAML directly for instant audit
                </button>
                {showInlineInput && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '10px', marginTop: '8px' }}>
                    {targets.dockerfile && (
                      <textarea
                        rows={4}
                        value={inlineDockerfile}
                        onChange={(e) => setInlineDockerfile(e.target.value)}
                        placeholder="Paste custom Dockerfile content (optional override)..."
                        style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: '1px solid #D9DCE6', borderRadius: '8px', fontFamily: "'JetBrains Mono', monospace", fontSize: '11.5px', resize: 'vertical' }}
                      />
                    )}
                    {targets.k8s && (
                      <textarea
                        rows={4}
                        value={inlineK8s}
                        onChange={(e) => setInlineK8s(e.target.value)}
                        placeholder="Paste custom Kubernetes YAML manifest (optional override)..."
                        style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: '1px solid #D9DCE6', borderRadius: '8px', fontFamily: "'JetBrains Mono', monospace", fontSize: '11.5px', resize: 'vertical' }}
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Checks list */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>
                    Security checks ({checksEnabledCount} of 5)
                  </span>
                  <span style={{ fontSize: '11px', color: '#5B6175' }}>
                    Active tools: {[
                      tools.trivy && 'Trivy',
                      tools.syft && 'Syft',
                      tools.osv_api && 'OSV.dev',
                      tools.checkov && 'Checkov',
                      tools.docker && 'Docker',
                    ].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <div style={{ border: '1px solid #E6E8EF', borderRadius: '10px', overflow: 'hidden' }}>
                  {checkDefs.map((c, idx) => (
                    <label
                      key={c.key}
                      style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 14px', borderTop: idx > 0 ? '1px solid #EEF0F5' : 'none', cursor: 'pointer', background: '#FFFFFF' }}
                    >
                      <input
                        type="checkbox"
                        checked={checks[c.key]}
                        onChange={() => setChecks((p) => ({ ...p, [c.key]: !p[c.key] }))}
                        style={{ width: '15px', height: '15px', accentColor: ACCENT, flexShrink: 0 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F1222' }}>{c.label}</div>
                        <div style={{ fontSize: '11.5px', color: '#5B6175' }}>{c.desc}</div>
                      </div>
                      <span style={{ fontSize: '11px', fontWeight: 500, color: '#3A4054', background: '#F0F1F6', padding: '2px 7px', borderRadius: '5px', whiteSpace: 'nowrap' }}>
                        {c.applies}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '14px 22px', borderTop: '1px solid #EEF0F5', background: '#FAFBFD' }}>
              <button
                type="button"
                onClick={handleSaveOnly}
                disabled={savingOnly}
                style={{ height: '38px', padding: '0 14px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '9px', fontSize: '13px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
              >
                {savingOnly ? 'Saving...' : 'Save configuration'}
              </button>
              <button
                type="button"
                disabled={selectedTargetsCount === 0 || checksEnabledCount === 0}
                onClick={handleStartScan}
                style={{
                  height: '38px',
                  padding: '0 18px',
                  border: 0,
                  background: '#111322',
                  borderRadius: '9px',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                  cursor: 'pointer',
                  opacity: selectedTargetsCount === 0 || checksEnabledCount === 0 ? 0.5 : 1,
                }}
              >
                <Play size={12} fill="#fff" />
                Start container scan
              </button>
            </div>
          </>
        )}

        {/* STAGE: RUNNING */}
        {stage === 'running' && (
          <>
            <div style={{ flex: 1, overflowY: 'auto', padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span style={{ fontSize: '26px', fontWeight: 700, color: '#0F1222', letterSpacing: '-0.02em' }}>
                    {scanJob?.progress_pct ?? 5}%
                  </span>
                  <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#5B6175', maxWidth: '65%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {scanJob?.primary_target || imageRef || dockerfilePath}
                  </span>
                </div>
                <div style={{ height: '4px', borderRadius: '2px', background: '#ECEEF4', overflow: 'hidden' }}>
                  <div style={{ height: '100%', background: ACCENT, width: `${scanJob?.progress_pct ?? 5}%`, transition: 'width 0.3s ease' }} />
                </div>
              </div>

              <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {(scanJob?.steps_status || []).map((st, idx) => (
                  <li key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', fontSize: '13px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      {st.status === 'done' ? (
                        <Check size={15} color="#1F9D55" strokeWidth={2.8} />
                      ) : st.status === 'active' ? (
                        <Loader2 size={14} color={ACCENT} className="animate-spin" />
                      ) : (
                        <span style={{ width: '14px', height: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#D5D8E3' }} />
                        </span>
                      )}
                      <span style={{ color: st.status === 'done' ? '#5B6175' : st.status === 'active' ? '#0F1222' : '#6B7185', fontWeight: st.status === 'active' ? 600 : 400 }}>
                        {st.label}
                      </span>
                    </div>
                    {st.detail && (
                      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '11.5px', color: '#6B7185', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {st.detail}
                      </span>
                    )}
                  </li>
                ))}
              </ol>

              {/* Live Scanner Logs */}
              <div>
                <button
                  type="button"
                  onClick={() => setLogsExpanded((v) => !v)}
                  style={{ border: 0, background: 'transparent', padding: 0, fontSize: '12.5px', fontWeight: 600, color: '#2A2F45', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  {logsExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  Scanner execution logs ({scanJob?.scan_logs?.length || 0})
                </button>
                {logsExpanded && (
                  <pre style={{ marginTop: '8px', padding: '10px 12px', borderRadius: '8px', background: '#0F1222', color: '#E2E8F0', fontFamily: "'JetBrains Mono', monospace", fontSize: '11.5px', maxHeight: '160px', overflowY: 'auto', whiteSpace: 'pre-wrap' }}>
                    {(scanJob?.scan_logs || []).join('\n') || 'Waiting for scanner worker...'}
                  </pre>
                )}
              </div>
            </div>

            <div style={{ padding: '14px 22px', borderTop: '1px solid #EEF0F5', display: 'flex', justifyContent: 'flex-start' }}>
              <button
                type="button"
                onClick={handleCancelScan}
                style={{ height: '36px', padding: '0 14px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '9px', fontSize: '13px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
              >
                Cancel scan
              </button>
            </div>
          </>
        )}

        {/* STAGE: DONE */}
        {stage === 'done' && (
          <>
            <div style={{ flex: 1, overflowY: 'auto', padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {scanJob?.status === 'FAILED' ? (
                <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#FDE8E8', border: '1px solid #F9C6C6', color: '#B42318', fontSize: '13px', lineHeight: 1.5 }}>
                  <strong>Scan failed:</strong> {scanJob.error_message || errorMsg}
                </div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', border: '1px solid #E6E8EF', borderRadius: '10px' }}>
                    {sevBreakdown.map((m, i) => (
                      <div key={m.label} style={{ padding: '12px 14px', borderRight: i < 3 ? '1px solid #E6E8EF' : 'none' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: '#5B6175' }}>
                          <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: m.dot }} />
                          {m.label}
                        </div>
                        <div style={{ fontSize: '20px', fontWeight: 700, color: '#0F1222', marginTop: '4px' }}>{m.n}</div>
                      </div>
                    ))}
                  </div>
                  {scanJob?.error_message && (
                    <div style={{ padding: '9px 12px', borderRadius: '8px', background: '#FEF5CF', border: '1px solid #F6DC80', color: '#7A5200', fontSize: '12px' }}>
                      Partial target notice: {scanJob.error_message}
                    </div>
                  )}
                  {scanFindings.length > 0 && (
                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '6px' }}>
                        Top detected findings
                      </div>
                      {scanFindings.slice(0, 3).map((f) => {
                        const sv = SEV_STYLES[f.severity] || SEV_STYLES.Medium;
                        return (
                          <div
                            key={f.id}
                            onClick={() => {
                              onClose();
                              onOpenFinding(f);
                            }}
                            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderTop: '1px solid #EEF0F5', cursor: 'pointer', gap: '12px' }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F1222' }}>{f.title}</div>
                              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '11.5px', color: '#5B6175', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {f.rule_id} · {f.target_name}
                              </div>
                            </div>
                            <span style={{ fontSize: '11.5px', fontWeight: 600, color: sv.fg, background: sv.bg, padding: '2px 8px', borderRadius: '999px', flexShrink: 0 }}>
                              {f.severity}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            <div style={{ display: 'flex', gap: '10px', padding: '14px 22px', borderTop: '1px solid #EEF0F5', background: '#FAFBFD' }}>
              <button
                type="button"
                onClick={() => setStage('config')}
                style={{ flex: 1, height: '38px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '9px', fontSize: '13px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
              >
                Adjust setup
              </button>
              <button
                type="button"
                onClick={onClose}
                style={{ flex: 1, height: '38px', border: 0, background: '#111322', borderRadius: '9px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer' }}
              >
                View findings
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. FINDING DETAILS RIGHT DRAWER (5 tabs: Overview, Evidence, Remediation, Layers, Audit)
 * ==========================================================================*/

interface DrawerProps {
  finding: ContainerWorkspaceFinding | null;
  layers: ContainerLayerItem[];
  onClose: () => void;
  onStartAutoFix: (f: ContainerWorkspaceFinding) => void;
}

export const ContainerFindingDrawer: React.FC<DrawerProps> = ({
  finding,
  layers,
  onClose,
  onStartAutoFix,
}) => {
  const [tab, setTab] = useState<'overview' | 'evidence' | 'remediation' | 'layers' | 'audit'>('overview');

  useEffect(() => {
    setTab('overview');
  }, [finding?.id]);

  if (!finding) return null;

  const sv = SEV_STYLES[finding.severity] || SEV_STYLES.Medium;
  const st = STATUS_STYLES[finding.status] || STATUS_STYLES.open;
  const stIdx = { open: 0, generated: 1, pr: 2, verified: 3 }[finding.status] ?? 0;
  const trackerLabels = ['Open', 'Fix generated', 'PR created', 'Verified'];
  const layerMatch = finding.layer_index > 0 ? layers[finding.layer_index - 1] : null;

  const primaryActionLabel =
    finding.status === 'open'
      ? 'Auto Fix'
      : finding.status === 'generated'
        ? 'Continue fix'
        : finding.status === 'pr'
          ? 'View PR & Verify'
          : 'View verified result';

  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 1050, background: 'rgba(15,18,34,0.38)', display: 'flex', justifyContent: 'flex-end' }}
    >
      <aside
        role="dialog"
        aria-label="Finding details"
        onClick={(e) => e.stopPropagation()}
        style={{ width: '580px', maxWidth: '100%', height: '100%', background: '#FFFFFF', boxShadow: '-16px 0 48px rgba(15,18,34,0.14)', display: 'flex', flexDirection: 'column' }}
      >
        <header style={{ padding: '20px 24px 0' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', minWidth: 0 }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: sv.dot, marginTop: '7px', flexShrink: 0 }} />
              <h2 style={{ margin: 0, fontSize: '17px', lineHeight: 1.35, fontWeight: 600, color: '#0F1222' }}>{finding.title}</h2>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              style={{ width: '30px', height: '30px', border: 0, background: 'transparent', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5B6175', cursor: 'pointer', flexShrink: 0 }}
            >
              <X size={16} />
            </button>
          </div>
          <div style={{ margin: '6px 0 0 18px', fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#5B6175' }}>
            {(finding.breadcrumbs || []).filter(Boolean).join(' › ')}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', margin: '10px 0 0 18px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 600, color: sv.fg, background: sv.bg, padding: '2px 8px', borderRadius: '6px' }}>{finding.severity}</span>
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '11.5px', color: '#3A4054', background: '#F0F1F6', padding: '2px 8px', borderRadius: '6px' }}>{finding.rule_id}</span>
            <span style={{ fontSize: '11.5px', color: '#3A4054', background: '#F0F1F6', padding: '2px 8px', borderRadius: '6px' }}>{TYPE_LABEL[finding.finding_type] || finding.finding_type}</span>
            <span style={{ fontSize: '11.5px', fontWeight: 600, color: st.fg, background: st.bg, padding: '2px 8px', borderRadius: '6px' }}>{st.label}</span>
          </div>

          <div role="tablist" style={{ display: 'flex', gap: '20px', marginTop: '16px', borderBottom: '1px solid #E6E8EF', overflowX: 'auto' }}>
            {(['overview', 'evidence', 'remediation', 'layers', 'audit'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                style={{
                  border: 0,
                  background: 'transparent',
                  padding: '0 0 10px',
                  fontSize: '13px',
                  fontWeight: tab === t ? 600 : 500,
                  color: tab === t ? '#0F1222' : '#5B6175',
                  borderBottom: tab === t ? '2px solid #0F1222' : '2px solid transparent',
                  marginBottom: '-1px',
                  cursor: 'pointer',
                  textTransform: 'capitalize',
                }}
              >
                {t}
              </button>
            ))}
          </div>
        </header>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 24px' }}>
          {tab === 'overview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', border: '1px solid #E6E8EF', borderRadius: '10px' }}>
                <div style={{ padding: '10px 12px', borderRight: '1px solid #E6E8EF' }}>
                  <div style={{ fontSize: '11px', color: '#5B6175' }}>Status</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, marginTop: '3px' }}>{st.label}</div>
                </div>
                <div style={{ padding: '10px 12px', borderRight: '1px solid #E6E8EF' }}>
                  <div style={{ fontSize: '11px', color: '#5B6175' }}>Severity</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, marginTop: '3px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: sv.dot }} />
                    {finding.severity}
                  </div>
                </div>
                <div style={{ padding: '10px 12px', borderRight: '1px solid #E6E8EF' }}>
                  <div style={{ fontSize: '11px', color: '#5B6175' }}>Score / Rule</div>
                  <div style={{ fontSize: '12.5px', fontWeight: 600, marginTop: '3px' }}>{finding.cvss_score ? `CVSS ${finding.cvss_score}` : finding.rule_id}</div>
                </div>
                <div style={{ padding: '10px 12px' }}>
                  <div style={{ fontSize: '11px', color: '#5B6175' }}>CWE</div>
                  <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px', fontWeight: 500, marginTop: '3px' }}>{finding.cwe_id || 'n/a'}</div>
                </div>
              </div>

              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '8px' }}>Remediation status</div>
                <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', gap: '8px' }}>
                  {trackerLabels.map((lbl, i) => {
                    const done = i < stIdx || (stIdx === 3 && i === 3);
                    const cur = i === stIdx && stIdx < 3;
                    return (
                      <li key={lbl} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <span style={{ height: '3px', borderRadius: '2px', background: done ? '#1F9D55' : cur ? ACCENT : '#E6E8EF' }} />
                        <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', fontWeight: cur ? 600 : 500, color: cur ? ACCENT : done ? '#5B6175' : '#6B7185' }}>
                          {done && <Check size={11} color="#1F9D55" strokeWidth={3} />}
                          {lbl}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>

              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '6px' }}>Description</div>
                <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55, color: '#1E2236' }}>{finding.description}</p>
              </div>

              {(finding.pkg_details || []).length > 0 && (
                <div>
                  <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '6px' }}>
                    {finding.finding_type === 'vuln' ? 'Package details' : 'Resource details'}
                  </div>
                  <dl style={{ margin: 0, border: '1px solid #E6E8EF', borderRadius: '10px', fontSize: '12.5px' }}>
                    {finding.pkg_details.map(([k, v], i) => (
                      <div key={i} className="kavach-stack-xs" style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '12px', padding: '9px 14px', borderTop: i > 0 ? '1px solid #EEF0F5' : 'none' }}>
                        <dt style={{ color: '#5B6175' }}>{k}</dt>
                        <dd style={{ margin: 0, fontFamily: "'JetBrains Mono', monospace", fontWeight: 500, color: k === 'Fixed version' && finding.fix_available ? '#146C3A' : '#0F1222', overflowWrap: 'anywhere' }}>{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {(finding.impact_list || []).length > 0 && (
                <div>
                  <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '6px' }}>Impact</div>
                  <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', lineHeight: 1.5, color: '#1E2236' }}>
                    {finding.impact_list.map((txt, i) => (
                      <li key={i} style={{ display: 'flex', gap: '10px' }}>
                        <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#B8BDCD', marginTop: '7px', flexShrink: 0 }} />
                        <span>{txt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(finding.references_list || []).length > 0 && (
                <div>
                  <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '6px' }}>References</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {finding.references_list.map((ref, i) => (
                      <a key={i} href={ref.url} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 500, color: '#2A2F45', border: '1px solid #E6E8EF', padding: '5px 10px', borderRadius: '7px' }}>
                        {ref.label} <ExternalLink size={11} color="#5B6175" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'evidence' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>Evidence</span>
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#5B6175' }}>{finding.evidence_file}</span>
              </div>
              <div style={{ border: '1px solid #E6E8EF', borderRadius: '10px', overflowX: 'auto', fontFamily: "'JetBrains Mono', monospace", fontSize: '12px' }}>
                {(finding.evidence_lines || []).length === 0 ? (
                  <div style={{ padding: '12px 14px', color: '#5B6175' }}>No line snippet recorded.</div>
                ) : (
                  finding.evidence_lines.map(([ln, text, hl], i) => (
                    <div key={i} style={{ display: 'flex', padding: '8px 0', background: hl ? '#FDECEC' : 'transparent', color: hl ? '#8A1C14' : '#2A2F45' }}>
                      <span style={{ width: '42px', flexShrink: 0, textAlign: 'right', paddingRight: '14px', color: hl ? '#B42318' : '#6B7185' }}>{ln}</span>
                      <span style={{ whiteSpace: 'pre', paddingRight: '14px' }}>{text}</span>
                    </div>
                  ))
                )}
              </div>
              {finding.ai_analysis && (
                <div>
                  <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Sparkles size={13} color={ACCENT} /> AI analysis
                  </div>
                  <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55, color: '#1E2236' }}>{finding.ai_analysis}</p>
                </div>
              )}
            </div>
          )}

          {tab === 'remediation' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '6px' }}>Recommendation</div>
                <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55, color: '#1E2236' }}>{finding.recommendation || finding.ai_analysis}</p>
              </div>
              {finding.fix_available && (finding.diff_lines || []).length > 0 ? (
                <>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <span style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>Fix preview</span>
                      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#5B6175' }}>{finding.diff_file}</span>
                    </div>
                    <div style={{ border: '1px solid #E6E8EF', borderRadius: '10px', overflowX: 'auto', fontFamily: "'JetBrains Mono', monospace", fontSize: '12px' }}>
                      {finding.diff_lines.map(([ln, kind, text], i) => {
                        const styleMap = {
                          ctx: { bg: 'transparent', fg: '#2A2F45', prefix: '  ', numFg: '#6B7185' },
                          del: { bg: '#FDECEC', fg: '#8A1C14', prefix: '- ', numFg: '#B42318' },
                          add: { bg: '#E6F6EC', fg: '#0F5E32', prefix: '+ ', numFg: '#146C3A' },
                        }[kind];
                        return (
                          <div key={i} style={{ display: 'flex', padding: '7px 0', background: styleMap.bg, color: styleMap.fg }}>
                            <span style={{ width: '44px', flexShrink: 0, textAlign: 'right', paddingRight: '14px', color: styleMap.numFg }}>{ln}</span>
                            <span style={{ whiteSpace: 'pre', paddingRight: '14px' }}>{styleMap.prefix}{text}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  {finding.behavior_impact && (
                    <div style={{ padding: '12px 14px', border: '1px solid #BFE6CD', borderRadius: '10px', background: '#F4FBF7' }}>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#146C3A', marginBottom: '4px' }}>Behavior impact</div>
                      <p style={{ margin: 0, fontSize: '12.5px', lineHeight: 1.5, color: '#1E2236' }}>{finding.behavior_impact}</p>
                    </div>
                  )}
                </>
              ) : (
                <div style={{ padding: '12px 14px', border: '1px solid #E6E8EF', borderRadius: '10px', background: '#FAFBFD' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F1222', marginBottom: '4px' }}>
                    {finding.fix_available ? 'No Dockerfile/YAML patch preview captured' : 'No patched version available'}
                  </div>
                  <p style={{ margin: '0 0 8px', fontSize: '12.5px', color: '#3A4054' }}>Suggested mitigation:</p>
                  <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '8px', padding: '8px 10px', overflowX: 'auto' }}>
                    {finding.mitigation_cmd || finding.recommendation || 'Upgrade dependency or pin digest in source manifest.'}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'layers' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {layerMatch ? (
                <div style={{ padding: '12px 14px', border: '1px solid #E6E8EF', borderRadius: '10px' }}>
                  <div style={{ fontSize: '11.5px', color: '#5B6175' }}>Introduced in</div>
                  <div style={{ fontSize: '14px', fontWeight: 600, marginTop: '2px' }}>Layer {finding.layer_index} of {layers.length}</div>
                  <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#2A2F45', marginTop: '4px', overflowWrap: 'anywhere' }}>{layerMatch.cmd}</div>
                </div>
              ) : (
                <div style={{ padding: '12px 14px', border: '1px solid #E6E8EF', borderRadius: '10px', background: '#FAFBFD', fontSize: '13px', color: '#3A4054' }}>
                  This finding comes from a configuration manifest ({finding.target_name}), not an executable image layer diff.
                </div>
              )}
              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '8px' }}>
                  Inspected layers ({layers.length})
                </div>
                {layers.length === 0 ? (
                  <div style={{ padding: '12px 14px', border: '1px solid #E6E8EF', borderRadius: '10px', fontSize: '12.5px', color: '#5B6175' }}>
                    No container image layer history recorded in this scan.
                  </div>
                ) : (
                  <ol style={{ listStyle: 'none', margin: 0, padding: 0, border: '1px solid #E6E8EF', borderRadius: '10px', overflow: 'hidden' }}>
                    {layers.map((l, i) => {
                      const hl = l.n === finding.layer_index;
                      return (
                        <li key={i} style={{ display: 'grid', gridTemplateColumns: '32px 1fr 75px', gap: '10px', alignItems: 'center', padding: '9px 14px', borderTop: i > 0 ? '1px solid #EEF0F5' : 'none', background: hl ? '#FDECEC' : '#FFFFFF' }}>
                          <span style={{ fontSize: '12px', fontWeight: 600, color: hl ? '#B42318' : '#6B7185' }}>{l.n}</span>
                          <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '11.5px', color: '#2A2F45', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.cmd}</span>
                          <span style={{ fontSize: '11.5px', color: '#5B6175', textAlign: 'right' }}>{l.size}</span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '6px' }}>Deterministic evidence trail</div>
                <dl style={{ margin: 0, border: '1px solid #E6E8EF', borderRadius: '10px', fontSize: '12.5px' }}>
                  {[
                    ['Scanner engine', finding.scanner_engine],
                    ['Rule / advisory', finding.rule_id],
                    ['Target', finding.target_name],
                    ['Policy decision', finding.policy_decision],
                    ['Cryptographic proof', finding.audit_proof_hash || 'sha256-pending'],
                  ].map(([k, v], i) => (
                    <div key={k} className="kavach-stack-xs" style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '12px', padding: '9px 14px', borderTop: i > 0 ? '1px solid #EEF0F5' : 'none' }}>
                      <dt style={{ color: '#5B6175' }}>{k}</dt>
                      <dd style={{ margin: 0, fontWeight: 500, overflowWrap: 'anywhere' }}>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '6px' }}>Lifecycle ledger</div>
                <div style={{ border: '1px solid #E6E8EF', borderRadius: '10px', overflow: 'hidden' }}>
                  {(finding.audit_trail || []).map((ev, i) => (
                    <div key={i} style={{ padding: '9px 14px', borderTop: i > 0 ? '1px solid #EEF0F5' : 'none', fontSize: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: '#0F1222' }}>
                        <span>{ev.event}</span>
                        <span style={{ color: '#6B7185', fontWeight: 400 }}>{new Date(ev.timestamp).toLocaleString()}</span>
                      </div>
                      <div style={{ color: '#5B6175', marginTop: '2px' }}>{ev.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <footer style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', padding: '14px 24px', borderTop: '1px solid #E6E8EF', background: '#FAFBFD' }}>
          <button
            type="button"
            disabled={!finding.fix_available}
            onClick={() => onStartAutoFix(finding)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              height: '38px',
              padding: '0 16px',
              border: 0,
              background: ACCENT,
              borderRadius: '9px',
              fontSize: '13px',
              fontWeight: 600,
              color: '#FFFFFF',
              cursor: finding.fix_available ? 'pointer' : 'default',
              opacity: finding.fix_available ? 1 : 0.45,
            }}
          >
            <Sparkles size={14} />
            {primaryActionLabel}
          </button>
          {finding.pr_url && (
            <a
              href={finding.pr_url}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '38px', padding: '0 14px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '9px', fontSize: '13px', fontWeight: 600, color: '#0F1222' }}
            >
              <GitPullRequest size={14} />
              PR #{finding.pr_number}
            </a>
          )}
        </footer>
      </aside>
    </div>
  );
};

/* ============================================================================
 * 3. REAL AUTO FIX & GITHUB PR MODAL
 * ==========================================================================*/

interface AutoFixModalProps {
  finding: ContainerWorkspaceFinding | null;
  autoPR: boolean;
  autoMerge: boolean;
  onToggleAutoPR: () => void;
  onToggleAutoMerge: () => void;
  onClose: () => void;
  onUpdated: (updated: ContainerWorkspaceFinding) => void;
}

export const ContainerAutoFixModal: React.FC<AutoFixModalProps> = ({
  finding,
  autoPR,
  autoMerge,
  onToggleAutoPR,
  onToggleAutoMerge,
  onClose,
  onUpdated,
}) => {
  const [stage, setStage] = useState<'analyze' | 'generate' | 'test' | 'pr' | 'rebuild' | 'resolved'>('analyze');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [prTab, setPrTab] = useState<'overview' | 'files' | 'checks'>('overview');

  useEffect(() => {
    if (!finding) return;
    setErrorMsg(null);
    if (finding.status === 'verified') setStage('resolved');
    else if (finding.status === 'pr') setStage('pr');
    else if (finding.status === 'generated') setStage('generate');
    else {
      setStage('analyze');
      // Execute real Stage 1 analyze immediately
      setBusy(true);
      api.containers.workspace
        .analyzeFinding(finding.id)
        .then(async () => {
          const fresh = await api.containers.workspace.findingDetail(finding.id);
          onUpdated(fresh);
        })
        .catch((err: any) => setErrorMsg(err?.message || 'Analysis failed'))
        .finally(() => setBusy(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finding?.id]);

  if (!finding) return null;

  const sv = SEV_STYLES[finding.severity] || SEV_STYLES.Medium;
  const stepNames = ['Analyze', 'Generate fix', 'Apply & test', 'Create PR', 'Rebuild & verify'];
  const stageIdx = { analyze: 0, generate: 1, test: 2, pr: 3, rebuild: 4, resolved: 5 }[stage];

  const handleGenerate = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.containers.workspace.generateFix(finding.id);
      const fresh = await api.containers.workspace.findingDetail(finding.id);
      onUpdated(fresh);
      setStage('generate');
    } catch (e: any) {
      setErrorMsg(e?.message || 'Fix generation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setStage('test');
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.containers.workspace.testFix(finding.id);
      const fresh = await api.containers.workspace.findingDetail(finding.id);
      onUpdated(fresh);
      if (res.all_passed && autoPR) {
        await handleCreatePR(fresh.id);
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'Sandbox verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePR = async (fid: string = finding.id) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.containers.workspace.createPr(fid);
      const fresh = await api.containers.workspace.findingDetail(fid);
      onUpdated(fresh);
      setStage('pr');
      if (autoMerge) {
        await handleMergePR(fid);
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to create GitHub pull request');
    } finally {
      setBusy(false);
    }
  };

  const handleMergePR = async (fid: string = finding.id) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.containers.workspace.mergePr(fid);
      const fresh = await api.containers.workspace.findingDetail(fid);
      onUpdated(fresh);
      if (autoMerge) {
        await handleRebuild(fid);
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to merge GitHub pull request');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokePR = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.containers.workspace.revokePr(finding.id);
      const fresh = await api.containers.workspace.findingDetail(finding.id);
      onUpdated(fresh);
      onClose();
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to close PR');
    } finally {
      setBusy(false);
    }
  };

  const handleRebuild = async (fid: string = finding.id) => {
    setStage('rebuild');
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.containers.workspace.rescanFinding(fid);
      const fresh = await api.containers.workspace.findingDetail(fid);
      onUpdated(fresh);
      setStage('resolved');
    } catch (e: any) {
      setErrorMsg(e?.message || 'Rescan verification failed');
      setStage('pr');
    } finally {
      setBusy(false);
    }
  };

  const testsPassed = !!finding.test_results?.all_passed;
  const checksList = finding.test_results?.checks || [];

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1150, background: 'rgba(15,18,34,0.45)', overflowY: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-label="Auto Fix" style={{ width: '760px', maxWidth: '100%', background: '#FFFFFF', borderRadius: '14px', boxShadow: '0 24px 60px rgba(15,18,34,0.18)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 24px 0' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>Auto Fix & PR Agent</h2>
            <span style={{ fontSize: '12.5px', color: '#5B6175' }}>Deterministic validation + real GitHub Pull Request</span>
          </div>
          <button type="button" onClick={onClose} style={{ width: '30px', height: '30px', border: 0, background: 'transparent', cursor: 'pointer', color: '#5B6175', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <X size={16} />
          </button>
        </div>

        {/* Stepper inside modal */}
        <ol style={{ listStyle: 'none', margin: '14px 24px 0', padding: 0, display: 'flex', gap: '8px' }}>
          {stepNames.map((lbl, i) => (
            <li key={lbl} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <span style={{ height: '3px', borderRadius: '2px', background: i <= stageIdx ? ACCENT : '#E6E8EF' }} />
              <span style={{ fontSize: '11.5px', fontWeight: i === stageIdx ? 600 : 500, color: i === stageIdx ? ACCENT : i < stageIdx ? '#5B6175' : '#6B7185', display: 'flex', alignItems: 'center', gap: '4px' }}>
                {i < stageIdx && <Check size={11} color="#1F9D55" strokeWidth={3} />}
                {lbl}
              </span>
            </li>
          ))}
        </ol>

        {/* Finding chip header */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', margin: '14px 24px 0', paddingBottom: '12px', borderBottom: '1px solid #E6E8EF' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: sv.dot }} />
          <span style={{ fontSize: '13.5px', fontWeight: 600 }}>{finding.title}</span>
          <span style={{ fontSize: '11.5px', fontWeight: 600, color: sv.fg, background: sv.bg, padding: '2px 7px', borderRadius: '5px' }}>{finding.severity}</span>
          <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '11.5px', color: '#3A4054', background: '#F0F1F6', padding: '2px 7px', borderRadius: '5px' }}>{finding.rule_id}</span>
        </div>

        <div style={{ padding: '18px 24px', minHeight: '240px', maxHeight: '55vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {errorMsg && (
            <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#FDE8E8', border: '1px solid #F9C6C6', color: '#B42318', fontSize: '12.5px', display: 'flex', gap: '8px' }}>
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
              <span>{errorMsg}</span>
            </div>
          )}

          {stage === 'analyze' && (
            <>
              <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#0F1222' }}>
                {busy ? 'Running root-cause analysis...' : 'Analysis ready'}
              </div>
              <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {(finding.analysis_result?.steps || [
                  { label: 'Reading finding and target context', status: busy ? 'active' : 'done' },
                  { label: 'Locating source line or OCI layer', status: busy ? 'pending' : 'done' },
                  { label: 'Validating minimal deterministic fix', status: busy ? 'pending' : 'done' },
                ]).map((s: any, idx: number) => (
                  <li key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#2A2F45' }}>
                    {s.status === 'done' ? <Check size={14} color="#1F9D55" strokeWidth={2.8} /> : <Loader2 size={14} color={ACCENT} className="animate-spin" />}
                    <span>{s.label}</span>
                  </li>
                ))}
              </ol>
              {!busy && (
                <div style={{ paddingTop: '10px', borderTop: '1px solid #EEF0F5', fontSize: '13px', lineHeight: 1.55, color: '#2A2F45' }}>
                  {finding.ai_analysis || finding.description}
                </div>
              )}
            </>
          )}

          {stage === 'generate' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px', fontWeight: 600 }}>{finding.diff_file}</span>
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px' }}>
                  <span style={{ color: '#146C3A' }}>+{(finding.diff_lines || []).filter((d) => d[1] === 'add').length}</span>{' '}
                  <span style={{ color: '#B42318' }}>-{(finding.diff_lines || []).filter((d) => d[1] === 'del').length}</span>
                </span>
              </div>
              <div style={{ border: '1px solid #E6E8EF', borderRadius: '9px', overflowX: 'auto', fontFamily: "'JetBrains Mono', monospace", fontSize: '12px' }}>
                {(finding.diff_lines || []).map(([ln, kind, text], i) => {
                  const st = {
                    ctx: { bg: 'transparent', fg: '#2A2F45', p: '  ', n: '#6B7185' },
                    del: { bg: '#FDECEC', fg: '#8A1C14', p: '- ', n: '#B42318' },
                    add: { bg: '#E6F6EC', fg: '#0F5E32', p: '+ ', n: '#146C3A' },
                  }[kind];
                  return (
                    <div key={i} style={{ display: 'flex', padding: '7px 0', background: st.bg, color: st.fg }}>
                      <span style={{ width: '44px', flexShrink: 0, textAlign: 'right', paddingRight: '12px', color: st.n }}>{ln}</span>
                      <span style={{ whiteSpace: 'pre', paddingRight: '14px' }}>{st.p}{text}</span>
                    </div>
                  );
                })}
              </div>
              <div style={{ fontSize: '12.5px', color: '#3A4054' }}>
                <strong>Recommendation:</strong> {finding.recommendation}
              </div>
            </>
          )}

          {stage === 'test' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>Sandbox Verification Checks</div>
                  <div style={{ fontSize: '12px', color: '#5B6175' }}>Executed against the patched target file in an isolated workspace.</div>
                </div>
                {checksList.length > 0 && (
                  <span style={{ fontSize: '12px', fontWeight: 600, color: testsPassed ? '#146C3A' : '#B42318', background: testsPassed ? '#E3F6EA' : '#FDE8E8', padding: '3px 9px', borderRadius: '999px' }}>
                    {checksList.filter((c) => c.passed).length}/{checksList.length} passed
                  </span>
                )}
              </div>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, border: '1px solid #E6E8EF', borderRadius: '10px' }}>
                {busy && checksList.length === 0 ? (
                  <li style={{ padding: '14px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
                    <Loader2 size={14} color={ACCENT} className="animate-spin" /> Running syntax, Checkov & deterministic scanner validation...
                  </li>
                ) : (
                  checksList.map((chk, idx) => (
                    <li key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '11px 14px', borderTop: idx > 0 ? '1px solid #EEF0F5' : 'none', fontSize: '12.5px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {chk.passed ? <Check size={14} color="#1F9D55" strokeWidth={2.8} /> : <AlertTriangle size={14} color="#D92D20" />}
                        <span>{chk.name}</span>
                      </div>
                      <span style={{ fontWeight: 600, color: chk.passed ? '#146C3A' : '#B42318' }}>{chk.result}</span>
                    </li>
                  ))
                )}
              </ul>
            </>
          )}

          {stage === 'pr' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#5B6175' }}>
                  <span style={{ fontSize: '11.5px', fontWeight: 600, padding: '2px 8px', borderRadius: '999px', background: finding.pr_merged ? '#EFE9FD' : '#E3F6EA', color: finding.pr_merged ? '#5B2FC9' : '#146C3A' }}>
                    {finding.pr_merged ? 'Merged' : 'Open'}
                  </span>
                  <span>PR #{finding.pr_number}</span>
                  {finding.pr_url && (
                    <a href={finding.pr_url} target="_blank" rel="noreferrer" style={{ color: ACCENT, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      Open on GitHub <ExternalLink size={12} />
                    </a>
                  )}
                </div>
                <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#5B6175' }}>
                  {finding.pr_branch}
                </div>
              </div>
              <div role="tablist" style={{ display: 'flex', gap: '18px', borderBottom: '1px solid #E6E8EF' }}>
                {(['overview', 'files', 'checks'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setPrTab(t)}
                    style={{ border: 0, background: 'transparent', padding: '0 0 8px', fontSize: '12.5px', fontWeight: prTab === t ? 600 : 500, color: prTab === t ? '#0F1222' : '#5B6175', borderBottom: prTab === t ? '2px solid #0F1222' : '2px solid transparent', cursor: 'pointer', textTransform: 'capitalize' }}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {prTab === 'overview' && (
                <div style={{ fontSize: '13px', lineHeight: 1.55, color: '#2A2F45' }}>
                  Patched <code>{finding.diff_file}</code> and verified via deterministic sandbox rescan before pushing branch <code>{finding.pr_branch}</code>.
                </div>
              )}
              {prTab === 'files' && (
                <div style={{ border: '1px solid #E6E8EF', borderRadius: '9px', overflowX: 'auto', fontFamily: "'JetBrains Mono', monospace", fontSize: '11.5px' }}>
                  {(finding.diff_lines || []).map(([ln, kind, text], i) => (
                    <div key={i} style={{ padding: '6px 10px', background: kind === 'add' ? '#E6F6EC' : kind === 'del' ? '#FDECEC' : 'transparent' }}>
                      {ln}: {kind === 'add' ? '+ ' : kind === 'del' ? '- ' : '  '}{text}
                    </div>
                  ))}
                </div>
              )}
              {prTab === 'checks' && (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, border: '1px solid #E6E8EF', borderRadius: '9px' }}>
                  {checksList.map((chk, idx) => (
                    <li key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 12px', borderTop: idx > 0 ? '1px solid #EEF0F5' : 'none', fontSize: '12.5px' }}>
                      <span>{chk.name}</span>
                      <span style={{ color: chk.passed ? '#146C3A' : '#B42318', fontWeight: 600 }}>{chk.result}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {stage === 'rebuild' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px', fontWeight: 600 }}>
              <Loader2 size={16} color={ACCENT} className="animate-spin" />
              Rebuilding & running deterministic verification rescan...
            </div>
          )}

          {stage === 'resolved' && (
            <div style={{ padding: '16px 18px', background: '#F4FBF7', border: '1px solid #BFE6CD', borderRadius: '12px', display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
              <span style={{ width: '30px', height: '30px', borderRadius: '50%', background: '#1F9D55', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Check size={16} color="#fff" strokeWidth={3} />
              </span>
              <div>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#146C3A' }}>Verified and resolved</div>
                <p style={{ margin: '4px 0 0', fontSize: '13px', lineHeight: 1.5, color: '#1E2236' }}>
                  {finding.title} was fixed and verified with 0 remaining matches on deterministic rescan (proof: <code>{finding.rescan_result?.proof || finding.audit_proof_hash}</code>).
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '14px 24px', borderTop: '1px solid #E6E8EF', background: '#FAFBFD' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '12.5px', color: '#2A2F45' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
              <input type="checkbox" checked={autoPR} onChange={onToggleAutoPR} style={{ accentColor: ACCENT }} />
              Auto PR
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
              <input type="checkbox" checked={autoMerge} onChange={onToggleAutoMerge} style={{ accentColor: ACCENT }} />
              Auto merge
            </label>
            {stage === 'pr' && !finding.pr_merged && (
              <button type="button" onClick={handleRevokePR} disabled={busy} style={{ border: 0, background: 'transparent', color: '#B42318', fontWeight: 600, fontSize: '12.5px', cursor: 'pointer' }}>
                Revoke PR
              </button>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" onClick={onClose} style={{ height: '36px', padding: '0 14px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}>
              {stage === 'resolved' ? 'Close' : 'Cancel'}
            </button>
            {stage === 'analyze' && (
              <button type="button" disabled={busy} onClick={handleGenerate} style={{ height: '36px', padding: '0 16px', border: 0, background: ACCENT, borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
                {busy ? 'Analyzing...' : 'Generate fix'}
              </button>
            )}
            {stage === 'generate' && (
              <button type="button" disabled={busy} onClick={handleTest} style={{ height: '36px', padding: '0 16px', border: 0, background: ACCENT, borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
                {busy ? 'Testing...' : 'Apply & test'}
              </button>
            )}
            {stage === 'test' && (
              <button type="button" disabled={busy || !testsPassed} onClick={() => handleCreatePR()} style={{ height: '36px', padding: '0 16px', border: 0, background: '#111322', borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer', opacity: busy || !testsPassed ? 0.55 : 1 }}>
                {busy ? 'Creating PR...' : 'Create pull request'}
              </button>
            )}
            {stage === 'pr' && !finding.pr_merged && (
              <button type="button" disabled={busy} onClick={() => handleMergePR()} style={{ height: '36px', padding: '0 16px', border: 0, background: '#111322', borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer' }}>
                {busy ? 'Merging...' : 'Merge pull request'}
              </button>
            )}
            {stage === 'pr' && finding.pr_merged && (
              <button type="button" disabled={busy} onClick={() => handleRebuild()} style={{ height: '36px', padding: '0 16px', border: 0, background: ACCENT, borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer' }}>
                <Shield size={13} style={{ display: 'inline', marginRight: '6px' }} />
                Rebuild and rescan
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

