'use client';

/**
 * Kavach Enterprise Sidebar Navigation
 * Matches Image 3 specification:
 * - 14 clean vertical items (10 Product + 4 Governance & Config)
 * - Single-plane styling (#FFFFFF / #FAFAFA)
 * - Active pill (#F1F5F9, #0F172A bold)
 * - Zero nested accordion clutter
 */

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home,
  Code2,
  Key,
  Layers,
  Box,
  Cloud,
  FileCode2,
  Network,
  Link2,
  ShieldCheck,
  Boxes,
  CheckSquare,
  FileText,
  Settings,
  Cpu,
  X,
} from 'lucide-react';
import { KavachLogo, KavachMark } from '@/components/common/KavachLogo';

interface NavItem {
  id: string;
  label: string;
  shortLabel?: string;
  href: string;
  icon: React.ComponentType<{ size?: number; color?: string; style?: React.CSSProperties }>;
  exact?: boolean;
  matchPrefixes?: string[];
}

const HOME_NAV_ITEM: NavItem = {
  id: 'home',
  label: 'Home',
  shortLabel: 'Home',
  href: '/home',
  icon: Home,
  exact: true,
  matchPrefixes: ['/home', '/dashboard'],
};

const SECURITY_NAV_ITEMS: NavItem[] = [
  {
    id: 'code-security',
    label: 'Code Security',
    shortLabel: 'Code',
    href: '/code',
    icon: Code2,
    matchPrefixes: ['/code', '/code-security', '/code/sast'],
  },
  {
    id: 'secrets',
    label: 'Secrets',
    shortLabel: 'Secrets',
    href: '/code/secrets',
    icon: Key,
    matchPrefixes: ['/code/secrets', '/secrets'],
  },
  {
    id: 'dependencies',
    label: 'Dependencies',
    shortLabel: 'Deps',
    href: '/code/dependencies',
    icon: Layers,
    matchPrefixes: ['/code/dependencies', '/dependencies'],
  },
  {
    id: 'container',
    label: 'Container',
    shortLabel: 'Container',
    href: '/container-security',
    icon: Box,
    matchPrefixes: ['/container-security', '/code/container'],
  },
  {
    id: 'cloud',
    label: 'Cloud',
    shortLabel: 'Cloud',
    href: '/cloud',
    icon: Cloud,
    matchPrefixes: ['/cloud'],
  },
  {
    id: 'iac',
    label: 'IaC',
    shortLabel: 'IaC',
    href: '/iac',
    icon: FileCode2,
    matchPrefixes: ['/iac', '/code/iac'],
  },
  {
    id: 'api-security',
    label: 'API Security',
    shortLabel: 'APIs',
    href: '/api-security',
    icon: Network,
    matchPrefixes: ['/api-security'],
  },
  {
    id: 'mcp-security',
    label: 'MCP Security',
    shortLabel: 'MCP',
    href: '/settings/mcp',
    icon: Cpu,
    matchPrefixes: ['/settings/mcp', '/mcp-security', '/code/ai-security'],
  },
  {
    id: 'supply-chain',
    label: 'Supply Chain',
    shortLabel: 'Supply',
    href: '/code/supply-chain',
    icon: Link2,
    matchPrefixes: ['/code/supply-chain', '/supply-chain'],
  },
  {
    id: 'compliance',
    label: 'Compliance',
    shortLabel: 'Audit',
    href: '/governance',
    icon: ShieldCheck,
    matchPrefixes: ['/compliance', '/governance'],
  },
];

const WORKSPACE_NAV_ITEMS: NavItem[] = [
  {
    id: 'integrations',
    label: 'Integrations',
    shortLabel: 'Connect',
    href: '/integrations',
    icon: Boxes,
    matchPrefixes: ['/integrations'],
  },
  {
    id: 'policies',
    label: 'Policies',
    shortLabel: 'Rules',
    href: '/policies',
    icon: CheckSquare,
    matchPrefixes: ['/policies', '/code/policies'],
  },
  {
    id: 'reports',
    label: 'Reports',
    shortLabel: 'Reports',
    href: '/reports',
    icon: FileText,
    matchPrefixes: ['/reports'],
  },
  {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    href: '/settings',
    icon: Settings,
    matchPrefixes: ['/settings'],
  },
];

