'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  KeyRound,
  Laptop,
  Plug,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { getAuthToken } from '@/lib/auth/token';
import { toast } from '@/lib/toast';
import { KvSelect } from '@/components/redesign/KvSelect';
import '@/components/redesign/redesign.css';

const API_BASE = typeof window !== 'undefined' ? '' : (process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000');

interface BillingOverview {
  account_id: string;
  plan_tier: string;
  status: string;
  billing_cycle?: string;
  auto_renew?: boolean;
  cancel_at_period_end?: boolean;
  current_price_usd?: number;
  total_credits: number;
  consumed_credits: number;
  remaining_credits: number;
  usage_percent: number;
  total_scans_count: number;
  open_findings_count: number;
  critical_findings_count: number;
  days_until_reset: number;
  days_remaining_pace: number;
  cycle_start?: string | null;
  cycle_end?: string | null;
  has_payment_method?: boolean;
  payment_method?: {
    brand: string;
    last4: string;
    exp: string;
  } | null;
  billing_email: string;
  billing_name: string;
  payment_gateway?: {
    configured: boolean;
    provider?: string | null;
    mode?: string;
    message?: string;
  };
  usage_by_product: {
    code_security: number;
    secrets: number;
    dependencies: number;
    supply_chain?: number;
    container?: number;
    cloud?: number;
    iac?: number;
    api_security?: number;
    mcp_security?: number;
  };
}

interface TransactionItem {
  id: string;
  date: string;
  created_at: string;
  activity: string;
  amount: number;
  activity_type: string;
  target_repo?: string;
}

interface InvoiceItem {
  id: string;
  invoice_number: string;
  date: string;
  description: string;
  amount: string;
  raw_amount: number;
  currency: string;
  status: string;
  pdf_url: string;
}

interface TeamMember {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: string;
  status: string;
  last_active: string;
  invite_url?: string;
  can_revoke?: boolean;
}

interface ActiveSession {
  id: string;
  client_name: string;
  ip_address: string;
  location: string;
  last_active: string;
  created_at: string;
  is_current: boolean;
}

function luhnValid(raw: string): boolean {
  const d = raw.replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(d) || new Set(d).size === 1) return false;
  let sum = 0;
  for (let i = d.length - 1, alt = false; i >= 0; i--, alt = !alt) {
    let n = parseInt(d[i], 10);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

function detectBrand(cardNum: string): string {
  const d = cardNum.replace(/[\s-]/g, '');
  if (d.startsWith('4')) return 'VISA';
  if (/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/.test(d)) return 'MASTERCARD';
  if (/^(34|37)/.test(d)) return 'AMEX';
  if (/^(6011|65|64[4-9])/.test(d)) return 'DISCOVER';
  return 'CARD';
}

function SettingsContent({ defaultTab }: { defaultTab?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab') || defaultTab || 'profile';
  const initialTab = ['profile', 'team', 'billing', 'usage'].includes(rawTab) ? rawTab : 'profile';

  const [activeTab, setActiveTab] = useState<string>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    router.replace(`/settings?tab=${tab}`, { scroll: false });
  };

  const [loading, setLoading] = useState<boolean>(true);
  const [user, setUser] = useState<any>(null);
  const [overview, setOverview] = useState<BillingOverview | null>(null);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [teamData, setTeamData] = useState<{
    members: TeamMember[];
    total_seats: number;
    used_seats: number;
    pending_invites_count: number;
    team_plan_seats: number;
  } | null>(null);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);

  // Profile fields persisted in PostgreSQL
  const [fullName, setFullName] = useState('');
  const [roleTitle, setRoleTitle] = useState('Owner');
  const [timezone, setTimezone] = useState('Asia/Kolkata (IST)');
  const [language, setLanguage] = useState('English');
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [notifScan, setNotifScan] = useState(true);
  const [notifCrit, setNotifCrit] = useState(true);
  const [notifLowCreds, setNotifLowCreds] = useState(true);
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [passwordChangedAt, setPasswordChangedAt] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Team invite
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [inviting, setInviting] = useState(false);

  // Usage ledger filter
  const [txFilter, setTxFilter] = useState('all');

  // Modals
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const [sessionsModalOpen, setSessionsModalOpen] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);

  const [mfaModalOpen, setMfaModalOpen] = useState(false);
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; totp_uri: string; recovery_codes: string[] } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [verifyingMfa, setVerifyingMfa] = useState(false);

  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [cardNumber, setCardNumber] = useState('');
  const [cardExp, setCardExp] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [cardName, setCardName] = useState('');
  const [cardEmail, setCardEmail] = useState('');
  const [savingCard, setSavingCard] = useState(false);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState('');
  const [deletingAcct, setDeletingAcct] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [meRes, ovRes, txRes, invRes, teamRes, sessRes] = await Promise.all([
        api.auth.me().catch(() => null),
        api.get('/api/v1/billing/overview', { bypassCache: true }).catch(() => null),
        api.get('/api/v1/billing/transactions?limit=100', { bypassCache: true }).catch(() => []),
        api.get('/api/v1/billing/invoices', { bypassCache: true }).catch(() => []),
        api.get('/api/v1/billing/team', { bypassCache: true }).catch(() => null),
        api.get('/api/v1/auth/sessions', { bypassCache: true }).catch(() => []),
      ]);

      if (meRes) {
        const me: any = meRes;
        setUser(me);
        setFullName(me.name || '');
        setAvatarPreview(me.avatar_url || null);
        setMfaEnabled(Boolean(me.mfa_enabled));
        const prefs = me.onboarding_state?.preferences || {};
        setRoleTitle(prefs.role_title || (me.is_superuser ? 'Owner' : 'Member'));
        setTimezone(prefs.timezone || 'Asia/Kolkata (IST)');
        setLanguage(prefs.language || 'English');
        setPasswordChangedAt(prefs.password_changed_at || null);
        if (prefs.notifications) {
          if (typeof prefs.notifications.scan_completed === 'boolean') setNotifScan(prefs.notifications.scan_completed);
          if (typeof prefs.notifications.critical_findings === 'boolean') setNotifCrit(prefs.notifications.critical_findings);
          if (typeof prefs.notifications.low_credits === 'boolean') setNotifLowCreds(prefs.notifications.low_credits);
        }
      }
      if (ovRes) setOverview(ovRes);
      if (Array.isArray(txRes)) setTransactions(txRes);
      if (Array.isArray(invRes)) setInvoices(invRes);
      if (teamRes) setTeamData(teamRes);
      if (Array.isArray(sessRes)) setSessions(sessRes);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const onBillingUpdated = () => {
      fetchData();
    };
    window.addEventListener('kavach:billing-updated', onBillingUpdated);
    return () => window.removeEventListener('kavach:billing-updated', onBillingUpdated);
  }, [fetchData]);

  const initials = (fullName || user?.email || '?')
    .split(' ')
    .map((p: string) => p[0])
    .filter(Boolean)
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!fullName.trim()) {
      toast.error('Full name cannot be empty.');
      return;
    }
    setSavingProfile(true);
    try {
      const updated = await api.patch('/api/v1/auth/profile', {
        name: fullName.trim(),
        role_title: roleTitle,
        timezone,
        language,
        notifications: {
          scan_completed: notifScan,
          critical_findings: notifCrit,
          low_credits: notifLowCreds,
        },
      });
      setUser(updated);
      window.dispatchEvent(new Event('kavach:profile-updated'));
      toast.success('Profile preferences saved to PostgreSQL.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Image must be 2 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      try {
        await api.patch('/api/v1/auth/profile', { avatar_url: dataUrl });
        setAvatarPreview(dataUrl);
        window.dispatchEvent(new Event('kavach:profile-updated'));
        toast.success('Profile photo updated.');
      } catch (err: any) {
        toast.error(err?.message || 'Photo upload failed.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleNotificationToggle = async (key: 'scan_completed' | 'critical_findings' | 'low_credits', nextVal: boolean) => {
    const payload = {
      scan_completed: key === 'scan_completed' ? nextVal : notifScan,
      critical_findings: key === 'critical_findings' ? nextVal : notifCrit,
      low_credits: key === 'low_credits' ? nextVal : notifLowCreds,
    };
    if (key === 'scan_completed') setNotifScan(nextVal);
    if (key === 'critical_findings') setNotifCrit(nextVal);
    if (key === 'low_credits') setNotifLowCreds(nextVal);
    try {
      await api.patch('/api/v1/auth/profile', { notifications: payload });
      toast.success('Notification preference updated.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save preference.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match.');
      return;
    }
    setSavingPw(true);
    try {
      const res = await api.post('/api/v1/auth/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setPasswordChangedAt(res?.password_changed_at || new Date().toISOString());
      setPwModalOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password updated cleanly.');
    } catch (err: any) {
      toast.error(err?.message || 'Password update failed.');
    } finally {
      setSavingPw(false);
    }
  };

  const handleToggleMfa = async (next: boolean) => {
    if (!next) {
      try {
        await api.post('/api/v1/auth/mfa/disable', {});
        setMfaEnabled(false);
        toast.success('Two-factor authentication disabled.');
      } catch (err: any) {
        toast.error(err?.message || 'Failed to disable 2FA.');
      }
      return;
    }
    try {
      const setup = await api.post('/api/v1/auth/mfa/setup', {});
      setMfaSetup(setup);
      setMfaCode('');
      setMfaModalOpen(true);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to initiate 2FA setup.');
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaSetup || !mfaCode.trim()) return;
    setVerifyingMfa(true);
    try {
      await api.post('/api/v1/auth/mfa/verify', {
        code: mfaCode.trim(),
        secret: mfaSetup.secret,
        email: user?.email,
      });
      setMfaEnabled(true);
      setMfaModalOpen(false);
      toast.success('Two-factor authentication enabled.');
    } catch (err: any) {
      toast.error(err?.message || 'Invalid verification code.');
    } finally {
      setVerifyingMfa(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setRevokingSessionId(sessionId);
    try {
      await api.delete(`/api/v1/auth/sessions/${sessionId}`);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      toast.success('Session revoked.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to revoke session.');
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleRevokeAllOtherSessions = async () => {
    try {
      await api.delete('/api/v1/auth/sessions');
      const fresh = await api.get('/api/v1/auth/sessions');
      setSessions(Array.isArray(fresh) ? fresh : []);
      toast.success('All other sessions revoked.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to revoke sessions.');
    }
  };

  const handleInviteTeammate = async (e: React.FormEvent) => {
    e.preventDefault();
    const emailClean = inviteEmail.trim().toLowerCase();
    if (!emailClean || !emailClean.includes('@') || !emailClean.includes('.')) {
      toast.error('Please enter a valid work email address.');
      return;
    }
    setInviting(true);
    try {
      const res: any = await api.post('/api/v1/billing/team/invite', { email: emailClean, role: inviteRole });
      if (res?.member) {
        setTeamData((prev) => {
          if (!prev) {
            return {
              members: [res.member],
              total_seats: 1,
              used_seats: 1,
              pending_invites_count: 1,
              team_plan_seats: 10,
            };
          }
          const filtered = prev.members.filter((m) => m.email.toLowerCase() !== emailClean);
          const nextMembers = [...filtered, res.member];
          const pendingCnt = nextMembers.filter((m) => m.status === 'Pending').length;
          return {
            ...prev,
            members: nextMembers,
            pending_invites_count: pendingCnt,
          };
        });
      }
      toast.success(
        res?.email_sent
          ? `Invitation email sent to ${emailClean}.`
          : `Added ${emailClean} to your team (${res?.member?.role || inviteRole}). You can copy their invite link or assign findings right away.`
      );
      setInviteEmail('');
      await fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to invite teammate.');
    } finally {
      setInviting(false);
    }
  };

  const handleRevokeInvite = async (invId: string, email: string) => {
    try {
      await api.delete(`/api/v1/billing/team/invite/${encodeURIComponent(invId)}`);
      toast.success(`Removed pending invite for ${email}.`);
      await fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to remove invite.');
    }
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!luhnValid(cardNumber)) {
      toast.error('Invalid card number (failed Luhn checksum check).');
      return;
    }
    setSavingCard(true);
    try {
      await api.post('/api/v1/billing/payment-method', {
        card_number: cardNumber,
        exp: cardExp,
        cvc: cardCvc,
        card_name: cardName || fullName || user?.name || '',
        billing_email: cardEmail || user?.email || '',
      });
      toast.success('Payment card verified and saved.');
      setCardModalOpen(false);
      setCardNumber('');
      setCardExp('');
      setCardCvc('');
      fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to verify payment card.');
    } finally {
      setSavingCard(false);
    }
  };

  const handleRemoveCard = async () => {
    if (!window.confirm('Remove your saved payment method from billing settings?')) return;
    try {
      await api.delete('/api/v1/billing/payment-method');
      toast.success('Saved payment card removed.');
      fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to remove card.');
    }
  };

  const handleCancelSubscription = async () => {
    if (!window.confirm('Cancel your current subscription plan? Your credits remain until cycle end.')) return;
    try {
      await api.post('/api/v1/billing/cancel', {});
      toast.success('Subscription cancelled.');
      window.dispatchEvent(new Event('kavach:billing-updated'));
      fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to cancel subscription.');
    }
  };

  const handleResumeSubscription = async () => {
    try {
      await api.post('/api/v1/billing/resume', {});
      toast.success('Subscription renewal resumed.');
      window.dispatchEvent(new Event('kavach:billing-updated'));
      fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to resume subscription.');
    }
  };

  const handleDowngradeToFree = async () => {
    if (!window.confirm('Downgrade your subscription to the Free tier (100 credits)?')) return;
    try {
      await api.post('/api/v1/billing/downgrade', {});
      toast.success('Downgraded to Free tier.');
      window.dispatchEvent(new Event('kavach:billing-updated'));
      fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to downgrade plan.');
    }
  };

  const downloadInvoiceBinary = async (urlPath: string, fallbackName: string) => {
    try {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}${urlPath}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j?.detail || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const m = cd.match(/filename="?([^"]+)"?/);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = m ? m[1] : fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to download invoice.');
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeletingAcct(true);
    try {
      await api.delete('/api/v1/auth/me', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm_email: deleteConfirmEmail }),
      });
      toast.success('Account deactivated.');
      router.push('/login');
    } catch (err: any) {
      toast.error(err?.message || 'Confirmation failed.');
    } finally {
      setDeletingAcct(false);
    }
  };

  const productUsageItems = [
    { key: 'code_security', label: 'Code Security', value: overview?.usage_by_product?.code_security ?? 0, color: '#2563EB' },
    { key: 'secrets', label: 'Secrets Detection', value: overview?.usage_by_product?.secrets ?? 0, color: '#DC2626' },
    { key: 'dependencies', label: 'Dependencies (SCA)', value: overview?.usage_by_product?.dependencies ?? 0, color: '#D97706' },
    { key: 'supply_chain', label: 'Supply Chain', value: overview?.usage_by_product?.supply_chain ?? 0, color: '#0F766E' },
    { key: 'container', label: 'Container Security', value: overview?.usage_by_product?.container ?? 0, color: '#0284C7' },
    { key: 'cloud', label: 'Cloud Security', value: overview?.usage_by_product?.cloud ?? 0, color: '#0369A1' },
    { key: 'iac', label: 'IaC Security', value: overview?.usage_by_product?.iac ?? 0, color: '#B45309' },
    { key: 'api_security', label: 'API Security', value: overview?.usage_by_product?.api_security ?? 0, color: '#1D4ED8' },
    { key: 'mcp_security', label: 'MCP Security', value: overview?.usage_by_product?.mcp_security ?? 0, color: '#374151' },
  ];
  const maxProdVal = Math.max(1, ...productUsageItems.map((p) => p.value));

  const filteredTx = transactions.filter((t) => {
    if (txFilter === 'all') return true;
    return t.activity_type.toLowerCase().includes(txFilter.toLowerCase());
  });

  return (
    <div className="kv-page">
      <div className="kv-hd">
        <div>
          <h1>Settings</h1>
          <p className="kv-sub">Manage your account profile, security controls, team access, billing, and credit consumption.</p>
        </div>
        <div className="kv-btns">
          <Link href="/integrations?tab=mcp" className="kv-out">
            <Plug size={15} /> MCP Connections
          </Link>
          <Link href="/checkout?plan=pro" className="kv-cta">
            Upgrade plan
          </Link>
        </div>
      </div>

      <section className="kv-card">
        <div className="kv-tabs">
          {[
            ['profile', 'Profile'],
            ['team', 'Team'],
            ['billing', 'Billing & Plan'],
            ['usage', 'Usage & Credits'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`kv-tab ${activeTab === key ? 'on' : ''}`}
              onClick={() => handleTabChange(key)}
            >
              {label}
              {key === 'team' && teamData ? <span className="kv-cnt">{teamData.members.length}</span> : null}
              {key === 'billing' && invoices.length > 0 ? <span className="kv-cnt">{invoices.length}</span> : null}
              {key === 'usage' && overview ? <span className="kv-cnt">{overview.remaining_credits}</span> : null}
            </button>
          ))}
        </div>

        {/* TAB 1: PROFILE */}
        {activeTab === 'profile' && (
          <div className="kavach-stack-md" style={{ padding: 20, display: 'grid', gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 1fr)', gap: 20 }}>
            <section className="kv-card" style={{ boxShadow: 'none' }}>
              <div className="kv-cardh">
                <div>
                  <b>Personal information</b>
                  <p>Synced to PostgreSQL user profile and preferences.</p>
                </div>
              </div>
              <form onSubmit={handleSaveProfile} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: '50%',
                      background: '#111827',
                      color: '#fff',
                      fontWeight: 700,
                      fontSize: 18,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                      flexShrink: 0,
                    }}
                  >
                    {avatarPreview ? (
                      <img src={avatarPreview} alt="Avatar" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      initials
                    )}
                  </div>
                  <div>
                    <input ref={fileInputRef} type="file" accept="image/png,image/jpeg" style={{ display: 'none' }} onChange={handleAvatarUpload} />
                    <button type="button" className="kv-out" style={{ height: 34, fontSize: 12.5 }} onClick={() => fileInputRef.current?.click()}>
                      Change photo
                    </button>
                    <div style={{ fontSize: 12, color: '#6B7280', marginTop: 4 }}>JPG or PNG, up to 2 MB</div>
                  </div>
                </div>

                <div className="kavach-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Full name</label>
                    <input type="text" className="kv-in" value={fullName} onChange={(e) => setFullName(e.target.value)} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Role</label>
                    <KvSelect
                      value={roleTitle}
                      onChange={setRoleTitle}
                      ariaLabel="User role"
                      style={{ width: '100%' }}
                      options={[
                        { value: 'Owner', label: 'Owner' },
                        { value: 'Admin', label: 'Admin' },
                        { value: 'Security Engineer', label: 'Security Engineer' },
                        { value: 'Developer', label: 'Developer' },
                      ]}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Email address</label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0 12px',
                      height: 40,
                      border: '1px solid #E5E7EB',
                      borderRadius: 10,
                      background: '#F9FAFB',
                      fontSize: 13.5,
                    }}
                  >
                    <span>{user?.email || 'Loading…'}</span>
                    <span className={`kv-pill ${user?.is_verified ? 'ok' : 'mu'}`} style={{ fontSize: 11 }}>
                      {user?.is_verified ? 'Verified' : 'Unverified'}
                    </span>
                  </div>
                </div>

                <div className="kavach-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Timezone</label>
                    <KvSelect
                      value={timezone}
                      onChange={setTimezone}
                      ariaLabel="Timezone"
                      style={{ width: '100%' }}
                      options={[
                        { value: 'Asia/Kolkata (IST)', label: 'Asia/Kolkata (IST)' },
                        { value: 'UTC', label: 'UTC' },
                        { value: 'America/New_York (EST)', label: 'America/New_York (EST)' },
                        { value: 'Europe/London (GMT)', label: 'Europe/London (GMT)' },
                      ]}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Language</label>
                    <KvSelect
                      value={language}
                      onChange={setLanguage}
                      ariaLabel="Language"
                      style={{ width: '100%' }}
                      options={[
                        { value: 'English', label: 'English' },
                        { value: 'English (UK)', label: 'English (UK)' },
                      ]}
                    />
                  </div>
                </div>

                <div>
                  <button type="submit" disabled={savingProfile} className="kv-cta">
                    {savingProfile ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </form>
            </section>

            <div className="kv-stack">
              <section className="kv-card" style={{ boxShadow: 'none' }}>
                <div className="kv-cardh">
                  <b>Security &amp; authentication</b>
                </div>
                <div className="kv-kv">
                  <div>
                    <b>Password</b>
                    <div style={{ fontSize: 12, color: '#6B7280' }}>
                      {passwordChangedAt
                        ? `Last changed ${new Date(passwordChangedAt).toLocaleDateString()}`
                        : `Auth provider: ${user?.auth_provider || 'email'}`}
                    </div>
                  </div>
                  <button type="button" className="kv-out" style={{ height: 34, fontSize: 12.5 }} onClick={() => setPwModalOpen(true)}>
                    Change
                  </button>
                </div>
                <label className="kv-swr" style={{ padding: '12px 20px' }}>
                  <span>
                    <b style={{ display: 'block', fontSize: 13.5 }}>Two-factor authentication</b>
                    <span style={{ fontSize: 12, color: '#6B7280' }}>
                      {mfaEnabled ? 'Authenticator app enabled' : 'Not enabled'}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="kv-sw"
                    checked={mfaEnabled}
                    onChange={(e) => handleToggleMfa(e.target.checked)}
                  />
                </label>
                <div className="kv-kv">
                  <div>
                    <b>Active sessions</b>
                    <div style={{ fontSize: 12, color: '#6B7280' }}>
                      {sessions.length} active session{sessions.length === 1 ? '' : 's'}
                      {sessions[0]?.location ? ` · ${sessions[0].location}` : ''}
                    </div>
                  </div>
                  <button type="button" className="kv-out" style={{ height: 34, fontSize: 12.5 }} onClick={() => setSessionsModalOpen(true)}>
                    Manage
                  </button>
                </div>
              </section>

              <section className="kv-card" style={{ boxShadow: 'none' }}>
                <div className="kv-cardh">
                  <b>Notifications</b>
                </div>
                <label className="kv-swr" style={{ padding: '12px 20px' }}>
                  <span>
                    <b style={{ display: 'block', fontSize: 13.5 }}>Scan completed</b>
                    <span style={{ fontSize: 12, color: '#6B7280' }}>Email alert when a repository scan completes</span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="kv-sw"
                    checked={notifScan}
                    onChange={(e) => handleNotificationToggle('scan_completed', e.target.checked)}
                  />
                </label>
                <label className="kv-swr" style={{ padding: '12px 20px' }}>
                  <span>
                    <b style={{ display: 'block', fontSize: 13.5 }}>Critical findings</b>
                    <span style={{ fontSize: 12, color: '#6B7280' }}>Instant alert when critical vulnerabilities are detected</span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="kv-sw"
                    checked={notifCrit}
                    onChange={(e) => handleNotificationToggle('critical_findings', e.target.checked)}
                  />
                </label>
                <label className="kv-swr" style={{ padding: '12px 20px' }}>
                  <span>
                    <b style={{ display: 'block', fontSize: 13.5 }}>Low credits warning</b>
                    <span style={{ fontSize: 12, color: '#6B7280' }}>Alert when remaining balance reaches 20%</span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="kv-sw"
                    checked={notifLowCreds}
                    onChange={(e) => handleNotificationToggle('low_credits', e.target.checked)}
                  />
                </label>
              </section>

              <section className="kv-card" style={{ boxShadow: 'none', borderColor: '#FECACA' }}>
                <div className="kv-cardh" style={{ background: '#FEF2F2' }}>
                  <div>
                    <b style={{ color: '#991B1B' }}>Danger zone</b>
                    <p>Deactivate account and revoke all active tokens.</p>
                  </div>
                  <button
                    type="button"
                    className="kv-out dng"
                    style={{ height: 34, fontSize: 12.5 }}
                    onClick={() => {
                      setDeleteConfirmEmail('');
                      setDeleteModalOpen(true);
                    }}
                  >
                    Deactivate
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: TEAM */}
        {activeTab === 'team' && (
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="kavach-grid-3" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
              <div className="kv-sc">
                <small><i style={{ background: '#4F46E5' }} />Active members</small>
                <b>{teamData?.used_seats ?? 0}</b>
              </div>
              <div className="kv-sc">
                <small><i style={{ background: '#B45309' }} />Pending invitations</small>
                <b>{teamData?.pending_invites_count ?? 0}</b>
              </div>
              <div className="kv-sc">
                <small><i style={{ background: '#16A34A' }} />Seat allocation</small>
                <b>{teamData ? `${teamData.used_seats} of ${teamData.total_seats}` : '—'}</b>
              </div>
            </div>

            <form
              onSubmit={handleInviteTeammate}
              className="kavach-stack-lg" style={{
                display: 'grid',
                gridTemplateColumns: '1fr 160px auto',
                gap: 10,
                alignItems: 'center',
                padding: 16,
                background: '#F9FAFB',
                borderRadius: 12,
                border: '1px solid #E5E7EB',
              }}
            >
              <input
                type="email"
                className="kv-in"
                placeholder="teammate@company.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
              <KvSelect
                value={inviteRole}
                onChange={setInviteRole}
                ariaLabel="Invite role"
                options={[
                  { value: 'member', label: 'Member' },
                  { value: 'admin', label: 'Admin' },
                  { value: 'viewer', label: 'Viewer' },
                ]}
              />
              <button type="submit" disabled={inviting} className="kv-cta">
                <UserPlus size={14} /> {inviting ? 'Inviting…' : 'Send invite'}
              </button>
            </form>

            <div className="kv-card" style={{ boxShadow: 'none', overflow: 'hidden' }}>
              {(teamData?.members || []).length === 0 ? (
                <div style={{ padding: 32, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
                  No team members found in database.
                </div>
              ) : (
                <div className="kavach-table-responsive">
                  <table className="kv-rt2">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Activity</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(teamData?.members || []).map((m) => (
                      <tr key={m.id}>
                        <td>
                          <b>{m.name}</b>
                          <div style={{ fontSize: 12, color: '#6B7280' }}>{m.email}</div>
                        </td>
                        <td><span className="kv-chip">{m.role}</span></td>
                        <td>
                          <span className={`kv-pill ${m.status === 'Active' ? 'ok' : 'wa'}`}>{m.status}</span>
                        </td>
                        <td style={{ color: '#6B7280' }}>{m.last_active}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {m.status === 'Pending' ? (
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              {m.invite_url && (
                                <button
                                  type="button"
                                  className="kv-out"
                                  style={{ height: 28, padding: '0 10px', fontSize: 12 }}
                                  onClick={() => {
                                    const link = `${window.location.origin}${m.invite_url}`;
                                    navigator.clipboard?.writeText(link);
                                    toast.success('Copied invitation link.');
                                  }}
                                >
                                  Copy link
                                </button>
                              )}
                              {m.can_revoke && (
                                <button
                                  type="button"
                                  className="kv-out dng"
                                  style={{ height: 28, padding: '0 10px', fontSize: 12 }}
                                  onClick={() => handleRevokeInvite(m.id, m.email)}
                                >
                                  Revoke
                                </button>
                              )}
                            </div>
                          ) : (
                            <span style={{ fontSize: 12, color: '#6B7280' }}>Owner / Active</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: BILLING & PLAN */}
        {activeTab === 'billing' && (
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 18 }}>
            {overview?.payment_gateway && !overview.payment_gateway.configured && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '12px 16px',
                  borderRadius: 10,
                  background: '#FFFBEB',
                  border: '1px solid #FDE68A',
                  color: '#92400E',
                  fontSize: 13,
                }}
              >
                <AlertTriangle size={16} />
                <span>
                  <b>Payment processor NOT CONFIGURED:</b> {overview.payment_gateway.message}
                </span>
              </div>
            )}

            <div className="kavach-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
              <section className="kv-card" style={{ boxShadow: 'none' }}>
                <div className="kv-cardh">
                  <div>
                    <b>Subscription plan</b>
                    <p>Authoritative billing state stored in Kavach database.</p>
                  </div>
                  <span className={`kv-pill ${overview?.status === 'Active' ? 'ok' : overview?.status === 'Cancelled' ? 'er' : 'mu'}`}>
                    {overview?.status || 'Trial'}
                  </span>
                </div>
                <div className="kv-kv">
                  <span>Current tier</span>
                  <b>{overview ? `${overview.plan_tier} Plan (${overview.billing_cycle || 'monthly'})` : '—'}</b>
                </div>
                <div className="kv-kv">
                  <span>Remaining balance</span>
                  <b>{overview ? `${overview.remaining_credits} of ${overview.total_credits} credits` : '—'}</b>
                </div>
                <div className="kv-kv">
                  <span>Cycle resets in</span>
                  <b>{overview ? `${overview.days_until_reset} days` : '—'}</b>
                </div>
                <div style={{ padding: 16, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <Link href="/pricing" className="kv-cta">Change plan</Link>
                  <Link href="/settings/billing" className="kv-out">Cards &amp; billing profile</Link>
                  {overview?.status === 'Cancelled' && (
                    <button type="button" className="kv-out" onClick={handleResumeSubscription}>
                      Resume renewal
                    </button>
                  )}
                  {overview?.plan_tier && overview.plan_tier !== 'Free' && overview.status !== 'Cancelled' && (
                    <button type="button" className="kv-out dng" onClick={handleCancelSubscription}>
                      Cancel subscription
                    </button>
                  )}
                  {overview?.plan_tier && overview.plan_tier !== 'Free' && (
                    <button type="button" className="kv-out" onClick={handleDowngradeToFree}>
                      Downgrade to Free
                    </button>
                  )}
                </div>
              </section>

              <section className="kv-card" style={{ boxShadow: 'none' }}>
                <div className="kv-cardh">
                  <div>
                    <b>Payment method</b>
                    <p>Luhn-verified billing card metadata.</p>
                  </div>
                  <button
                    type="button"
                    className="kv-out"
                    style={{ height: 34, fontSize: 12.5 }}
                    onClick={() => {
                      setCardName(overview?.billing_name || fullName || '');
                      setCardEmail(overview?.billing_email || user?.email || '');
                      setCardModalOpen(true);
                    }}
                  >
                    {overview?.has_payment_method ? 'Update card' : 'Add card'}
                  </button>
                </div>
                {overview?.has_payment_method && overview?.payment_method ? (
                  <>
                    <div className="kv-kv">
                      <span>Card on file</span>
                      <b>
                        <CreditCard size={14} style={{ display: 'inline', marginRight: 6, verticalAlign: 'text-bottom' }} />
                        {overview.payment_method.brand} ···· {overview.payment_method.last4}
                      </b>
                    </div>
                    <div className="kv-kv">
                      <span>Expiration</span>
                      <b>{overview.payment_method.exp}</b>
                    </div>
                    <div className="kv-kv">
                      <span>Billing contact</span>
                      <b>{overview.billing_email || user?.email}</b>
                    </div>
                    <div style={{ padding: 16 }}>
                      <button type="button" className="kv-out dng" style={{ height: 34, fontSize: 12.5 }} onClick={handleRemoveCard}>
                        <Trash2 size={13} /> Remove saved card
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={{ padding: 28, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
                    No payment card stored yet. Click <b>Add card</b> to validate and save a billing method.
                  </div>
                )}
              </section>
            </div>

            <section className="kv-card" style={{ boxShadow: 'none', overflow: 'hidden' }}>
              <div className="kv-cardh">
                <b>Invoices</b>
                {invoices.length > 0 && (
                  <button
                    type="button"
                    className="kv-out"
                    style={{ height: 34, fontSize: 12.5 }}
                    onClick={() => downloadInvoiceBinary('/api/v1/billing/invoices/download-all', 'kavach_invoices.zip')}
                  >
                    <Download size={13} /> Download all (ZIP)
                  </button>
                )}
              </div>
              {invoices.length === 0 ? (
                <div style={{ padding: 32, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
                  No billing invoices generated yet. Invoices appear here once a paid subscription transaction completes.
                </div>
              ) : (
                <div className="kavach-table-responsive">
                  <table className="kv-rt2">
                  <thead>
                    <tr>
                      <th>Invoice #</th>
                      <th>Date</th>
                      <th>Description</th>
                      <th>Status</th>
                      <th>Amount</th>
                      <th style={{ textAlign: 'right' }}>PDF</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td><span className="kv-mono">{inv.invoice_number}</span></td>
                        <td style={{ color: '#6B7280' }}>{inv.date}</td>
                        <td>{inv.description}</td>
                        <td><span className="kv-pill ok">{inv.status}</span></td>
                        <td><b>{inv.amount}</b></td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="kv-out"
                            style={{ height: 32, padding: '0 10px' }}
                            onClick={() => downloadInvoiceBinary(inv.pdf_url, `${inv.invoice_number}.pdf`)}
                          >
                            <Download size={12} /> PDF
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 4: USAGE & CREDITS */}
        {activeTab === 'usage' && (
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="kavach-grid-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
              <div className="kv-sc">
                <small><i style={{ background: '#4F46E5' }} />Credits remaining</small>
                <b>{overview?.remaining_credits ?? 0}</b>
              </div>
              <div className="kv-sc">
                <small><i style={{ background: '#B45309' }} />Consumed this cycle</small>
                <b>{overview?.consumed_credits ?? 0}</b>
              </div>
              <div className="kv-sc">
                <small><i style={{ background: '#16A34A' }} />Scans executed</small>
                <b>{overview?.total_scans_count ?? 0}</b>
              </div>
              <div className="kv-sc">
                <small><i style={{ background: '#B91C1C' }} />Open DB findings</small>
                <b>{overview?.open_findings_count ?? 0}</b>
              </div>
            </div>

            <section className="kv-card" style={{ boxShadow: 'none', padding: 20 }}>
              <b style={{ fontSize: 15, display: 'block', marginBottom: 14 }}>Credit usage by scanner product</b>
              {productUsageItems.map((item) => {
                const pct = item.value > 0 ? Math.max(6, Math.round((item.value / maxProdVal) * 100)) : 0;
                return (
                  <div key={item.key} className="kv-br" style={{ gridTemplateColumns: '165px 1fr 44px' }}>
                    <span>{item.label}</span>
                    <u><i style={{ width: `${pct}%`, background: item.color }} /></u>
                    <b>{item.value}</b>
                  </div>
                );
              })}
            </section>

            <section className="kv-card" style={{ boxShadow: 'none', overflow: 'hidden' }}>
              <div className="kv-cardh">
                <b>Credit transaction ledger</b>
                <KvSelect
                  value={txFilter}
                  onChange={setTxFilter}
                  ariaLabel="Filter ledger activity"
                  height={36}
                  minWidth={170}
                  options={[
                    { value: 'all', label: 'All activity' },
                    { value: 'supply_chain', label: 'Supply Chain' },
                    { value: 'code', label: 'Code scans' },
                    { value: 'secret', label: 'Secret scans' },
                    { value: 'depend', label: 'Dependencies' },
                    { value: 'container', label: 'Container scans' },
                    { value: 'cloud', label: 'Cloud scans' },
                    { value: 'iac', label: 'IaC scans' },
                    { value: 'api_security', label: 'API Security' },
                    { value: 'mcp_security', label: 'MCP Security' },
                    { value: 'monthly', label: 'Plan grants' },
                  ]}
                />
              </div>
              {filteredTx.length === 0 ? (
                <div style={{ padding: 32, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
                  No credit transactions recorded yet. Credit debits appear automatically when scans run.
                </div>
              ) : (
                <div className="kavach-table-responsive">
                  <table className="kv-rt2">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Activity</th>
                      <th>Repository</th>
                      <th style={{ textAlign: 'right' }}>Credits</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTx.map((tx) => (
                      <tr key={tx.id}>
                        <td style={{ color: '#6B7280' }}>{tx.date}</td>
                        <td><b>{tx.activity}</b></td>
                        <td><span className="kv-mono">{tx.target_repo || '—'}</span></td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: tx.amount > 0 ? '#16A34A' : '#111827' }}>
                          {tx.amount > 0 ? `+${tx.amount}` : tx.amount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </section>
          </div>
        )}
      </section>

      {/* Change Password Modal */}
      {pwModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,24,39,.45)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="kv-card" style={{ width: '100%', maxWidth: 440, padding: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <b style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}><KeyRound size={16} /> Change password</b>
              <button type="button" className="kv-ib" onClick={() => setPwModalOpen(false)}><X size={15} /></button>
            </div>
            <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Current password</label>
                <input type="password" className="kv-in" placeholder="Leave blank only for initial OAuth set" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>New password (min 8 chars)</label>
                <input type="password" required minLength={8} className="kv-in" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Confirm new password</label>
                <input type="password" required minLength={8} className="kv-in" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 6 }}>
                <button type="button" className="kv-out" onClick={() => setPwModalOpen(false)}>Cancel</button>
                <button type="submit" disabled={savingPw} className="kv-cta">{savingPw ? 'Updating…' : 'Update password'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Active Sessions Modal */}
      {sessionsModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,24,39,.45)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="kv-card" style={{ width: '100%', maxWidth: 560, padding: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <b style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}><Laptop size={16} /> Active sessions</b>
              <button type="button" className="kv-ib" onClick={() => setSessionsModalOpen(false)}><X size={15} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 340, overflowY: 'auto' }}>
              {sessions.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>No active sessions recorded.</div>
              ) : (
                sessions.map((s) => (
                  <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 12, border: '1px solid #E5E7EB', borderRadius: 10 }}>
                    <div>
                      <b style={{ fontSize: 13.5 }}>{s.client_name}</b>
                      <div style={{ fontSize: 12, color: '#6B7280' }}>{s.ip_address} · {s.location}</div>
                    </div>
                    {s.is_current ? (
                      <span className="kv-pill ok">Current</span>
                    ) : (
                      <button
                        type="button"
                        className="kv-out dng"
                        style={{ height: 32, padding: '0 10px' }}
                        disabled={revokingSessionId === s.id}
                        onClick={() => handleRevokeSession(s.id)}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14 }}>
              <button type="button" className="kv-out dng" onClick={handleRevokeAllOtherSessions}>Revoke all other sessions</button>
              <button type="button" className="kv-out" onClick={() => setSessionsModalOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* 2FA Setup Modal */}
      {mfaModalOpen && mfaSetup && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,24,39,.45)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="kv-card" style={{ width: '100%', maxWidth: 460, padding: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <b style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}><ShieldCheck size={16} /> Enable authenticator 2FA</b>
              <button type="button" className="kv-ib" onClick={() => setMfaModalOpen(false)}><X size={15} /></button>
            </div>
            <form onSubmit={handleVerifyMfa} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ padding: 12, background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: 10, fontSize: 12.5 }}>
                Add this Base32 key to your authenticator app:
                <div className="kv-mono" style={{ marginTop: 6, fontWeight: 700, fontSize: 13 }}>{mfaSetup.secret}</div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>6-digit verification code</label>
                <input type="text" required className="kv-in" placeholder="Enter 6-digit code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="kv-out" onClick={() => setMfaModalOpen(false)}>Cancel</button>
                <button type="submit" disabled={verifyingMfa} className="kv-cta">{verifyingMfa ? 'Verifying…' : 'Verify & enable'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add/Update Payment Card Modal */}
      {cardModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,24,39,.45)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="kv-card" style={{ width: '100%', maxWidth: 460, padding: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <b style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}><CreditCard size={16} /> Payment card ({detectBrand(cardNumber)})</b>
              <button type="button" className="kv-ib" onClick={() => setCardModalOpen(false)}><X size={15} /></button>
            </div>
            <form onSubmit={handleSaveCard} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Card number</label>
                <input
                  type="text"
                  required
                  className="kv-in"
                  style={{ fontFamily: 'monospace' }}
                  placeholder="1234 5678 9012 3456"
                  value={cardNumber}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 19);
                    setCardNumber(digits.replace(/(\d{4})(?=\d)/g, '$1 '));
                  }}
                />
              </div>
              <div className="kavach-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Expiry (MM/YY)</label>
                  <input
                    type="text"
                    required
                    maxLength={5}
                    className="kv-in"
                    style={{ fontFamily: 'monospace' }}
                    placeholder="MM/YY"
                    value={cardExp}
                    onChange={(e) => {
                      const d = e.target.value.replace(/\D/g, '').slice(0, 4);
                      setCardExp(d.length <= 2 ? d : `${d.slice(0, 2)}/${d.slice(2)}`);
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>CVC</label>
                  <input
                    type="password"
                    required
                    className="kv-in"
                    style={{ fontFamily: 'monospace' }}
                    maxLength={4}
                    value={cardCvc}
                    onChange={(e) => setCardCvc(e.target.value.replace(/\D/g, ''))}
                  />
                </div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Cardholder name</label>
                <input type="text" required className="kv-in" value={cardName} onChange={(e) => setCardName(e.target.value)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Billing email</label>
                <input type="email" required className="kv-in" value={cardEmail} onChange={(e) => setCardEmail(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
                <button type="button" className="kv-out" onClick={() => setCardModalOpen(false)}>Cancel</button>
                <button type="submit" disabled={savingCard} className="kv-cta">{savingCard ? 'Validating…' : 'Verify & save card'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Deactivate Account Modal */}
      {deleteModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,24,39,.45)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="kv-card" style={{ width: '100%', maxWidth: 440, padding: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <b style={{ fontSize: 16, color: '#991B1B' }}>Deactivate account</b>
              <button type="button" className="kv-ib" onClick={() => setDeleteModalOpen(false)}><X size={15} /></button>
            </div>
            <form onSubmit={handleDeleteAccount} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: '#4B5563' }}>
                Type your account email <b>{user?.email}</b> to deactivate this account and revoke all active sessions.
              </p>
              <input type="email" required className="kv-in" value={deleteConfirmEmail} onChange={(e) => setDeleteConfirmEmail(e.target.value)} />
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="kv-out" onClick={() => setDeleteModalOpen(false)}>Cancel</button>
                <button type="submit" disabled={deletingAcct} className="kv-out dng">{deletingAcct ? 'Deactivating…' : 'Confirm deactivation'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {loading && !overview && (
        <div style={{ fontSize: 12.5, color: '#6B7280' }}>Refreshing live PostgreSQL settings…</div>
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="kv-page">Loading settings…</div>}>
      <SettingsContent />
    </Suspense>
  );
}
