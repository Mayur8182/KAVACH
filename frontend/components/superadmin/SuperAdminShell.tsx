'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BarChart3,
  Bot,
  Building2,
  ChevronDown,
  ChevronRight,
  Cpu,
  CreditCard,
  DollarSign,
  ExternalLink,
  Flag,
  Gauge,
  Globe,
  HardDrive,
  HeartPulse,
  KeyRound,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  LogOut,
  Mail,
  Menu,
  Package,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Terminal,
  Ticket,
  Timer,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { clearAuthToken, setLastAuthProvider } from '@/lib/auth/token';
import { toast } from '@/lib/toast';
import { KavachMark } from '@/components/common/KavachLogo';

const SuperAdminShellContext = React.createContext(false);

interface SuperAdminShellProps {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

export function SuperAdminShell({ children, title, subtitle, actions }: SuperAdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isInsideShell = React.useContext(SuperAdminShellContext);

  const [currentUser, setCurrentUser] = useState<any>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Global search palette state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isInsideShell) return;
    api.auth
      .me()
      .then((res: any) => {
        if (res) setCurrentUser(res);
      })
      .catch(() => { });
  }, [isInsideShell]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  // Keyboard shortcuts (`/` or Cmd+K)
  useEffect(() => {
    if (isInsideShell) return;
    const handleKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setDropdownOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isInsideShell]);

  // Click outside search dropdown
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // Debounced live DB search
  useEffect(() => {
    if (isInsideShell) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await api.superadmin.searchGlobal(trimmed, 5);
        setSearchResults(res?.results || []);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [searchQuery, isInsideShell]);

  const navSections: NavSection[] = useMemo(
    () => [
      {
        title: 'Command Center',
        items: [
          { label: 'Platform Overview', href: '/superadmin', icon: LayoutDashboard },
          { label: 'Founder Profile', href: '/superadmin/founder', icon: UserCheck },
          { label: 'Analytics & Usage', href: '/superadmin/analytics', icon: BarChart3 },
        ],
      },
      {
        title: 'Tenants & Billing',
        items: [
          { label: 'Organizations', href: '/superadmin/tenants', icon: Building2 },
          { label: 'Customers', href: '/superadmin/customers', icon: Users },
          { label: 'Subscriptions', href: '/superadmin/subscriptions', icon: CreditCard },
          { label: 'Billing & Credits', href: '/superadmin/billing', icon: DollarSign },
          { label: 'Plans', href: '/superadmin/plans', icon: Package },
          { label: 'Entitlements', href: '/superadmin/entitlements', icon: Layers },
          { label: 'Plan Assignments', href: '/superadmin/tenant-plan-assignments', icon: Sliders },
          { label: 'Quotas & Usage', href: '/superadmin/quotas', icon: Gauge },
          { label: 'Seat Limits', href: '/superadmin/seat-limits', icon: Users },
          { label: 'Trials', href: '/superadmin/trials', icon: Timer },
        ],
      },
      {
        title: 'Security & Operations',
        items: [
          { label: 'Security Ops', href: '/superadmin/security-ops', icon: ShieldAlert },
          { label: 'AI Agents & MCP', href: '/superadmin/ai-agents', icon: Bot },
          { label: 'API Security', href: '/superadmin/api-security', icon: Globe },
          { label: 'Global Scans', href: '/superadmin/scans', icon: Activity },
          { label: 'Vulnerabilities', href: '/superadmin/vulnerabilities', icon: ShieldCheck },
        ],
      },
      {
        title: 'Platform & Governance',
        items: [
          { label: 'Users & Access', href: '/superadmin/access', icon: KeyRound },
          { label: 'System & Workers', href: '/superadmin/infrastructure', icon: Server },
          { label: 'Integrations', href: '/superadmin/integrations', icon: Cpu },
          { label: 'Support Desk', href: '/superadmin/support', icon: LifeBuoy },
          { label: 'Notifications', href: '/superadmin/notifications', icon: Mail },
          { label: 'Audit & Vault', href: '/superadmin/security', icon: Shield },
          { label: 'Feature Flags', href: '/superadmin/flags', icon: Flag },
          { label: 'Break-Glass', href: '/superadmin/internal-access', icon: Lock },
        ],
      },
    ],
    []
  );

  if (isInsideShell) {
    return <>{children}</>;
  }

  const handleLogout = async () => {
    const prov = String(currentUser?.auth_provider || '').toLowerCase();
    if (prov === 'google' || prov === 'github') {
      setLastAuthProvider(prov);
    }
    try {
      await api.auth.logout();
    } catch {
      // Ignore logout call error
    }
    clearAuthToken();
    toast.success('Signed out of SuperAdmin Control Center');
    router.push('/login?logged_out=1');
  };

  const userInitial = currentUser?.name
    ? currentUser.name.charAt(0).toUpperCase()
    : currentUser?.email
      ? currentUser.email.charAt(0).toUpperCase()
      : '?';

  const SidebarNav = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
        <Link href="/superadmin" className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-xs shrink-0">
            <KavachMark size={18} />
          </div>
          <div className="min-w-0">
            <div className="text-[13.5px] font-bold text-slate-900 tracking-tight truncate">Kavach Control</div>
            <div className="text-[10px] font-mono font-semibold text-indigo-600 uppercase tracking-wider">
              Founder Plane
            </div>
          </div>
        </Link>
        {mobileMenuOpen && (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5 kv-scroll" aria-label="SuperAdmin navigation">
        {navSections.map((sec) => (
          <div key={sec.title}>
            <div className="px-2.5 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {sec.title}
            </div>
            <div className="space-y-0.5">
              {sec.items.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === '/superadmin'
                    ? pathname === '/superadmin'
                    : pathname === item.href || pathname?.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[12.5px] transition-colors ${active
                      ? 'bg-slate-900 text-white font-semibold shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium'
                      }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-indigo-300' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200 bg-slate-50/70 space-y-1.5 shrink-0">
        <Link
          href="/home"
          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:text-slate-900 transition-colors"
        >
          <span className="flex items-center gap-2">
            <Layers className="w-3.5 h-3.5 text-indigo-600" />
            <span>User Workspace</span>
          </span>
          <ExternalLink className="w-3 h-3 text-slate-400" />
        </Link>
      </div>
    </div>
  );

  return (
    <SuperAdminShellContext.Provider value={true}>
      <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A] font-sans">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-[252px] shrink-0 border-r border-slate-200 bg-white flex-col sticky top-0 h-screen">
          <SidebarNav />
        </aside>

        {/* Mobile Drawer Overlay */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={() => setMobileMenuOpen(false)} />
            <aside className="relative w-72 max-w-[85vw] bg-white h-full border-r border-slate-200 shadow-2xl z-10 flex flex-col">
              <SidebarNav />
            </aside>
          </div>
        )}

        {/* Main Shell Area */}
        <div className="flex-1 flex flex-col min-w-0 min-h-screen">
          {/* Top Header */}
          <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 md:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open menu"
                className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <Menu className="w-4 h-4" />
              </button>

              {/* Global Search */}
              <div ref={searchContainerRef} className="relative flex-1 max-w-md">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onFocus={() => setSearchOpen(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSearchOpen(true);
                    }}
                    placeholder="Search organizations, users, scans, CVEs, tickets... (/ or ⌘K)"
                    className="w-full pl-9 pr-14 py-1.5 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-slate-900 focus:outline-none transition-all min-h-[36px]"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchResults([]);
                      }}
                      className="absolute right-2.5 text-slate-400 hover:text-slate-700"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <kbd className="hidden sm:inline-block absolute right-2.5 px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-white border border-slate-200 rounded">
                      ⌘K
                    </kbd>
                  )}
                </div>

                {/* Live Search Results Popover */}
                {searchOpen && (
                  <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden max-h-[420px] overflow-y-auto">
                    {searchQuery.trim().length < 2 ? (
                      <div className="p-3.5 text-[11.5px] text-slate-500">
                        Type at least 2 characters to search across PostgreSQL organizations, users, scans, findings, and support tickets.
                      </div>
                    ) : searching ? (
                      <div className="p-4 text-[12px] text-slate-500 flex items-center gap-2">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                        <span>Querying control plane...</span>
                      </div>
                    ) : searchResults.length === 0 ? (
                      <div className="p-4 text-[12px] text-slate-500">
                        No records found matching <span className="font-mono font-semibold text-slate-800">&quot;{searchQuery}&quot;</span>.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {searchResults.map((r) => (
                          <button
                            key={`${r.type}-${r.id}`}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              router.push(r.href);
                            }}
                            className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-3 transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-semibold text-slate-900 truncate">{r.title}</div>
                              <div className="text-[11px] text-slate-500 truncate">{r.subtitle}</div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="px-1.5 py-0.5 text-[9.5px] font-mono font-semibold uppercase rounded bg-slate-100 text-slate-700">
                                {r.type}
                              </span>
                              {r.badge && (
                                <span className="px-1.5 py-0.5 text-[9.5px] font-mono font-semibold uppercase rounded bg-indigo-50 text-indigo-700">
                                  {r.badge}
                                </span>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-2.5 shrink-0">
              <Link
                href="/home"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12px] font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors"
              >
                <Layers className="w-3.5 h-3.5 text-indigo-600" />
                <span>Product Workspace</span>
              </Link>

              {/* Profile Menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setDropdownOpen((v) => !v)}
                  className="flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 transition-colors"
                >
                  <span className="w-6 h-6 rounded-md bg-slate-900 text-white text-[11px] font-bold flex items-center justify-center">
                    {userInitial}
                  </span>
                  <span className="hidden md:inline text-[12px] font-semibold text-slate-800 max-w-[140px] truncate">
                    {currentUser?.name || currentUser?.email || 'Founder Admin'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {dropdownOpen && (
                  <div className="absolute right-0 mt-1.5 w-64 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-50">
                    <div className="px-4 py-2.5 border-b border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {currentUser?.name || 'Founder SuperAdmin'}
                        </span>
                        <span className="text-[9px] uppercase tracking-wider font-mono bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded font-semibold">
                          Superuser
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 font-mono truncate mt-0.5">
                        {currentUser?.email || 'Authenticating...'}
                      </p>
                    </div>

                    <Link
                      href="/superadmin/founder"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2 px-4 py-2 text-xs text-slate-700 hover:bg-slate-50"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                      <span>Founder Profile &amp; Authority</span>
                    </Link>

                    <Link
                      href="/home"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2 px-4 py-2 text-xs text-slate-700 hover:bg-slate-50"
                    >
                      <Layers className="w-3.5 h-3.5 text-slate-400" />
                      <span>Switch to User Workspace</span>
                    </Link>

                    <Link
                      href="/superadmin/internal-access"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2 px-4 py-2 text-xs text-slate-700 hover:bg-slate-50"
                    >
                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                      <span>Break-Glass Emergency Console</span>
                    </Link>

                    <div className="border-t border-slate-100 my-1" />

                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 px-4 py-2 text-xs text-rose-600 hover:bg-rose-50 text-left font-medium"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign out of Control Center</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Optional Standardized Subheader */}
          {(title || actions) && (
            <div className="px-6 pt-6 pb-2 max-w-7xl w-full mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                {title && <h1 className="text-xl font-bold text-slate-900 tracking-tight">{title}</h1>}
                {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
              </div>
              {actions && <div className="flex items-center gap-2.5 flex-wrap">{actions}</div>}
            </div>
          )}

          {/* Unified Workspace Content */}
          <main className="flex-1 overflow-y-auto p-5 md:p-7 bg-[#F8FAFC]">
            <div className="max-w-7xl mx-auto">{children}</div>
          </main>
        </div>
      </div>
    </SuperAdminShellContext.Provider>
  );
}

export default SuperAdminShell;
