'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { AlertTriangle, Check, CheckCircle2, ExternalLink, Info, KeyRound, Lock, ShieldCheck, Unplug, X } from 'lucide-react';
import { api } from '@/lib/api/client';
import { toast } from '@/lib/toast';
import { ProviderLogo } from '@/components/integrations/ProviderLogo';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import { KvSelect } from '@/components/redesign/KvSelect';
import '@/components/redesign/redesign.css';

const PROVIDER_PERMISSIONS: Record<string, string[]> = {
  github: ['Read repository contents', 'Read pull requests', 'Create pull requests', 'Write checks'],
  github_enterprise: ['Read repository contents', 'Read pull requests', 'Create pull requests', 'Write checks'],
  gitlab: ['Read API & user', 'Read repository', 'Merge request checks'],
  bitbucket: ['Read account', 'Read repositories', 'Pull request status'],
  azure_devops: ['Read projects & repos', 'Build pipeline gates', 'PR status'],
  aws: ['sts:AssumeRole on the role', 'SecurityAudit policy attached', 'Read access to selected services'],
  gcp: ['cloud-platform.read-only', 'Asset inventory inspection', 'IAM policy audit'],
  azure: ['Reader role on subscription', 'Security Reader', 'Entra ID app token'],
  oracle_cloud: ['inspect compartments', 'inspect policies', 'inspect vcn'],
  kubernetes: ['pods:list & get', 'deployments:list', 'rbac.authorization.k8s.io:read'],
  jenkins: ['Read access to listed jobs', 'Trigger and read builds', 'Webhook reachable'],
  slack: ['chat:write', 'channels:read', 'groups:read'],
  jira: ['read:jira-work', 'write:jira-work', 'read:me'],
  linear: ['read', 'write', 'issues:create'],
  pagerduty: ['read', 'write', 'incidents:trigger'],
};

const K8S_CONTROLS = ['RBAC Audit', 'Pod Security', 'Network Policies', 'Privileged Workloads', 'Image Registries', 'Runtime Drift'];
const GCP_SERVICES = ['IAM', 'Cloud Storage', 'GKE', 'Compute Engine', 'Cloud SQL', 'KMS'];
const AZURE_SERVICES = ['Entra ID', 'Storage Accounts', 'AKS', 'Key Vault', 'NSGs', 'Defender'];
const OCI_SERVICES = ['IAM', 'Object Storage', 'OKE', 'VCN', 'Vault'];
const SIEM_STREAMS = ['Security Findings', 'Policy Violations', 'Audit Events', 'MCP / Agent Blocks', 'Scan Telemetry'];

