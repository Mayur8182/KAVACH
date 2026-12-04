import { resolveSafeRedirectTarget } from '@/lib/auth/token';

const POST_ONBOARDING_REDIRECT_KEY = 'kavach_post_onboarding_redirect';
const POST_ONBOARDING_CLIENT_KEY = 'kavach_post_onboarding_client';

type SearchParamsLike = {
  get(key: string): string | null;
};

export function isOAuthConsentTarget(target: string | null | undefined): boolean {
  if (!target) return false;
  return target.includes('/oauth/consent');
}

export function extractClientNameFromUrl(target: string | null | undefined): string | null {
  if (!target) return null;
  try {
    const parsed = new URL(target, 'https://kavachsecurity.me');
    const name = parsed.searchParams.get('client_name');
    return name && name.trim() ? name.trim() : null;
  } catch {
    return null;
  }
}

export function savePendingOAuthReturn(
  redirectTarget: string | null | undefined,
  clientName?: string | null
): void {
  if (typeof window === 'undefined') return;
  const safe = resolveSafeRedirectTarget(redirectTarget || null);
  if (!safe) return;
  try {
    sessionStorage.setItem(POST_ONBOARDING_REDIRECT_KEY, safe);
    const cleanedClient = clientName?.trim() || extractClientNameFromUrl(safe);
    if (cleanedClient) {
      sessionStorage.setItem(POST_ONBOARDING_CLIENT_KEY, cleanedClient);
    }
  } catch {
    // Storage unavailable
  }
}

export function readPendingOAuthReturn(searchParams?: SearchParamsLike | null): {
  redirect: string | null;
  clientName: string | null;
} {
  const paramRedirect = resolveSafeRedirectTarget(searchParams?.get('redirect') || null);
  const paramClient = searchParams?.get('client_name')?.trim() || extractClientNameFromUrl(paramRedirect);

  if (paramRedirect) {
    savePendingOAuthReturn(paramRedirect, paramClient);
    return { redirect: paramRedirect, clientName: paramClient };
  }

  if (typeof window !== 'undefined') {
    try {
      const storedRedirect = resolveSafeRedirectTarget(
        sessionStorage.getItem(POST_ONBOARDING_REDIRECT_KEY)
      );
      const storedClient =
        paramClient || sessionStorage.getItem(POST_ONBOARDING_CLIENT_KEY)?.trim() || null;
      if (storedRedirect) {
        return { redirect: storedRedirect, clientName: storedClient };
      }
    } catch {
      // Storage unavailable
    }
  }

  return { redirect: null, clientName: paramClient };
}

export function clearPendingOAuthReturn(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(POST_ONBOARDING_REDIRECT_KEY);
    sessionStorage.removeItem(POST_ONBOARDING_CLIENT_KEY);
  } catch {
    // Storage unavailable
  }
}

export function buildOnboardingUrl(
  basePath: '/onboarding' | '/onboarding/connect-github',
  options?: {
    redirect?: string | null;
    clientName?: string | null;
    extraParams?: Record<string, string | null | undefined>;
  }
): string {
  const params = new URLSearchParams();
  if (options?.extraParams) {
    for (const [k, v] of Object.entries(options.extraParams)) {
      if (v) params.set(k, v);
    }
  }
  const safeRedirect = resolveSafeRedirectTarget(options?.redirect || null);
  if (safeRedirect) {
    params.set('redirect', safeRedirect);
  }
  const client = options?.clientName?.trim();
  if (client) {
    params.set('client_name', client);
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function buildAuthSwitchUrl(
  targetPath: '/login' | '/signup',
  searchParams?: SearchParamsLike | null
): string {
  const params = new URLSearchParams();
  const redirect = searchParams?.get('redirect');
  const clientName = searchParams?.get('client_name');
  if (redirect) params.set('redirect', redirect);
  if (clientName) params.set('client_name', clientName);
  const qs = params.toString();
  return qs ? `${targetPath}?${qs}` : targetPath;
}

function hasSetupCompletionMarker(target: string): boolean {
  try {
    const parsed = new URL(target, 'https://kavachsecurity.me');
    const setup = parsed.searchParams.get('setup');
    return setup === 'done' || setup === 'skipped';
  } catch {
    return false;
  }
}

export function withSetupMarker(target: string, marker: 'done' | 'skipped' = 'done'): string {
  try {
    const isRelative = target.startsWith('/');
    const parsed = new URL(target, 'https://kavachsecurity.me');
    parsed.searchParams.set('setup', marker);
    if (isRelative) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
    return parsed.toString();
  } catch {
    const sep = target.includes('?') ? '&' : '?';
    return `${target}${sep}setup=${marker}`;
  }
}

export function resolvePostAuthDestination(options: {
  safeNext: string | null;
  onboardingCompleted?: boolean | null;
  hasProject?: boolean;
  githubInstalled?: boolean | null;
  authProvider?: 'github' | 'google';
  clientName?: string | null;
}): {
  url: string;
  external: boolean;
  needsOnboarding: boolean;
} {
  const {
    safeNext,
    onboardingCompleted = false,
    hasProject = false,
    githubInstalled = false,
    authProvider = 'github',
    clientName = null,
  } = options;

  const isOnboarded = Boolean(onboardingCompleted && hasProject);

  if (!safeNext) {
    if (isOnboarded) {
      return { url: '/overview', external: false, needsOnboarding: false };
    }
    if (authProvider === 'google' && !githubInstalled) {
      return { url: '/onboarding/connect-github', external: false, needsOnboarding: true };
    }
    return { url: '/onboarding', external: false, needsOnboarding: true };
  }

  if (isOAuthConsentTarget(safeNext)) {
    savePendingOAuthReturn(safeNext, clientName);
    if (!isOnboarded && !hasSetupCompletionMarker(safeNext)) {
      const targetPath =
        authProvider === 'google' && !githubInstalled
          ? '/onboarding/connect-github'
          : '/onboarding';
      return {
        url: buildOnboardingUrl(targetPath, {
          redirect: safeNext,
          clientName: clientName || extractClientNameFromUrl(safeNext),
        }),
        external: false,
        needsOnboarding: true,
      };
    }
    return {
      url: safeNext,
      external: safeNext.startsWith('http'),
      needsOnboarding: false,
    };
  }

  return {
    url: safeNext,
    external: safeNext.includes('/oauth') || safeNext.startsWith('http'),
    needsOnboarding: false,
  };
}
