'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Power,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Unlock,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/lib/toast';

export default function AccessControlPage() {
  const [summary, setSummary] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [me, setMe] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'SUPERADMIN' | 'STANDARD'>('ALL');
  const [error, setError] = useState<string | null>(null);

  // Confirm Dialog state (replaces window.confirm)
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    severity: 'critical' | 'warning' | 'info';
    user?: any;
    payload?: { is_active?: boolean; is_superuser?: boolean; unlock?: boolean; revoke_sessions?: boolean };
  }>({ open: false, title: '', description: '', severity: 'warning' });

  // Provision User Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newSuperuser, setNewSuperuser] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, profile] = await Promise.all([
        api.superadmin.getAccessUsers(),
        api.auth.me().catch(() => null),
      ]);
      setSummary(res?.summary || null);
      setUsers(res?.users || []);
      setMe(profile);
    } catch (err: any) {
      setError(err?.message || 'Failed to load user identities.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const executeUserAction = async () => {
    const { user, payload } = confirmState;
    if (!user || !payload) return;
    setBusyId(user.id);
    try {
      await api.superadmin.updateAccessUser(user.id, payload);
      toast.success(`Updated governance settings for ${user.email}`);
      setConfirmState((s) => ({ ...s, open: false }));
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update user identity.');
    } finally {
      setBusyId(null);
    }
  };

  const handleProvisionUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await api.superadmin.createAccessUser({
        email: newEmail.trim(),
        name: newName.trim(),
        password: newPassword,
        is_superuser: newSuperuser,
        is_active: true,
      });
      toast.success(`Provisioned user identity ${newEmail.trim()}`);
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      setNewSuperuser(false);
      setCreateOpen(false);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to provision user.');
    } finally {
      setCreating(false);
    }
  };

  const filtered = users.filter((u) => {
    if (roleFilter === 'SUPERADMIN' && !u.is_superuser) return false;
    if (roleFilter === 'STANDARD' && u.is_superuser) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.email?.toLowerCase().includes(q) ||
      u.name?.toLowerCase().includes(q) ||
      u.role?.toLowerCase().includes(q)
    );
  });

  return (
    <SuperAdminShell
      title="Users & Role Governance"
      subtitle="Provision identities, manage SuperAdmin authority, unlock accounts, and terminate active JWT sessions"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" /> Provision User
          </button>
        </div>
      }
    >
      <div className="space-y-6 animate-fadeIn">
        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs">{error}</div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 kv-tabular">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="text-xs text-slate-500 flex items-center justify-between">
              <span>Total Users</span>
              <Users className="w-4 h-4 text-slate-400" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{summary?.total_users ?? '—'}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="text-xs text-slate-500 flex items-center justify-between">
              <span>Founder SuperAdmins</span>
              <KeyRound className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-2xl font-bold text-indigo-700 mt-1">{summary?.superusers ?? '—'}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="text-xs text-slate-500 flex items-center justify-between">
              <span>Active Identities</span>
              <UserCheck className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-emerald-700 mt-1">{summary?.active_users ?? '—'}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="text-xs text-slate-500 flex items-center justify-between">
              <span>Locked Accounts</span>
              <ShieldAlert className="w-4 h-4 text-rose-600" />
            </div>
            <div className="text-2xl font-bold text-rose-700 mt-1">{summary?.locked_users ?? '—'}</div>
          </div>
        </div>

        {/* Users Table */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search users by name or email..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 min-h-[36px]"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(['ALL', 'SUPERADMIN', 'STANDARD'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    roleFilter === r ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {r === 'ALL' ? 'All Roles' : r === 'SUPERADMIN' ? 'SuperAdmins' : 'Standard Users'}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-400">Loading persisted users from database...</div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">No user accounts match current filter.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-5 py-3">User Identity</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">State</th>
                    <th className="px-4 py-3">Sessions / MFA</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-5 py-3 text-right">Governance Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((u) => {
                    const isSelf = me?.id && String(me.id) === String(u.id);
                    const busy = busyId === u.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-slate-900 flex items-center gap-2">
                            <span>{u.name}</span>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[9.5px]">
                                YOU
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">{u.email}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                              u.is_superuser
                                ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {u.is_superuser ? 'SUPERADMIN' : 'STANDARD USER'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                                u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {u.is_active ? 'ACTIVE' : 'DISABLED'}
                            </span>
                            {u.is_locked && (
                              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-mono text-[10px] font-bold">
                                LOCKED ({u.failed_login_attempts})
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-600">
                          {u.active_sessions_count ?? 0} sessions · {u.mfa_enabled ? 'MFA' : 'No MFA'}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-500 whitespace-nowrap">
                          {u.created_at ? new Date(u.created_at).toLocaleDateString() : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  setConfirmState({
                                    open: true,
                                    title: u.is_superuser ? 'Revoke SuperAdmin Role' : 'Grant SuperAdmin Role',
                                    description: `${u.is_superuser ? 'Revoke' : 'Grant'} platform-wide Founder SuperAdmin authority for ${u.email}?`,
                                    severity: 'warning',
                                    user: u,
                                    payload: { is_superuser: !u.is_superuser },
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                              >
                                <Shield className="w-3 h-3" /> {u.is_superuser ? 'Demote' : 'Make Admin'}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  setConfirmState({
                                    open: true,
                                    title: u.is_active ? 'Disable Account' : 'Enable Account',
                                    description: `${u.is_active ? 'Deactivate login and terminate active sessions' : 'Restore login access'} for ${u.email}?`,
                                    severity: u.is_active ? 'critical' : 'info',
                                    user: u,
                                    payload: { is_active: !u.is_active },
                                  })
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border ${
                                  u.is_active
                                    ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                }`}
                              >
                                <Power className="w-3 h-3" /> {u.is_active ? 'Disable' : 'Enable'}
                              </button>
                            </>
                          )}
                          {u.is_locked && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                setConfirmState({
                                  open: true,
                                  title: 'Unlock Account',
                                  description: `Reset failed login counter and unlock ${u.email}?`,
                                  severity: 'warning',
                                  user: u,
                                  payload: { unlock: true },
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-amber-200 bg-amber-50 text-amber-800"
                            >
                              <Unlock className="w-3 h-3" /> Unlock
                            </button>
                          )}
                          {(u.active_sessions_count ?? 0) > 0 && !isSelf && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                setConfirmState({
                                  open: true,
                                  title: 'Revoke Active Sessions',
                                  description: `Terminate ${u.active_sessions_count} active session(s) for ${u.email}?`,
                                  severity: 'warning',
                                  user: u,
                                  payload: { revoke_sessions: true },
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            >
                              <LogOut className="w-3 h-3" /> Kick Sessions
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

      {/* Confirm Governance Modal */}
      <ConfirmDialog
        isOpen={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        severity={confirmState.severity}
        confirmLabel="Confirm Update"
        onConfirm={executeUserAction}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
      />

      {/* Provision Identity Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Provision Platform Identity</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleProvisionUser} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Security Engineer"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address *</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="engineer@company.com"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Password (min 8 chars) *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                />
              </div>
              <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newSuperuser}
                  onChange={(e) => setNewSuperuser(e.target.checked)}
                  className="w-4 h-4 min-h-0 rounded"
                />
                <div>
                  <div className="text-xs font-semibold text-slate-900">Grant Founder SuperAdmin Privileges</div>
                  <div className="text-[11px] text-slate-500">Full cross-tenant access to Control Center</div>
                </div>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg bg-white hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                >
                  {creating ? 'Provisioning...' : 'Provision User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </SuperAdminShell>
  );
}