interface SidebarProps {
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const SecuLayerLogo: React.FC<{ size?: number; color?: string }> = ({ size = 26 }) => (
  <KavachLogo size={size} />
);

export const ThingHexLogo: React.FC<{ size?: number; color?: string }> = ({ size = 26 }) => (
  <KavachMark size={size} />
);

export const Sidebar: React.FC<SidebarProps> = ({
  isCollapsed = false,
  onToggleCollapse,
  isMobileOpen = false,
  onCloseMobile,
}) => {
  const pathname = usePathname() || '';

  useEffect(() => {
    if (!isMobileOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onCloseMobile) {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isMobileOpen, onCloseMobile]);

  const isItemActive = (item: NavItem) => {
    if (item.id === 'code-security') {
      // Don't mark Code Security active if we are on secrets, dependencies, or supply-chain
      if (
        pathname.startsWith('/code/secrets') ||
        pathname.startsWith('/code/dependencies') ||
        pathname.startsWith('/code/supply-chain') ||
        pathname.startsWith('/code/iac')
      ) {
        return false;
      }
      return pathname === '/code' || pathname.startsWith('/code/');
    }

    if (item.id === 'settings' && pathname.startsWith('/settings/mcp')) {
      return false;
    }

    if (item.exact) {
      if (pathname === item.href) return true;
      if (item.matchPrefixes?.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
        return true;
      }
      return false;
    }

    if (pathname === item.href || pathname.startsWith(item.href + '/')) return true;
    if (item.matchPrefixes?.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
      return true;
    }
    return false;
  };

  const renderNavList = (isMobileDrawer: boolean = false) => {
    const collapsed = isCollapsed && !isMobileDrawer;

    const renderItem = (item: NavItem) => {
      const active = isItemActive(item);
      const Icon = item.icon;

      return (
        <Link
          key={item.id}
          href={item.href}
          prefetch={true}
          onClick={() => {
            if (isMobileDrawer && onCloseMobile) onCloseMobile();
          }}
          title={collapsed ? item.label : undefined}
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'flex-start',
            gap: '10px',
            minHeight: isMobileDrawer ? '44px' : '32px',
            flexShrink: 0,
            padding: collapsed ? '0' : (isMobileDrawer ? '0 12px' : '0 10px'),
            borderRadius: '8px',
            backgroundColor: active ? '#EEF0FF' : 'transparent',
            color: active ? '#3F35C9' : '#374151',
            fontWeight: active ? 600 : 500,
            fontSize: '13px',
            textDecoration: 'none',
            transition: 'background-color 140ms ease, color 140ms ease',
            margin: '0',
          }}
          onMouseEnter={(e) => {
            if (!active) {
              e.currentTarget.style.backgroundColor = '#F5F6FA';
              e.currentTarget.style.color = '#111827';
            }
          }}
          onMouseLeave={(e) => {
            if (!active) {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = '#374151';
            }
          }}
        >
          <Icon
            size={16}
            color={active ? '#4F46E5' : '#6B7280'}
            style={{ flexShrink: 0 }}
          />
          {!collapsed && (
            <span
              style={{
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                letterSpacing: '-0.01em',
              }}
            >
              {item.label}
            </span>
          )}
        </Link>
      );
    };

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
        {/* Home */}
        {renderItem(HOME_NAV_ITEM)}

        {/* SECURITY Section */}
        <div
          style={{
            fontSize: '10.5px',
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: '#8A90A5',
            padding: '10px 10px 3px',
          }}
        >
          SECURITY
        </div>
        {SECURITY_NAV_ITEMS.map(renderItem)}

        {/* WORKSPACE Section */}
        <div
          style={{
            fontSize: '10.5px',
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: '#8A90A5',
            padding: '10px 10px 3px',
          }}
        >
          WORKSPACE
        </div>
        {WORKSPACE_NAV_ITEMS.map(renderItem)}
      </div>
    );
  };

  const renderCompactRailItem = (item: NavItem) => {
    const active = isItemActive(item);
    const Icon = item.icon;

    return (
      <Link
        key={item.id}
        href={item.href}
        prefetch={true}
        title={item.label}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '3px',
          width: '44px',
          height: '44px',
          margin: '2px auto',
          borderRadius: '10px',
          backgroundColor: active ? '#EEF0FD' : 'transparent',
          color: active ? '#4F46E5' : '#64748B',
          textDecoration: 'none',
          transition: 'all 140ms ease',
          boxSizing: 'border-box',
          flexShrink: 0,
        }}
        onMouseEnter={(e) => {
          if (!active) {
            e.currentTarget.style.backgroundColor = '#F1F5F9';
            e.currentTarget.style.color = '#0F172A';
          }
        }}
        onMouseLeave={(e) => {
          if (!active) {
            e.currentTarget.style.backgroundColor = 'transparent';
            e.currentTarget.style.color = '#64748B';
          }
        }}
      >
        <Icon
          size={18}
          color={active ? '#4F46E5' : '#64748B'}
          style={{ flexShrink: 0 }}
        />
        <span
          style={{
            fontSize: '9.5px',
            fontWeight: active ? 600 : 500,
            lineHeight: 1,
            letterSpacing: '-0.01em',
            whiteSpace: 'nowrap',
            color: active ? '#4F46E5' : '#64748B',
          }}
        >
          {item.shortLabel || item.label}
        </span>
      </Link>
    );
  };

  const PRIMARY_RAIL_ITEMS: NavItem[] = [
    HOME_NAV_ITEM,
    ...SECURITY_NAV_ITEMS,
  ];

  return (
    <>
      {/* ── DESKTOP SIDEBAR (236px expanded / 64px collapsed) matching Kavach Redesign ── */}
      <aside
        aria-label="Kavach Enterprise Navigation"
        className="kavach-desktop-sidebar"
        style={{
          width: isCollapsed ? '64px' : '236px',
          minWidth: isCollapsed ? '64px' : '236px',
          maxWidth: isCollapsed ? '64px' : '236px',
          height: '100dvh',
          backgroundColor: '#FFFFFF',
          borderRight: '1px solid #E5E7EB',
          display: 'flex',
          flexDirection: 'column',
          position: 'sticky',
          top: 0,
          zIndex: 40,
          boxSizing: 'border-box',
          transition: 'width 180ms ease, min-width 180ms ease',
        }}
      >
        {/* Brand Header + Collapse Button */}
        <div
          style={{
            height: '48px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: isCollapsed ? 'center' : 'space-between',
            padding: isCollapsed ? '0 8px' : '0 12px 0 16px',
            borderBottom: '1px solid #E5E7EB',
            boxSizing: 'border-box',
            flexShrink: 0,
          }}
        >
          <Link
            href="/home"
            prefetch={false}
            title="Kavach Platform"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              textDecoration: 'none',
            }}
          >
            {isCollapsed ? <KavachMark size={24} /> : <KavachLogo size={23} textSize={16.5} />}
          </Link>
          {!isCollapsed && onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              style={{
                width: '28px',
                height: '28px',
                border: '1px solid #E5E7EB',
                background: '#FFFFFF',
                borderRadius: '7px',
                color: '#4B5563',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '15px',
                flexShrink: 0,
              }}
            >
              ‹
            </button>
          )}
        </div>

        {isCollapsed && onToggleCollapse && (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '6px' }}>
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              style={{
                width: '32px',
                height: '28px',
                border: '1px solid #E5E7EB',
                background: '#FFFFFF',
                borderRadius: '7px',
                color: '#4B5563',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '15px',
              }}
            >
              ›
            </button>
          </div>
        )}

        {/* Scrollable Navigation List (Home + SECURITY + WORKSPACE) */}
        <nav
          className="kv-scroll"
          style={{
            flexGrow: 1,
            overflowY: 'auto',
            overflowX: 'hidden',
            padding: isCollapsed ? '8px 6px' : '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '1px',
          }}
        >
          {isCollapsed
            ? [
              ...PRIMARY_RAIL_ITEMS,
              ...WORKSPACE_NAV_ITEMS,
            ].map(renderCompactRailItem)
            : renderNavList(false)}
        </nav>
      </aside>

      {/* ── MOBILE DRAWER ── */}
      {isMobileOpen && (
        <div
          className="kavach-mobile-drawer-root"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100,
            display: 'flex',
          }}
        >
          {/* Backdrop */}
          <div
            onClick={onCloseMobile}
            aria-hidden="true"
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.4)',
              backdropFilter: 'blur(2px)',
            }}
          />

          {/* Drawer Body */}
          <div
            style={{
              position: 'relative',
              width: '280px',
              maxWidth: '85vw',
              height: '100dvh',
              backgroundColor: '#FFFFFF',
              display: 'flex',
              flexDirection: 'column',
              zIndex: 101,
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
            }}
          >
            <div
              style={{
                height: '56px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 12px 0 16px',
                borderBottom: '1px solid #F1F5F9',
                flexShrink: 0,
              }}
            >
              <KavachLogo size={24} textSize={17} />
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="touch-target"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#475569',
                  cursor: 'pointer',
                  borderRadius: '8px',
                }}
              >
                <X size={20} />
              </button>
            </div>
            <nav
              aria-label="Mobile Navigation Links"
              style={{ flexGrow: 1, overflowY: 'auto', padding: '12px', overscrollBehavior: 'contain' }}
            >
              {renderNavList(true)}
            </nav>
          </div>
        </div>
      )}
    </>
  );
};