export default function IntegrationDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const provider = ((params?.provider as string) || 'github').toLowerCase();
  const authFormRef = useRef<HTMLFormElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [catalogItem, setCatalogItem] = useState<any>(null);
  const [details, setDetails] = useState<any>(null);
  const [rules, setRules] = useState<any[]>([]);
  const [deadLetters, setDeadLetters] = useState<any[]>([]);
  const [logTab, setLogTab] = useState<'activity' | 'webhooks' | 'permissions'>('activity');
  const [busy, setBusy] = useState(false);
  const [authBanner, setAuthBanner] = useState<{ kind: 'ok' | 'err' | 'warn'; text: string } | null>(null);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnectInput, setDisconnectInput] = useState('');

  // Common credential & provider-specific form states
  const [formValues, setFormValues] = useState<Record<string, string>>({});

  // SCM
  const [repoAccess, setRepoAccess] = useState<'all' | 'selected'>('all');
  const [selectedRepos, setSelectedRepos] = useState<string[]>([]);
  const [defaultBranch, setDefaultBranch] = useState('main');
  const [additionalBranches, setAdditionalBranches] = useState<string[]>(['main']);
  const [newBranch, setNewBranch] = useState('');
  const [prScan, setPrScan] = useState(true);
  const [prCheck, setPrCheck] = useState(true);
  const [prAutofix, setPrAutofix] = useState(true);
  const [prComments, setPrComments] = useState(false);

  // Cloud (AWS / GCP / Azure / OCI / Kubernetes)
  const [cloudAllRegions, setCloudAllRegions] = useState(true);
  const [cloudRegions, setCloudRegions] = useState('us-east-1, us-west-2');
  const [cloudCadence, setCloudCadence] = useState('Every 6 hours');
  const [cloudServices, setCloudServices] = useState<Record<string, boolean>>({
    IAM: true, S3: true, EC2: true, EKS: true, RDS: true, Lambda: true,
    'Cloud Storage': true, GKE: true, 'Compute Engine': true, 'Cloud SQL': true, KMS: true,
    'Entra ID': true, 'Storage Accounts': true, AKS: true, 'Key Vault': true, NSGs: true, Defender: true,
    'Object Storage': true, OKE: true, VCN: true, Vault: true,
    'RBAC Audit': true, 'Pod Security': true, 'Network Policies': true, 'Privileged Workloads': true, 'Image Registries': true, 'Runtime Drift': true,
  });
  const [k8sNamespaces, setK8sNamespaces] = useState('default, production');

  // Container Registries
  const [registryFilter, setRegistryFilter] = useState('*');
  const [registryTagFilter, setRegistryTagFilter] = useState('latest, v*');
  const [registryPrefs, setRegistryPrefs] = useState({
    scanOnPush: true,
    dailyRescan: true,
    blockUnsigned: false,
    generateSbom: true,
  });
  const [registryFailSeverity, setRegistryFailSeverity] = useState('High and above');

  // Slack / Teams / Email / Webhook messaging
  const [alertRoutes, setAlertRoutes] = useState<Record<string, { channel: string; mention: string }>>({
    critical: { channel: '#security-critical', mention: '@sec-oncall' },
    newFindings: { channel: '#security-alerts', mention: 'None' },
    scanDone: { channel: '#ci-builds', mention: 'None' },
    reportReady: { channel: '#security-reports', mention: 'None' },
  });
  const [alertPrefs, setAlertPrefs] = useState({
    threads: true,
    digest: false,
    fixLinks: true,
    hmacSign: true,
  });

  // Ticketing & Escalation (JIRA / ServiceNow / Linear / PagerDuty)
  const [ticketSite, setTicketSite] = useState('');
  const [ticketProject, setTicketProject] = useState('');
  const [ticketMap, setTicketMap] = useState<Record<string, { issueType: string; priority: string }>>({
    Critical: { issueType: 'Security Vulnerability', priority: 'Highest' },
    High: { issueType: 'Bug', priority: 'High' },
    Medium: { issueType: 'Task', priority: 'Medium' },
    Low: { issueType: 'Task', priority: 'Low' },
  });
  const [ticketPrefs, setTicketPrefs] = useState({ autoCreate: false, syncBack: false, linkFinding: true });

  // CI/CD (Jenkins / GitHub Actions / GitLab CI / CircleCI / Buildkite)
  const [cicdJobs, setCicdJobs] = useState('team/*');
  const [cicdScanOnPr, setCicdScanOnPr] = useState(true);
  const [cicdUploadSarif, setCicdUploadSarif] = useState(true);
  const [cicdFailBuild, setCicdFailBuild] = useState(true);
  const [cicdFailSeverity, setCicdFailSeverity] = useState('High and above');

  // SIEM & Monitoring (Splunk / Sentinel / Datadog)
  const [siemIndex, setSiemIndex] = useState('kavach_security');
  const [siemFormat, setSiemFormat] = useState('OCSF JSON');
  const [siemMinSeverity, setSiemMinSeverity] = useState('Medium and above');
  const [siemStreams, setSiemStreams] = useState<Record<string, boolean>>({
    'Security Findings': true,
    'Policy Violations': true,
    'Audit Events': true,
    'MCP / Agent Blocks': true,
    'Scan Telemetry': true,
  });

  // Identity & SSO (Okta / Entra ID)
  const [idpPrefs, setIdpPrefs] = useState({
    syncGroups: true,
    mapRbac: true,
    autoDeprovision: false,
    requireSso: false,
  });

  // HubSpot CRM
  const [crmPrefs, setCrmPrefs] = useState({
    syncLeads: true,
    syncUsers: true,
    syncOrgs: true,
    syncBilling: true,
    syncDemos: true,
    syncSupport: true,
  });

  // Handle OAuth redirect feedback
  useEffect(() => {
    const connOk = searchParams?.get('connected');
    const acct = searchParams?.get('account');
    const oauthErr = searchParams?.get('oauth_error');
    if (connOk === 'true') {
      const msg = `${provider.toUpperCase()} authorized successfully${acct ? ` as ${acct}` : ''}.`;
      setAuthBanner({ kind: 'ok', text: msg });
      toast.success(msg);
    } else if (oauthErr) {
      setAuthBanner({ kind: 'err', text: oauthErr });
      toast.error(oauthErr);
    }
  }, [searchParams, provider]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [providers, det, r, dlq] = await Promise.all([
        api.integrations.listProviders().catch(() => []),
        api.integrations.getProviderDetails(provider).catch(() => null),
        api.integrations.listRules().catch(() => []),
        api.integrations.listDeadLetters().catch(() => []),
      ]);
      const found = (providers || []).find((p: any) => p.provider.toLowerCase() === provider);
      setCatalogItem(found || null);
      setDetails(det);
      setRules(r || []);
      setDeadLetters(dlq || []);

      if (det?.last_error) {
        setAuthBanner((prev) => prev || { kind: 'warn', text: `Last health warning: ${det.last_error}` });
      }
      if (found?.account_name) {
        setFormValues((prev) => ({ ...prev, account_name: prev.account_name || String(found.account_name) }));
      }
      if (det?.settings?.instance_url) {
        setFormValues((prev) => ({ ...prev, instance_url: prev.instance_url || String(det.settings.instance_url) }));
      }

      // Hydrate persisted PostgreSQL behavior config
      const cfg = det?.config || {};
      if (cfg.repo_access) setRepoAccess(cfg.repo_access);
      if (Array.isArray(cfg.selected_repos)) setSelectedRepos(cfg.selected_repos);
      if (cfg.default_branch) setDefaultBranch(cfg.default_branch);
      if (Array.isArray(cfg.additional_branches)) setAdditionalBranches(cfg.additional_branches);
      if (typeof cfg.pr_scan === 'boolean') setPrScan(cfg.pr_scan);
      if (typeof cfg.pr_check === 'boolean') setPrCheck(cfg.pr_check);
      if (typeof cfg.pr_autofix === 'boolean') setPrAutofix(cfg.pr_autofix);
      if (typeof cfg.pr_comments === 'boolean') setPrComments(cfg.pr_comments);

      if (typeof cfg.aws_all_regions === 'boolean') setCloudAllRegions(cfg.aws_all_regions);
      if (cfg.aws_regions) setCloudRegions(cfg.aws_regions);
      if (cfg.cloud_cadence) setCloudCadence(cfg.cloud_cadence);
      if (cfg.k8s_namespaces) setK8sNamespaces(cfg.k8s_namespaces);
      if (Array.isArray(cfg.aws_services)) {
        setCloudServices((prev) => {
          const next = { ...prev };
          for (const k of Object.keys(next)) next[k] = cfg.aws_services.includes(k);
          return next;
        });
      }

      if (cfg.registry_filter) setRegistryFilter(cfg.registry_filter);
      if (cfg.registry_tag_filter) setRegistryTagFilter(cfg.registry_tag_filter);
      if (cfg.registry_prefs) setRegistryPrefs((p) => ({ ...p, ...cfg.registry_prefs }));
      if (cfg.registry_fail_severity) setRegistryFailSeverity(cfg.registry_fail_severity);

      if (cfg.slack_routes) setAlertRoutes(cfg.slack_routes);
      if (cfg.slack_prefs) setAlertPrefs((p) => ({ ...p, ...cfg.slack_prefs }));

      if (cfg.jira_site) setTicketSite(cfg.jira_site);
      if (cfg.jira_project) setTicketProject(cfg.jira_project);
      if (cfg.jira_map) setTicketMap(cfg.jira_map);
      if (cfg.jira_prefs) setTicketPrefs((p) => ({ ...p, ...cfg.jira_prefs }));

      if (cfg.jenkins_jobs) setCicdJobs(cfg.jenkins_jobs);
      if (typeof cfg.cicd_scan_on_pr === 'boolean') setCicdScanOnPr(cfg.cicd_scan_on_pr);
      if (typeof cfg.cicd_upload_sarif === 'boolean') setCicdUploadSarif(cfg.cicd_upload_sarif);
      if (typeof cfg.jenkins_fail_build === 'boolean') setCicdFailBuild(cfg.jenkins_fail_build);
      if (cfg.jenkins_fail_severity) setCicdFailSeverity(cfg.jenkins_fail_severity);

      if (cfg.siem_index) setSiemIndex(cfg.siem_index);
      if (cfg.siem_format) setSiemFormat(cfg.siem_format);
      if (cfg.siem_min_severity) setSiemMinSeverity(cfg.siem_min_severity);
      if (cfg.siem_streams) setSiemStreams(cfg.siem_streams);

      if (cfg.idp_prefs) setIdpPrefs((p) => ({ ...p, ...cfg.idp_prefs }));
      if (cfg.crm_prefs) setCrmPrefs((p) => ({ ...p, ...cfg.crm_prefs }));
    } finally {
      setLoading(false);
    }
  }, [provider]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const title = catalogItem?.name || provider.charAt(0).toUpperCase() + provider.slice(1);
  const description =
    catalogItem?.description || `Configure ${title} credentials, resource scope, and security automation.`;
  const isConnected =
    (catalogItem?.status || '').toLowerCase() === 'connected' ||
    (details?.overview?.connected === true);
  const authMeta = details?.auth || catalogItem || {};
  const oauthConfigured = Boolean(authMeta.oauth_configured);
  const authMode = authMeta.auth_mode || 'credentials';
  const requiredEnvVars: string[] = authMeta.required_env_vars || [];
  const callbackUrl: string | null = authMeta.callback_url || null;
  const setupUrl: string | null = authMeta.setup_url || null;

  const resources = details?.resources || [];
  const configFields: Array<{ key: string; label: string; type: string; placeholder?: string; required?: boolean }> =
    catalogItem?.config_fields?.length
      ? catalogItem.config_fields
      : [
          { key: 'account_name', label: 'Account / Workspace', type: 'text', placeholder: 'my-org', required: true },
          { key: 'token', label: 'API Token / Credential', type: 'password', placeholder: 'Enter secret token…', required: true },
        ];

  const externalIdValue = catalogItem?.connection_id
    ? `kavach-ext-${String(catalogItem.connection_id).slice(0, 12)}`
    : 'Generated upon IAM verification';
  const webhookUrlValue =
    isConnected && typeof window !== 'undefined'
      ? `${window.location.origin}/api/v1/integrations/webhooks/ingress/${provider}`
      : 'Generated after real authorization';

  const copyText = (val: string, label: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(val).then(() => toast.success(`${label} copied`)).catch(() => {});
    }
  };

  const buildBehaviorConfig = () => ({
    repo_access: repoAccess,
    selected_repos: selectedRepos,
    default_branch: defaultBranch,
    additional_branches: additionalBranches,
    pr_scan: prScan,
    pr_check: prCheck,
    pr_autofix: prAutofix,
    pr_comments: prComments,
    aws_all_regions: cloudAllRegions,
    aws_regions: cloudRegions,
    cloud_cadence: cloudCadence,
    k8s_namespaces: k8sNamespaces,
    aws_services: Object.keys(cloudServices).filter((k) => cloudServices[k]),
    registry_filter: registryFilter,
    registry_tag_filter: registryTagFilter,
    registry_prefs: registryPrefs,
    registry_fail_severity: registryFailSeverity,
    slack_routes: alertRoutes,
    slack_prefs: alertPrefs,
    jira_site: ticketSite || formValues.jira_domain || '',
    jira_project: ticketProject,
    jira_map: ticketMap,
    jira_prefs: ticketPrefs,
    jenkins_jobs: cicdJobs,
    cicd_scan_on_pr: cicdScanOnPr,
    cicd_upload_sarif: cicdUploadSarif,
    jenkins_fail_build: cicdFailBuild,
    jenkins_fail_severity: cicdFailSeverity,
    siem_index: siemIndex,
    siem_format: siemFormat,
    siem_min_severity: siemMinSeverity,
    siem_streams: siemStreams,
    idp_prefs: idpPrefs,
    crm_prefs: crmPrefs,
  });

  const handleLaunchOAuth = async () => {
    setBusy(true);
    setAuthBanner(null);
    try {
      const res = await api.integrations.authorizeOAuth(provider, {
        instance_url: formValues.instance_url || undefined,
      });
      if (res.configured && res.authorize_url) {
        window.location.href = res.authorize_url;
        return;
      }
      const msg =
        res.message ||
        `OAuth app for ${title} is not configured yet in backend/.env. Configure ${requiredEnvVars.join(', ')} or enter verified credentials below.`;
      setAuthBanner({ kind: 'warn', text: msg });
      toast.info(msg);
      authFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (err: any) {
      const msg = err?.message || `Failed to start ${title} OAuth`;
      setAuthBanner({ kind: 'err', text: msg });
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveConfigOnly = async () => {
    if (!isConnected) {
      authFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const msg = `Authorize ${title} with real credentials first before saving settings.`;
      setAuthBanner({ kind: 'warn', text: msg });
      toast.error(msg);
      return;
    }
    setBusy(true);
    try {
      await api.integrations.connectCentral({
        provider,
        config_only: true,
        config: buildBehaviorConfig(),
      });
      toast.success(`${title} settings persisted to PostgreSQL`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || `Failed to save ${title} settings`);
    } finally {
      setBusy(false);
    }
  };

  const handleCredentialConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBanner(null);

    // Ensure at least one secret/credential field was actually provided
    const missingRequired = configFields
      .filter((f) => f.required)
      .filter((f) => {
        const val =
          formValues[f.key] ||
          (f.key === 'jira_domain' ? ticketSite : '') ||
          (f.key === 'account_name' ? formValues.aws_account_id : '');
        return !val || !String(val).trim();
      });

    if (missingRequired.length > 0) {
      const msg = `Missing required field(s): ${missingRequired.map((f) => f.label).join(', ')}`;
      setAuthBanner({ kind: 'err', text: msg });
      toast.error(msg);
      return;
    }

    const acct =
      formValues.account_name ||
      formValues.aws_account_id ||
      formValues.user_email ||
      ticketSite ||
      formValues.jira_domain ||
      formValues.instance_url ||
      formValues.project_id ||
      formValues.tenant_id ||
      title;
    const token =
      formValues.token ||
      formValues.client_secret ||
      formValues.webhook_url ||
      formValues.api_token ||
      '';

    setBusy(true);
    try {
      await api.integrations.connectCentral({
        provider,
        account_name: acct,
        token: token || undefined,
        role_arn: formValues.role_arn || undefined,
        external_id: formValues.external_id || externalIdValue,
        client_id: formValues.client_id || undefined,
        client_secret: formValues.client_secret || undefined,
        tenant_id: formValues.tenant_id || undefined,
        project_id: formValues.project_id || undefined,
        instance_url: formValues.instance_url || undefined,
        webhook_url: formValues.webhook_url || undefined,
        channel: formValues.channel || undefined,
        jira_domain: ticketSite || formValues.jira_domain || undefined,
        user_email: formValues.user_email || undefined,
        credentials: formValues,
        config: buildBehaviorConfig(),
      });
      const okMsg = `${title} credentials verified live and connected.`;
      setAuthBanner({ kind: 'ok', text: okMsg });
      toast.success(okMsg);
      await loadData();
    } catch (err: any) {
      const errMsg = err?.message || `${title} verification failed`;
      setAuthBanner({ kind: 'err', text: errMsg });
      toast.error(errMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setBusy(true);
    setAuthBanner(null);
    try {
      if (provider === 'jenkins' && formValues.instance_url) {
        const res = await api.integrations.testJenkins({
          jenkins_url: formValues.instance_url,
          jenkins_username: formValues.account_name || '',
          jenkins_token: formValues.token || '',
        });
        setAuthBanner({ kind: res.success ? 'ok' : 'err', text: res.message });
        toast[res.success ? 'success' : 'error'](res.message || 'Jenkins check completed');
      } else {
        const res = await api.integrations.checkHealth(catalogItem?.connection_id || provider);
        const msg = `${title}: ${res.message} (${res.latency_ms}ms)`;
        setAuthBanner({ kind: res.healthy ? 'ok' : 'err', text: msg });
        toast[res.healthy ? 'success' : 'error'](msg);
      }
    } catch (err: any) {
      const msg = err?.message || 'Connection health check failed';
      setAuthBanner({ kind: 'err', text: msg });
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    setBusy(true);
    try {
      const res = await api.integrations.syncProvider(provider);
      toast.success(res?.message || `Synced resources from ${title}`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Sync failed');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDisconnect = async () => {
    setBusy(true);
    try {
      await api.integrations.disconnectCentral(catalogItem?.connection_id || provider);
      toast.success(`${title} disconnected`);
      setDisconnectOpen(false);
      setDisconnectInput('');
      setAuthBanner(null);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Disconnect failed');
    } finally {
      setBusy(false);
    }
  };

  const addBranchTag = () => {
    const clean = newBranch.trim();
    if (!clean) return;
    if (!additionalBranches.includes(clean)) setAdditionalBranches((p) => [...p, clean]);
    setNewBranch('');
  };

  if (loading) return <div className="kv-page">Loading {title} integration…</div>;

  const isGitProvider = ['github', 'github_enterprise', 'gitlab', 'bitbucket', 'azure_devops'].includes(provider);
  const isCicdProvider = ['jenkins', 'github_actions', 'gitlab_ci', 'circleci', 'buildkite'].includes(provider);
  const isRegistryProvider = ['docker_hub', 'aws_ecr', 'ghcr', 'acr'].includes(provider);
  const isCloudSubProvider = ['gcp', 'azure', 'oracle_cloud', 'kubernetes'].includes(provider);
  const isAlertMsgProvider = ['teams', 'email', 'webhook'].includes(provider);
  const isTicketProvider = ['servicenow', 'linear', 'pagerduty'].includes(provider);
  const isSiemProvider = ['splunk', 'sentinel', 'datadog'].includes(provider);
  const isIdpProvider = ['okta', 'entra_id'].includes(provider);

  const permsList =
    PROVIDER_PERMISSIONS[provider] || catalogItem?.supported_capabilities || ['Telemetry sync', 'Policy enforcement'];

  const cloudServicesForProvider =
    provider === 'gcp'
      ? GCP_SERVICES
      : provider === 'azure'
      ? AZURE_SERVICES
      : provider === 'oracle_cloud'
      ? OCI_SERVICES
      : K8S_CONTROLS;

  return (
    <div className="kv-page">
      <KvBackButton
        href="/integrations"
        label="Back to Integrations"
        trail={[{ label: 'Integrations', href: '/integrations' }, { label: title }]}
      />

      <div className="kv-hd">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 14,
              border: '1px solid #E5E7EB',
              background: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <ProviderLogo provider={provider} size={32} />
          </div>
          <div>
            <h1>
              {title}{' '}
              <span className={`kv-pill ${isConnected ? 'ok' : 'mu'}`} style={{ fontSize: 12 }}>
                {isConnected ? 'Connected' : 'Not connected'}
              </span>
            </h1>
            <p className="kv-sub">{description}</p>
          </div>
        </div>

        <div className="kv-btns">
          {isConnected ? (
            <>
              <button type="button" className="kv-out" disabled={busy} onClick={handleTestConnection}>
                Test connection
              </button>
              <button
                type="button"
                className="kv-cta"
                style={{ backgroundColor: '#111827' }}
                disabled={busy}
                onClick={handleSaveConfigOnly}
              >
                {busy ? 'Saving…' : 'Save changes'}
              </button>
            </>
          ) : oauthConfigured && authMode !== 'iam_role' ? (
            <button type="button" className="kv-cta" disabled={busy} onClick={handleLaunchOAuth}>
              {busy ? 'Redirecting…' : `Continue with ${title} (OAuth)`}
            </button>
          ) : (
            <button
              type="button"
              className="kv-cta"
              disabled={busy}
              onClick={() => authFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
            >
              Configure {title} credentials
            </button>
          )}
        </div>
      </div>

      {/* Live Auth / Verification Result Banner */}
      {authBanner && (
        <div className={`kv-ban ${authBanner.kind === 'ok' ? 'ok3' : authBanner.kind === 'err' ? 'er2' : 'wn'}`}>
          {authBanner.kind === 'ok' ? (
            <CheckCircle2 size={16} />
          ) : authBanner.kind === 'err' ? (
            <AlertTriangle size={16} />
          ) : (
            <Info size={16} />
          )}
          <span>{authBanner.text}</span>
          <button
            type="button"
            className="kv-ib"
            style={{ width: 28, height: 28 }}
            aria-label="Dismiss message"
            onClick={() => setAuthBanner(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Disconnected Lock Hint for Issue Trackers / Collaboration */}
      {!isConnected && (provider === 'jira' || isTicketProvider) && (
        <div className="kv-ban lk2">
          <Info size={16} />
          <span>{title} isn&rsquo;t connected yet. Authenticate with verified credentials or OAuth below to unlock ticket sync.</span>
        </div>
      )}

      {/* 2-Column Layout */}
      <div className="kv-dgrid">
        <div className="kv-stack">
          {/* TOP AUTHORIZATION & REAL VERIFICATION CARD (So users immediately authenticate cleanly — NO hidden friction or fake connect) */}
          <form ref={authFormRef} className="kv-card" onSubmit={handleCredentialConnect}>
            <div className="kv-cardh">
              <div>
                <b>{isConnected ? 'Verified Connection Credentials' : `Authenticate & Connect ${title}`}</b>
                <p>
                  {isConnected
                    ? `Verified for ${catalogItem?.account_name || title}. Rotate API key, update role, or re-run OAuth below.`
                    : oauthConfigured && authMode !== 'iam_role'
                    ? `Connect with 1-click ${title} OAuth 2.0 or verify an API credential live.`
                    : `Enter real ${title} credentials. Kavach validates directly against ${title} before saving.`}
                </p>
              </div>
              <span className={`kv-pill ${isConnected ? 'ok' : 'mu'}`}>
                {isConnected ? 'Verified' : oauthConfigured ? 'OAuth Ready' : 'Not connected'}
              </span>
            </div>

            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Real OAuth 2.0 Launcher + Founder Env Requirements */}
              {authMode.includes('oauth2') && (
                <div
                  style={{
                    border: '1px solid #E5E7EB',
                    borderRadius: 12,
                    padding: 14,
                    background: oauthConfigured ? '#EEF0FF' : '#F9FAFB',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: '#111827', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <ShieldCheck size={16} color={oauthConfigured ? '#4F46E5' : '#6B7280'} />
                      <span>
                        {oauthConfigured
                          ? `${title} OAuth 2.0 App is configured`
                          : `${title} OAuth 2.0 App not configured on server yet`}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={oauthConfigured ? 'kv-cta' : 'kv-out'}
                      style={{ height: 38 }}
                      disabled={busy}
                      onClick={handleLaunchOAuth}
                    >
                      {oauthConfigured ? `Authorize with ${title} OAuth` : 'Check OAuth config'}
                    </button>
                  </div>

                  {!oauthConfigured && requiredEnvVars.length > 0 && (
                    <div style={{ fontSize: 12.5, color: '#4B5563', lineHeight: 1.5 }}>
                      <div>
                        <b>Founder OAuth Setup:</b> Add <span className="kv-mono">{requiredEnvVars.join(', ')}</span> to{' '}
                        <span className="kv-mono">backend/.env</span>.
                      </div>
                      {callbackUrl && (
                        <div style={{ marginTop: 4 }}>
                          Callback URL: <span className="kv-mono">{callbackUrl}</span>{' '}
                          <button
                            type="button"
                            style={{ border: 0, background: 'transparent', color: '#4F46E5', fontWeight: 600, cursor: 'pointer' }}
                            onClick={() => copyText(callbackUrl, 'Callback URL')}
                          >
                            Copy
                          </button>
                          {setupUrl && (
                            <>
                              {' · '}
                              <a href={setupUrl} target="_blank" rel="noreferrer" style={{ color: '#4F46E5', fontWeight: 600 }}>
                                Open Developer Portal <ExternalLink size={11} style={{ display: 'inline' }} />
                              </a>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {authMode === 'iam_role' && !oauthConfigured && requiredEnvVars.length > 0 && (
                <div className="kv-note w">
                  <Info size={16} />
                  <span>
                    <b>Founder AWS STS Setup Required:</b> Set{' '}
                    <span className="kv-mono">{requiredEnvVars.join(', ')}</span> in <span className="kv-mono">backend/.env</span>{' '}
                    so Kavach can call live <span className="kv-mono">sts:AssumeRole</span> against customer IAM roles.
                  </span>
                </div>
              )}

              {/* Direct Verified Credential Inputs */}
              <div className="kv-c2">
                {configFields.map((f) => (
                  <label
                    key={f.key}
                    style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}
                  >
                    <span>
                      {f.label} {f.required && <i style={{ color: '#B91C1C', fontStyle: 'normal' }}>*</i>}
                    </span>
                    <input
                      type={f.type === 'password' ? 'password' : 'text'}
                      autoComplete="off"
                      className="kv-in"
                      placeholder={f.placeholder || ''}
                      value={
                        f.key === 'jira_domain'
                          ? ticketSite || formValues.jira_domain || ''
                          : formValues[f.key] || ''
                      }
                      onChange={(e) => {
                        const v = e.target.value;
                        setFormValues((prev) => ({ ...prev, [f.key]: v }));
                        if (f.key === 'jira_domain') setTicketSite(v);
                      }}
                    />
                  </label>
                ))}
              </div>

              <div className="kv-note">
                <KeyRound size={16} />
                <span>
                  Credentials are verified live with {title} and encrypted at rest using Fernet AES encryption. Never auto-connected without verification.
                </span>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="submit" className="kv-cta" disabled={busy}>
                  {busy ? 'Verifying…' : isConnected ? 'Verify & Update Credentials' : `Verify & Connect ${title}`}
                </button>
                <button type="button" className="kv-out" disabled={busy} onClick={handleTestConnection}>
                  Test live connection
                </button>
              </div>
            </div>
          </form>

          {/* 1. SOURCE CONTROL BEHAVIOR (GitHub, GitHub Enterprise, GitLab, Bitbucket, Azure DevOps) */}
          {isGitProvider && (
            <>
              <section className="kv-card">
                <div className="kv-cardh">
                  <div>
                    <b>Repository access</b>
                    <p>Choose which repositories Kavach can scan.</p>
                  </div>
                </div>
                <label className="kv-opt">
                  <input type="radio" name="ra" checked={repoAccess === 'all'} onChange={() => setRepoAccess('all')} />
                  <span>
                    <b>All repositories</b>
                    <em>
                      Everything under <span className="kv-mono">{catalogItem?.account_name || 'workspace'}/*</span>, including new ones ({resources.length} synced).
                    </em>
                  </span>
                </label>
                <label className="kv-opt">
                  <input type="radio" name="ra" checked={repoAccess === 'selected'} onChange={() => setRepoAccess('selected')} />
                  <span>
                    <b>Selected repositories</b>
                    <em>
                      {selectedRepos.length > 0
                        ? `${selectedRepos.length} selected`
                        : resources.slice(0, 2).map((r: any) => r.full_name || r.name).join(', ') || 'Select repositories below'}
                    </em>
                  </span>
                </label>
                {repoAccess === 'selected' && resources.length > 0 && (
                  <div className="kv-ckg" style={{ borderTop: '1px solid #F0F1F5' }}>
                    {resources.map((r: any) => {
                      const rk = r.full_name || r.name;
                      const checked = selectedRepos.includes(rk);
                      return (
                        <label key={r.id || rk} className="kv-ck">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedRepos((prev) =>
                                e.target.checked ? [...prev, rk] : prev.filter((x) => x !== rk)
                              )
                            }
                          />
                          {r.name}
                        </label>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="kv-card">
                <div className="kv-cardh">
                  <div>
                    <b>Branches</b>
                    <p>Which branches Kavach scans on push and schedule.</p>
                  </div>
                </div>
                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    <span>Default branch</span>
                    <KvSelect
                      ariaLabel="Default branch"
                      value={defaultBranch}
                      onChange={setDefaultBranch}
                      options={[
                        { value: 'main', label: 'main' },
                        { value: 'master', label: 'master' },
                        { value: 'develop', label: 'develop' },
                        { value: 'staging', label: 'staging' },
                      ]}
                      minWidth={260}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Additional branches</div>
                    <div className="kv-tags">
                      {additionalBranches.map((br) => (
                        <span key={br} className="kv-tag">
                          {br}
                          <button
                            type="button"
                            aria-label={`Remove ${br}`}
                            onClick={() => setAdditionalBranches((p) => p.filter((x) => x !== br))}
                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="kv-ro" style={{ marginTop: 10, maxWidth: 420 }}>
                      <input
                        className="kv-in"
                        placeholder="Add a branch or pattern, e.g. release/*"
                        value={newBranch}
                        onChange={(e) => setNewBranch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addBranchTag();
                          }
                        }}
                      />
                      <button type="button" className="kv-out" onClick={addBranchTag}>
                        Add
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              <section className="kv-card">
                <div className="kv-cardh">
                  <div>
                    <b>Pull request automation</b>
                    <p>Control what Kavach does on pull and merge requests.</p>
                  </div>
                </div>
                <label className="kv-swr">
                  <span>Scan pull requests<em>Run security checks on every PR.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={prScan} onChange={(e) => setPrScan(e.target.checked)} />
                </label>
                <label className="kv-swr">
                  <span>Report results as a PR check<em>Lets Block policies fail the check and stop a merge.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={prCheck} onChange={(e) => setPrCheck(e.target.checked)} />
                </label>
                <label className="kv-swr">
                  <span>Create fix pull requests<em>Open a PR when an Auto Fix is available.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={prAutofix} onChange={(e) => setPrAutofix(e.target.checked)} />
                </label>
                <label className="kv-swr">
                  <span>Comment findings on PRs<em>Post new findings as review comments.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={prComments} onChange={(e) => setPrComments(e.target.checked)} />
                </label>
              </section>
            </>
          )}

          {/* 2A. AWS CLOUD */}
          {provider === 'aws' && (
            <>
              <section className="kv-card">
                <div className="kv-cardh">
                  <div>
                    <b>AWS Cross-Account Trust Reference</b>
                    <p>External ID bound to this organization for STS AssumeRole.</p>
                  </div>
                </div>
                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    External ID
                    <div className="kv-ro">
                      <input className="kv-in" value={externalIdValue} disabled />
                      <button type="button" className="kv-out" onClick={() => copyText(externalIdValue, 'External ID')}>
                        Copy
                      </button>
                    </div>
                  </label>
                  <div className="kv-note">
                    <Info size={16} />
                    <span>Create an IAM role with SecurityAudit trusting Kavach&rsquo;s AWS account and requiring this External ID.</span>
                  </div>
                </div>
              </section>

              <section className="kv-card">
                <div className="kv-cardh"><b>Regions &amp; Scan Cadence</b></div>
                <label className="kv-swr">
                  <span>All enabled regions<em>Scan every region enabled in the AWS account.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={cloudAllRegions} onChange={(e) => setCloudAllRegions(e.target.checked)} />
                </label>
                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    Limit to specific regions
                    <input className="kv-in" disabled={cloudAllRegions} value={cloudRegions} onChange={(e) => setCloudRegions(e.target.value)} placeholder="us-east-1, us-west-2, eu-west-1" />
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    <span>CSPM scan cadence</span>
                    <KvSelect
                      ariaLabel="Cloud scan cadence"
                      value={cloudCadence}
                      onChange={setCloudCadence}
                      options={[
                        { value: 'Every 1 hour', label: 'Every 1 hour' },
                        { value: 'Every 6 hours', label: 'Every 6 hours' },
                        { value: 'Every 24 hours', label: 'Every 24 hours' },
                      ]}
                      minWidth={240}
                    />
                  </div>
                </div>
              </section>

              <section className="kv-card">
                <div className="kv-cardh"><div><b>Services to scan</b><p>Read-only SecurityAudit posture checks.</p></div></div>
                <div className="kv-ckg">
                  {['IAM', 'S3', 'EC2', 'EKS', 'RDS', 'Lambda'].map((svc) => (
                    <label key={svc} className="kv-ck">
                      <input type="checkbox" checked={Boolean(cloudServices[svc])} onChange={(e) => setCloudServices((p) => ({ ...p, [svc]: e.target.checked }))} />
                      {svc}
                    </label>
                  ))}
                </div>
              </section>
            </>
          )}

          {/* 2B. OTHER CLOUD & KUBERNETES (GCP, Azure, Oracle Cloud, Kubernetes) */}
          {isCloudSubProvider && (
            <>
              <section className="kv-card">
                <div className="kv-cardh">
                  <div>
                    <b>{provider === 'kubernetes' ? 'Cluster & Namespace Scope' : 'Regions & Discovery Scope'}</b>
                    <p>{provider === 'kubernetes' ? 'Control which namespaces and workloads Kavach audits.' : `Configure target regions and scan frequency for ${title}.`}</p>
                  </div>
                </div>
                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {provider === 'kubernetes' ? (
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                      Included namespaces (comma-separated, or * for all)
                      <input className="kv-in" value={k8sNamespaces} onChange={(e) => setK8sNamespaces(e.target.value)} placeholder="default, production, ingress" />
                    </label>
                  ) : (
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                      Target regions
                      <input className="kv-in" value={cloudRegions} onChange={(e) => setCloudRegions(e.target.value)} placeholder="us-central1, eastus, us-ashburn-1" />
                    </label>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    <span>Inspection frequency</span>
                    <KvSelect
                      ariaLabel="Inspection frequency"
                      value={cloudCadence}
                      onChange={setCloudCadence}
                      options={[
                        { value: 'Every 1 hour', label: 'Every 1 hour' },
                        { value: 'Every 6 hours', label: 'Every 6 hours' },
                        { value: 'Every 24 hours', label: 'Every 24 hours' },
                      ]}
                      minWidth={240}
                    />
                  </div>
                </div>
              </section>

              <section className="kv-card">
                <div className="kv-cardh"><div><b>{provider === 'kubernetes' ? 'Cluster Posture Controls' : 'Cloud Services to Audit'}</b><p>Select checks evaluated during posture sync.</p></div></div>
                <div className="kv-ckg">
                  {cloudServicesForProvider.map((svc) => (
                    <label key={svc} className="kv-ck">
                      <input type="checkbox" checked={Boolean(cloudServices[svc])} onChange={(e) => setCloudServices((p) => ({ ...p, [svc]: e.target.checked }))} />
                      {svc}
                    </label>
                  ))}
                </div>
              </section>
            </>
          )}

          {/* 3. CI/CD (Jenkins, GitHub Actions, GitLab CI, CircleCI, Buildkite) */}
          {isCicdProvider && (
            <>
              <section className="kv-card">
                <div className="kv-cardh"><div><b>Pipeline configuration</b><p>Which jobs, workflows, or pipelines Kavach checks.</p></div></div>
                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    {provider === 'jenkins' ? 'Jobs or folders' : 'Pipeline / workflow pattern'}
                    <input className="kv-in" placeholder="e.g. team/* or .github/workflows/*" value={cicdJobs} onChange={(e) => setCicdJobs(e.target.value)} />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    Webhook URL
                    <div className="kv-ro">
                      <input className="kv-in" value={webhookUrlValue} disabled />
                      <button type="button" className="kv-out" onClick={() => copyText(webhookUrlValue, 'Webhook URL')}>Copy</button>
                    </div>
                  </label>
                </div>
              </section>

              <section className="kv-card">
                <div className="kv-cardh"><b>Quality Gate &amp; Enforcement</b></div>
                <label className="kv-swr">
                  <span>Fail the build when a Block policy matches<em>Uses the same enforcement modes as Policies.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={cicdFailBuild} onChange={(e) => setCicdFailBuild(e.target.checked)} />
                </label>
                <label className="kv-swr">
                  <span>Scan on pull requests<em>Evaluate pipeline security checks on PR branches.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={cicdScanOnPr} onChange={(e) => setCicdScanOnPr(e.target.checked)} />
                </label>
                <label className="kv-swr">
                  <span>Upload SARIF results automatically<em>Publish scan annotations back to build runs.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={cicdUploadSarif} onChange={(e) => setCicdUploadSarif(e.target.checked)} />
                </label>
                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  <span>Fail on severity</span>
                  <KvSelect
                    ariaLabel="Fail on severity"
                    value={cicdFailSeverity}
                    onChange={setCicdFailSeverity}
                    options={[
                      { value: 'Critical only', label: 'Critical only' },
                      { value: 'High and above', label: 'High and above' },
                      { value: 'Medium and above', label: 'Medium and above' },
                    ]}
                    minWidth={260}
                  />
                </div>
              </section>
            </>
          )}

          {/* 4. CONTAINER REGISTRIES (Docker Hub, AWS ECR, GHCR, ACR) */}
          {isRegistryProvider && (
            <>
              <section className="kv-card">
                <div className="kv-cardh"><div><b>Image Scope &amp; Tag Filters</b><p>Control which container repositories and image tags Kavach scans.</p></div></div>
                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div className="kv-c2">
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                      Repository filter
                      <input className="kv-in" value={registryFilter} onChange={(e) => setRegistryFilter(e.target.value)} placeholder="org/* or api-*" />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                      Tag pattern
                      <input className="kv-in" value={registryTagFilter} onChange={(e) => setRegistryTagFilter(e.target.value)} placeholder="latest, v*, prod-*" />
                    </label>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    <span>Block deployment above severity</span>
                    <KvSelect
                      ariaLabel="Registry severity threshold"
                      value={registryFailSeverity}
                      onChange={setRegistryFailSeverity}
                      options={[
                        { value: 'Critical only', label: 'Critical only' },
                        { value: 'High and above', label: 'High and above' },
                        { value: 'Medium and above', label: 'Medium and above' },
                      ]}
                      minWidth={260}
                    />
                  </div>
                </div>
              </section>

              <section className="kv-card">
                <div className="kv-cardh"><b>Registry Scan &amp; SBOM Automation</b></div>
                <label className="kv-swr">
                  <span>Scan images on push webhook<em>Trigger Trivy + secret scan when new digests are pushed.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={registryPrefs.scanOnPush} onChange={(e) => setRegistryPrefs((p) => ({ ...p, scanOnPush: e.target.checked }))} />
                </label>
                <label className="kv-swr">
                  <span>Daily CVE rescan<em>Re-evaluate stored digests when OSV/NVD advisories update.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={registryPrefs.dailyRescan} onChange={(e) => setRegistryPrefs((p) => ({ ...p, dailyRescan: e.target.checked }))} />
                </label>
                <label className="kv-swr">
                  <span>Generate CycloneDX SBOM per image<em>Persist package bill of materials with every scan.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={registryPrefs.generateSbom} onChange={(e) => setRegistryPrefs((p) => ({ ...p, generateSbom: e.target.checked }))} />
                </label>
                <label className="kv-swr">
                  <span>Flag unsigned / unverified base images<em>Warn when Cosign/Notary attestation is absent.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={registryPrefs.blockUnsigned} onChange={(e) => setRegistryPrefs((p) => ({ ...p, blockUnsigned: e.target.checked }))} />
                </label>
              </section>
            </>
          )}

          {/* 5A. SLACK & MESSAGING / WEBHOOKS (Slack, Teams, Email, Webhook) */}
          {(provider === 'slack' || isAlertMsgProvider) && (
            <>
              <section className="kv-card">
                <div className="kv-cardh">
                  <div>
                    <b>{provider === 'email' ? 'Recipient Routing' : provider === 'webhook' ? 'Event Subscriptions' : 'Channel routing'}</b>
                    <p>Choose where each security event is delivered.</p>
                  </div>
                </div>
                <div className="kv-mt h">
                  <div>Event</div>
                  <div>{provider === 'email' ? 'Recipient list' : provider === 'webhook' ? 'Event Topic' : 'Channel'}</div>
                  <div>{provider === 'slack' || provider === 'teams' ? 'Mention' : 'Severity filter'}</div>
                </div>
                {[
                  ['critical', 'Critical findings'],
                  ['newFindings', 'New findings'],
                  ['scanDone', 'Scan completed'],
                  ['reportReady', 'Report ready'],
                ].map(([key, label]) => (
                  <div key={key} className="kv-mt">
                    <b>{label}</b>
                    <input
                      className="kv-in"
                      style={{ height: 38 }}
                      value={alertRoutes[key].channel}
                      onChange={(e) => setAlertRoutes((p) => ({ ...p, [key]: { ...p[key], channel: e.target.value } }))}
                    />
                    <KvSelect
                      ariaLabel={`${label} mention`}
                      height={38}
                      minWidth={140}
                      value={alertRoutes[key].mention}
                      onChange={(v) => setAlertRoutes((p) => ({ ...p, [key]: { ...p[key], mention: v } }))}
                      options={[
                        { value: 'None', label: 'None' },
                        { value: '@sec-oncall', label: '@sec-oncall' },
                        { value: '@channel', label: '@channel' },
                        { value: '@here', label: '@here' },
                      ]}
                    />
                  </div>
                ))}
              </section>

              <section className="kv-card">
                <div className="kv-cardh"><b>Notification preferences</b></div>
                <label className="kv-swr">
                  <span>{provider === 'webhook' ? 'HMAC-SHA256 payload signing' : 'Reply in threads'}<em>{provider === 'webhook' ? 'Sign X-Kavach-Signature header with secret.' : 'Group updates for the same finding cleanly.'}</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={provider === 'webhook' ? alertPrefs.hmacSign : alertPrefs.threads} onChange={(e) => setAlertPrefs((p) => (provider === 'webhook' ? { ...p, hmacSign: e.target.checked } : { ...p, threads: e.target.checked }))} />
                </label>
                <label className="kv-swr">
                  <span>Daily digest<em>Send one summary per day instead of every individual event.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={alertPrefs.digest} onChange={(e) => setAlertPrefs((p) => ({ ...p, digest: e.target.checked }))} />
                </label>
                <label className="kv-swr">
                  <span>Include Auto Fix remediation links<em>Attach clickable fix PR / diff links inside alerts.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={alertPrefs.fixLinks} onChange={(e) => setAlertPrefs((p) => ({ ...p, fixLinks: e.target.checked }))} />
                </label>
              </section>
            </>
          )}

          {/* 5B. JIRA & TICKETING / ESCALATION (Jira, ServiceNow, Linear, PagerDuty) */}
          {(provider === 'jira' || isTicketProvider) && (
            <div className={`kv-stack ${!isConnected ? 'kv-lock' : ''}`}>
              <section className="kv-card">
                <div className="kv-cardh"><div><b>Workspace, Site &amp; Project</b><p>Target project or routing destination for tickets.</p></div></div>
                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    <span>{provider === 'jira' ? 'Jira site' : provider === 'pagerduty' ? 'Escalation policy / Service' : 'Target project / queue'}</span>
                    <input className="kv-in" placeholder={provider === 'jira' ? 'https://your-org.atlassian.net' : 'SEC'} value={ticketSite} onChange={(e) => setTicketSite(e.target.value)} />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    <span>Project key</span>
                    <input className="kv-in" placeholder="SEC" value={ticketProject} onChange={(e) => setTicketProject(e.target.value)} />
                  </label>
                </div>
              </section>

              <section className="kv-card">
                <div className="kv-cardh"><div><b>Issue types and priority</b><p>Map Kavach severity to your {title} setup.</p></div></div>
                <div className="kv-mt h">
                  <div>Severity</div>
                  <div>{provider === 'pagerduty' ? 'Urgency' : 'Issue type'}</div>
                  <div>Priority</div>
                </div>
                {(['Critical', 'High', 'Medium', 'Low'] as const).map((sev) => (
                  <div key={sev} className="kv-mt">
                    <b>{sev}</b>
                    <KvSelect
                      ariaLabel={`${sev} issue type`}
                      height={38}
                      minWidth={160}
                      value={ticketMap[sev].issueType}
                      onChange={(v) => setTicketMap((p) => ({ ...p, [sev]: { ...p[sev], issueType: v } }))}
                      options={[
                        { value: 'Security Vulnerability', label: 'Security Vulnerability' },
                        { value: 'Bug', label: 'Bug' },
                        { value: 'Task', label: 'Task' },
                        { value: 'Incident', label: 'Incident' },
                      ]}
                    />
                    <KvSelect
                      ariaLabel={`${sev} priority`}
                      height={38}
                      minWidth={130}
                      value={ticketMap[sev].priority}
                      onChange={(v) => setTicketMap((p) => ({ ...p, [sev]: { ...p[sev], priority: v } }))}
                      options={[
                        { value: 'Highest', label: 'Highest' },
                        { value: 'High', label: 'High' },
                        { value: 'Medium', label: 'Medium' },
                        { value: 'Low', label: 'Low' },
                      ]}
                    />
                  </div>
                ))}
              </section>

              <section className="kv-card">
                <div className="kv-cardh"><b>Ticket automation</b></div>
                <label className="kv-swr">
                  <span>Create issues automatically<em>Open tickets for new verified findings automatically.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={ticketPrefs.autoCreate} onChange={(e) => setTicketPrefs((p) => ({ ...p, autoCreate: e.target.checked }))} />
                </label>
                <label className="kv-swr">
                  <span>Sync status back<em>Close Kavach findings when resolved in {title}.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={ticketPrefs.syncBack} onChange={(e) => setTicketPrefs((p) => ({ ...p, syncBack: e.target.checked }))} />
                </label>
                <label className="kv-swr">
                  <span>Link finding evidence<em>Attach policy rule ID and finding permalink in description.</em></span>
                  <input className="kv-sw" type="checkbox" role="switch" checked={ticketPrefs.linkFinding} onChange={(e) => setTicketPrefs((p) => ({ ...p, linkFinding: e.target.checked }))} />
                </label>
              </section>
            </div>
          )}

          {/* 6A. SIEM & TELEMETRY (Splunk, Sentinel, Datadog) */}
          {isSiemProvider && (
            <>
              <section className="kv-card">
                <div className="kv-cardh"><div><b>Event Streaming &amp; Schema</b><p>Configure destination index, format, and severity filter.</p></div></div>
                <div style={{ padding: 20, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 14 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    Target Index / Table
                    <input className="kv-in" value={siemIndex} onChange={(e) => setSiemIndex(e.target.value)} />
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    <span>Payload Format</span>
                    <KvSelect
                      ariaLabel="SIEM payload format"
                      value={siemFormat}
                      onChange={setSiemFormat}
                      options={[
                        { value: 'OCSF JSON', label: 'OCSF JSON' },
                        { value: 'CEF', label: 'CEF' },
                        { value: 'Raw Audit JSON', label: 'Raw Audit JSON' },
                      ]}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                    <span>Minimum severity</span>
                    <KvSelect
                      ariaLabel="Minimum SIEM severity"
                      value={siemMinSeverity}
                      onChange={setSiemMinSeverity}
                      options={[
                        { value: 'Critical only', label: 'Critical only' },
                        { value: 'High and above', label: 'High and above' },
                        { value: 'Medium and above', label: 'Medium and above' },
                        { value: 'All events', label: 'All events' },
                      ]}
                    />
                  </div>
                </div>
              </section>
              <section className="kv-card">
                <div className="kv-cardh"><b>Forwarded Security Streams</b></div>
                <div className="kv-ckg">
                  {SIEM_STREAMS.map((st) => (
                    <label key={st} className="kv-ck">
                      <input type="checkbox" checked={Boolean(siemStreams[st])} onChange={(e) => setSiemStreams((p) => ({ ...p, [st]: e.target.checked }))} />
                      {st}
                    </label>
                  ))}
                </div>
              </section>
            </>
          )}

          {/* 6B. IDENTITY & SSO (Okta, Microsoft Entra ID) */}
          {isIdpProvider && (
            <section className="kv-card">
              <div className="kv-cardh"><div><b>Directory &amp; SSO Governance</b><p>Synchronize security teams, RBAC roles, and SSO enforcement.</p></div></div>
              <label className="kv-swr">
                <span>Sync SCIM users and security groups<em>Keep workspace membership synchronized automatically.</em></span>
                <input className="kv-sw" type="checkbox" role="switch" checked={idpPrefs.syncGroups} onChange={(e) => setIdpPrefs((p) => ({ ...p, syncGroups: e.target.checked }))} />
              </label>
              <label className="kv-swr">
                <span>Map directory groups to Kavach RBAC roles<em>Assign Admin, SecOps, or ReadOnly roles by IdP group.</em></span>
                <input className="kv-sw" type="checkbox" role="switch" checked={idpPrefs.mapRbac} onChange={(e) => setIdpPrefs((p) => ({ ...p, mapRbac: e.target.checked }))} />
              </label>
              <label className="kv-swr">
                <span>Auto-revoke access on suspended user<em>Invalidate Kavach sessions if user is deactivated in {title}.</em></span>
                <input className="kv-sw" type="checkbox" role="switch" checked={idpPrefs.autoDeprovision} onChange={(e) => setIdpPrefs((p) => ({ ...p, autoDeprovision: e.target.checked }))} />
              </label>
              <label className="kv-swr">
                <span>Require SSO login for organization members<em>Disable password login for members when IdP is verified.</em></span>
                <input className="kv-sw" type="checkbox" role="switch" checked={idpPrefs.requireSso} onChange={(e) => setIdpPrefs((p) => ({ ...p, requireSso: e.target.checked }))} />
              </label>
            </section>
          )}

          {/* 7. CRM & CUSTOMER LIFECYCLE (HubSpot) */}
          {provider === 'hubspot' && (
            <section className="kv-card">
              <div className="kv-cardh">
                <div>
                  <b>Customer Lifecycle Synchronization</b>
                  <p>Control which entities synchronize bi-directionally with HubSpot.</p>
                </div>
                <Link href="/integrations/hubspot" className="kv-out" style={{ height: 36 }}>
                  Open CRM Telemetry
                </Link>
              </div>
              {[
                ['syncLeads', 'Marketing & inbound leads', 'Sync contact signups cleanly with HubSpot Contacts.'],
                ['syncUsers', 'User directory', 'Reflect verified workspace owners and security admins.'],
                ['syncOrgs', 'Organizations & Companies', 'Create or update HubSpot Company records per tenant.'],
                ['syncBilling', 'Subscription & deals', 'Keep enterprise plan upgrades synced in Deals.'],
                ['syncDemos', 'Walkthrough bookings', 'Log Cal.com security walkthroughs as engagements.'],
                ['syncSupport', 'Support tickets', 'Open HubSpot Service tickets from workspace support.'],
              ].map(([k, titleTxt, subTxt]) => (
                <label key={k} className="kv-swr">
                  <span>{titleTxt}<em>{subTxt}</em></span>
                  <input
                    className="kv-sw"
                    type="checkbox"
                    role="switch"
                    checked={Boolean((crmPrefs as any)[k])}
                    onChange={(e) => setCrmPrefs((p) => ({ ...p, [k]: e.target.checked }))}
                  />
                </label>
              ))}
            </section>
          )}

          {/* LOGS CARD WITH SEGMENTED SWITCHER */}
          <section id="logs" className="kv-card">
            <div className="kv-cardh" style={{ flexWrap: 'wrap' }}>
              <b>Logs</b>
              <div className="kv-seg" role="tablist">
                <button type="button" className={logTab === 'activity' ? 'on' : ''} onClick={() => setLogTab('activity')}>
                  Activity ({resources.length})
                </button>
                <button type="button" className={logTab === 'webhooks' ? 'on' : ''} onClick={() => setLogTab('webhooks')}>
                  Webhook events ({deadLetters.length})
                </button>
                <button type="button" className={logTab === 'permissions' ? 'on' : ''} onClick={() => setLogTab('permissions')}>
                  Permission changes ({rules.length})
                </button>
              </div>
            </div>
            <div style={{ padding: 20 }}>
              {logTab === 'activity' &&
                (resources.length === 0 ? (
                  <div style={{ border: '1px dashed #D1D5DB', borderRadius: 12, padding: 20, textAlign: 'center', color: '#6B7280', fontSize: 14 }}>
                    No activity recorded yet. Real syncs, verification tests, and webhook deliveries will appear here.
                  </div>
                ) : (
                  <div className="kavach-table-responsive">
                    <table className="kv-rt2">
                    <thead>
                      <tr>
                        <th>Resource</th>
                        <th>Type</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resources.slice(0, 10).map((r: any, idx: number) => (
                        <tr key={r.id || idx}>
                          <td><b>{r.name || r.full_name || r.resource_id}</b></td>
                          <td><span className="kv-chip">{r.type || provider}</span></td>
                          <td><span className="kv-pill ok">{r.status || 'Active'}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                ))}
              {logTab === 'webhooks' &&
                (deadLetters.length === 0 ? (
                  <div style={{ border: '1px dashed #D1D5DB', borderRadius: 12, padding: 20, textAlign: 'center', color: '#6B7280', fontSize: 14 }}>
                    No webhook delivery events recorded yet.
                  </div>
                ) : (
                  deadLetters.map((d: any) => (
                    <div key={d.id} className="kv-kv">
                      <span>{d.event_type || 'Webhook'}</span>
                      <b style={{ color: '#B91C1C' }}>{d.error_message || d.reason || 'Failed'}</b>
                    </div>
                  ))
                ))}
              {logTab === 'permissions' &&
                (rules.length === 0 ? (
                  <div style={{ border: '1px dashed #D1D5DB', borderRadius: 12, padding: 20, textAlign: 'center', color: '#6B7280', fontSize: 14 }}>
                    No permission or automation rule changes recorded yet.
                  </div>
                ) : (
                  rules.map((r: any) => (
                    <div key={r.id} className="kv-kv">
                      <span>{r.name}</span>
                      <b>{r.event_trigger || r.action_type}</b>
                    </div>
                  ))
                ))}
            </div>
          </section>
        </div>

        {/* Right Sidebar Cards */}
        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh"><b>Authorization</b></div>
            <div className="kv-kv">
              <span>Method</span>
              <b>
                {authMode === 'iam_role'
                  ? 'IAM Role (STS AssumeRole)'
                  : oauthConfigured
                  ? 'OAuth 2.0 + Token'
                  : 'Verified Credentials'}
              </b>
            </div>
            <div className="kv-kv">
              <span>Status</span>
              <b><span className={`kv-pill ${isConnected ? 'ok' : 'mu'}`}>{isConnected ? 'Connected' : 'Not connected'}</span></b>
            </div>
            {catalogItem?.account_name && (
              <div className="kv-kv">
                <span>Account</span>
                <b>{catalogItem.account_name}</b>
              </div>
            )}
            <div style={{ padding: 20, paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {isConnected ? (
                <>
                  {oauthConfigured && (
                    <button type="button" className="kv-out" style={{ width: '100%' }} disabled={busy} onClick={handleLaunchOAuth}>
                      Re-authorize with OAuth
                    </button>
                  )}
                  <button
                    type="button"
                    className="kv-out dng"
                    style={{ width: '100%' }}
                    disabled={busy}
                    onClick={() => {
                      setDisconnectOpen(true);
                      setDisconnectInput('');
                    }}
                  >
                    <Unplug size={15} /> Disconnect
                  </button>
                </>
              ) : (
                <>
                  <p style={{ margin: 0, fontSize: 13, color: '#6B7280', lineHeight: 1.55 }}>
                    Real verification required. Authorize with OAuth or enter valid credentials in the form to connect {title}.
                  </p>
                  {oauthConfigured && authMode !== 'iam_role' && (
                    <button type="button" className="kv-cta" style={{ width: '100%', justifyContent: 'center' }} disabled={busy} onClick={handleLaunchOAuth}>
                      {busy ? 'Redirecting…' : `Authorize ${title} OAuth`}
                    </button>
                  )}
                </>
              )}
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh"><b>Connection health</b></div>
            <div className="kv-kv">
              <span>Status</span>
              <b><span className={`kv-pill ${isConnected ? 'ok' : 'mu'}`}>{catalogItem?.health || (isConnected ? 'HEALTHY' : 'NOT_CONFIGURED')}</span></b>
            </div>
            <div className="kv-kv">
              <span>Last successful sync</span>
              <b>{catalogItem?.last_synced_at || '—'}</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="kv-ro">
                <button type="button" className="kv-out" style={{ flex: 1 }} disabled={busy || !isConnected} onClick={handleTestConnection}>
                  Test connection
                </button>
                <button type="button" className="kv-out" style={{ flex: 1 }} disabled={busy || !isConnected} onClick={handleSync}>
                  Sync now
                </button>
              </div>
              <div style={{ border: '1px dashed #D1D5DB', borderRadius: 10, padding: 14, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
                {isConnected ? 'Click Test connection to run a live credential check.' : 'Connect with real credentials first.'}
              </div>
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh"><b>Permissions</b></div>
            {permsList.map((perm: string) => (
              <div key={perm} className="kv-pm2">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  {isConnected ? <Check size={14} color="#166534" /> : <Lock size={14} color="#6B7280" />}
                  {perm}
                </span>
                <span className={`kv-chp ${isConnected ? 'ok' : ''}`}>{isConnected ? 'Validated' : 'Not validated'}</span>
              </div>
            ))}
          </section>
        </div>
      </div>

      {/* Disconnect Confirmation Modal */}
      {disconnectOpen && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 80,
          }}
          onClick={() => setDisconnectOpen(false)}
        >
          <div
            className="kv-card"
            style={{ width: '100%', maxWidth: 460, padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#111827' }}>Disconnect {title}?</h3>
              <button type="button" className="kv-ib" style={{ width: 34, height: 34 }} onClick={() => setDisconnectOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563', lineHeight: 1.55 }}>
              Kavach stops syncing and revokes encrypted credentials immediately.
            </p>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
              <span>Type <code>{title}</code> to confirm</span>
              <input className="kv-in" placeholder={title} value={disconnectInput} onChange={(e) => setDisconnectInput(e.target.value)} />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="kv-out" onClick={() => setDisconnectOpen(false)}>Cancel</button>
              <button
                type="button"
                className="kv-out dng"
                disabled={busy || disconnectInput.trim().toLowerCase() !== title.trim().toLowerCase()}
                onClick={handleConfirmDisconnect}
              >
                <Unplug size={15} /> {busy ? 'Disconnecting…' : 'Disconnect'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
