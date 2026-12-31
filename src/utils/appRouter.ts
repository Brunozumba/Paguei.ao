/**
 * Subdomain & Path-Based SPA Router for PAGUEI!
 * Gives every system page, checkout, payment link, and charge link its own
 * branded subdomain (e.g. curso-ingles.paguei.ao, painel.paguei.ao, admin.paguei.ao,
 * checkout.paguei.ao, docs.paguei.ao) while keeping full path compatibility
 * for preview and single-origin deployments.
 */

export const SYSTEM_ROOT_DOMAIN = 'paguei.ao';
export const PRODUCTION_APP_URL =
  typeof window !== 'undefined' ? window.location.origin : 'https://paguei.ao';

export type MerchantRouteTab =
  | 'inicio'
  | 'vendas'
  | 'cobrar'
  | 'links'
  | 'conta'
  | 'site'
  | 'ajuda';

export type AdminRouteTab =
  | 'overview'
  | 'gateway'
  | 'stress'
  | 'users'
  | 'transactions'
  | 'announcements'
  | 'cms'
  | 'staff'
  | 'database'
  | 'integrations'
  | 'logs';

export const MERCHANT_TAB_TO_PATH: Record<MerchantRouteTab, string> = {
  inicio: '/painel/inicio',
  vendas: '/painel/vendas',
  cobrar: '/painel/cobrar',
  links: '/painel/links',
  conta: '/painel/conta',
  site: '/painel/site',
  ajuda: '/painel/ajuda',
};

export const MERCHANT_TAB_SUBDOMAINS: Record<MerchantRouteTab, string> = {
  inicio: `painel.${SYSTEM_ROOT_DOMAIN}`,
  vendas: `vendas.${SYSTEM_ROOT_DOMAIN}`,
  cobrar: `cobrar.${SYSTEM_ROOT_DOMAIN}`,
  links: `links.${SYSTEM_ROOT_DOMAIN}`,
  conta: `conta.${SYSTEM_ROOT_DOMAIN}`,
  site: `integracoes.${SYSTEM_ROOT_DOMAIN}`,
  ajuda: `ajuda.${SYSTEM_ROOT_DOMAIN}`,
};

export const MERCHANT_TAB_TITLES: Record<MerchantRouteTab, string> = {
  inicio: 'Início · Teu Painel — PAGUEI!',
  vendas: 'Minhas Vendas · PAGUEI!',
  cobrar: 'Cobrar Agora · PAGUEI!',
  links: 'Checkout & Links · PAGUEI!',
  conta: 'Minha Conta & Banco · PAGUEI!',
  site: 'Desenvolvedor · API e Integrações — PAGUEI!',
  ajuda: 'Ajuda 24h · PAGUEI!',
};

export const ADMIN_TAB_TO_PATH: Record<AdminRouteTab, string> = {
  overview: '/admin/visao-geral',
  gateway: '/admin/pagamentos',
  stress: '/admin/teste-stress',
  users: '/admin/usuarios',
  transactions: '/admin/transacoes',
  announcements: '/admin/anuncios',
  cms: '/admin/textos',
  staff: '/admin/equipa',
  database: '/admin/base-de-dados',
  integrations: '/admin/ligacoes',
  logs: '/admin/registos',
};

export const ADMIN_TAB_SUBDOMAINS: Record<AdminRouteTab, string> = {
  overview: `admin.${SYSTEM_ROOT_DOMAIN}`,
  gateway: `pagamentos.admin.${SYSTEM_ROOT_DOMAIN}`,
  stress: `stress.admin.${SYSTEM_ROOT_DOMAIN}`,
  users: `usuarios.admin.${SYSTEM_ROOT_DOMAIN}`,
  transactions: `transacoes.admin.${SYSTEM_ROOT_DOMAIN}`,
  announcements: `anuncios.admin.${SYSTEM_ROOT_DOMAIN}`,
  cms: `textos.admin.${SYSTEM_ROOT_DOMAIN}`,
  staff: `equipa.admin.${SYSTEM_ROOT_DOMAIN}`,
  database: `dados.admin.${SYSTEM_ROOT_DOMAIN}`,
  integrations: `lojas.admin.${SYSTEM_ROOT_DOMAIN}`,
  logs: `registos.admin.${SYSTEM_ROOT_DOMAIN}`,
};

export const ADMIN_TAB_TITLES: Record<AdminRouteTab, string> = {
  overview: 'Resumo · Admin — PAGUEI!',
  gateway: 'Pagamentos · Admin — PAGUEI!',
  stress: 'Teste de 100 Pedidos · Admin — PAGUEI!',
  users: 'Utilizadores · Admin — PAGUEI!',
  transactions: 'Transações · Admin — PAGUEI!',
  announcements: 'Anúncios & Popups · Admin — PAGUEI!',
  cms: 'Textos do Site · Admin — PAGUEI!',
  staff: 'Equipa · Admin — PAGUEI!',
  database: 'Base de Dados · Admin — PAGUEI!',
  integrations: 'Lojas Ligadas · Admin — PAGUEI!',
  logs: 'Registos & Ajuda · Admin — PAGUEI!',
};

const SUBDOMAIN_TO_MERCHANT_TAB: Record<string, MerchantRouteTab> = {
  painel: 'inicio',
  inicio: 'inicio',
  vendas: 'vendas',
  cobrar: 'cobrar',
  links: 'links',
  conta: 'conta',
  integracoes: 'site',
  site: 'site',
  ajuda: 'ajuda',
};

const SUBDOMAIN_TO_ADMIN_TAB: Record<string, AdminRouteTab> = {
  admin: 'overview',
  'pagamentos.admin': 'gateway',
  'stress.admin': 'stress',
  'usuarios.admin': 'users',
  'transacoes.admin': 'transactions',
  'anuncios.admin': 'announcements',
  'textos.admin': 'cms',
  'equipa.admin': 'staff',
  'dados.admin': 'database',
  'lojas.admin': 'integrations',
  'registos.admin': 'logs',
};

const PATH_TO_MERCHANT_TAB: Record<string, MerchantRouteTab> = {
  '/painel': 'inicio',
  '/painel/inicio': 'inicio',
  '/painel/vendas': 'vendas',
  '/painel/cobrar': 'cobrar',
  '/painel/links': 'links',
  '/painel/conta': 'conta',
  '/painel/site': 'site',
  '/painel/ajuda': 'ajuda',
};

const PATH_TO_ADMIN_TAB: Record<string, AdminRouteTab> = {
  '/admin': 'overview',
  '/admin/visao-geral': 'overview',
  '/admin/pagamentos': 'gateway',
  '/admin/teste-stress': 'stress',
  '/admin/usuarios': 'users',
  '/admin/transacoes': 'transactions',
  '/admin/anuncios': 'announcements',
  '/admin/textos': 'cms',
  '/admin/equipa': 'staff',
  '/admin/base-de-dados': 'database',
  '/admin/ligacoes': 'integrations',
  '/admin/registos': 'logs',
};

export interface ParsedAppRoute {
  view:
    | 'landing'
    | 'docs'
    | 'developers'
    | 'merchant'
    | 'admin'
    | 'pay'
    | 'checkout'
    | 'login'
    | 'signup'
    | 'support'
    | 'admin_login'
    | 'privacy'
    | 'terms'
    | 'cookies';
  merchantTab: MerchantRouteTab;
  adminTab: AdminRouteTab;
  paySlug: string | null;
  developersSection?: string;
}

export function normalizePathname(pathname: string): string {
  const clean = pathname.trim().toLowerCase().replace(/\/+$/, '');
  return clean || '/';
}

export function toSubdomainSlug(raw: string): string {
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || 'pagamento';
}

export function buildSubdomainUrl(subdomain: string, query?: string): string {
  const cleanSub = subdomain
    .split('.')
    .map((part) => toSubdomainSlug(part))
    .filter(Boolean)
    .join('.');
  const base = `https://${cleanSub || 'app'}.${SYSTEM_ROOT_DOMAIN}`;
  return query ? `${base}?${query}` : base;
}

export function buildPaymentPageUrl(slug: string): string {
  return `https://${toSubdomainSlug(slug)}.${SYSTEM_ROOT_DOMAIN}`;
}

export function buildChargeSubdomainUrl(productName: string, code?: string): string {
  const baseSlug = toSubdomainSlug(productName);
  const fullSlug = code ? `cobranca-${baseSlug}-${toSubdomainSlug(code)}` : `cobranca-${baseSlug}`;
  return `https://${fullSlug.slice(0, 56)}.${SYSTEM_ROOT_DOMAIN}`;
}

export function buildCheckoutSubdomainUrl(productName?: string, query?: string): string {
  const sub = productName ? `checkout-${toSubdomainSlug(productName).slice(0, 36)}` : 'checkout';
  return buildSubdomainUrl(sub, query);
}

function extractSystemSubdomain(hostname?: string): string | null {
  if (!hostname) return null;
  const host = hostname.trim().toLowerCase().split(':')[0];
  const suffixes = [`.${SYSTEM_ROOT_DOMAIN}`];
  for (const suffix of suffixes) {
    if (host.endsWith(suffix)) {
      const sub = host.slice(0, -suffix.length).replace(/^www\./, '');
      if (sub && sub !== 'www') return sub;
    }
  }
  return null;
}

export function parseAppRoute(
  pathname: string,
  search: string,
  hostname?: string,
): ParsedAppRoute {
  const path = normalizePathname(pathname);
  const sp = new URLSearchParams(search);
  const resolvedHost =
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : undefined);
  const sub = extractSystemSubdomain(resolvedHost);

  // 0. Real Subdomain Routing (e.g. curso-ingles.paguei.ao, painel.paguei.ao, admin.paguei.ao)
  if (sub && path === '/') {
    if (sub in SUBDOMAIN_TO_MERCHANT_TAB) {
      return {
        view: 'merchant',
        merchantTab: SUBDOMAIN_TO_MERCHANT_TAB[sub],
        adminTab: 'overview',
        paySlug: null,
      };
    }
    if (sub in SUBDOMAIN_TO_ADMIN_TAB) {
      return {
        view: 'admin',
        merchantTab: 'inicio',
        adminTab: SUBDOMAIN_TO_ADMIN_TAB[sub],
        paySlug: null,
      };
    }
    if (sub === 'checkout' || sub.startsWith('checkout-')) {
      return { view: 'checkout', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
    }
    if (sub === 'developers' || sub === 'dev') {
      return {
        view: 'developers',
        merchantTab: 'inicio',
        adminTab: 'overview',
        paySlug: null,
        developersSection: 'landing',
      };
    }
    if (sub === 'docs' || sub === 'documentacao') {
      return { view: 'docs', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
    }
    if (sub === 'entrar' || sub === 'login') {
      return { view: 'login', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
    }
    if (sub === 'criar-conta' || sub === 'registar') {
      return { view: 'signup', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
    }
    if (sub === 'suporte') {
      return { view: 'support', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
    }
    return { view: 'pay', merchantTab: 'inicio', adminTab: 'overview', paySlug: sub };
  }

  // 1. Hosted Payment Page: /pagar/<slug> OR legacy ?pay=<slug>
  if (path.startsWith('/pagar/')) {
    const slug = decodeURIComponent(path.slice('/pagar/'.length)).trim();
    if (slug) {
      return { view: 'pay', merchantTab: 'inicio', adminTab: 'overview', paySlug: slug };
    }
  }
  const queryPay = sp.get('pay')?.trim();
  if (queryPay) {
    return { view: 'pay', merchantTab: 'inicio', adminTab: 'overview', paySlug: queryPay };
  }

  // 2. Embedded / Standalone Checkout: /checkout OR legacy ?embed=1
  if (path === '/checkout' || sp.get('embed') === '1') {
    return { view: 'checkout', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }

  // 3. Public Developers Portal & Docs: /developers, /developers/docs, /developers/docs/<section>
  if (path === '/developers') {
    return {
      view: 'developers',
      merchantTab: 'inicio',
      adminTab: 'overview',
      paySlug: null,
      developersSection: 'landing',
    };
  }
  if (path === '/developers/docs') {
    return {
      view: 'developers',
      merchantTab: 'inicio',
      adminTab: 'overview',
      paySlug: null,
      developersSection: 'quickstart',
    };
  }
  if (path.startsWith('/developers/docs/')) {
    const slug = decodeURIComponent(path.slice('/developers/docs/'.length)).split('/')[0] || 'quickstart';
    return {
      view: 'developers',
      merchantTab: 'inicio',
      adminTab: 'overview',
      paySlug: null,
      developersSection: slug,
    };
  }

  // 3b. General User Guide: /documentacao OR /docs OR legacy ?docs=1
  if (path === '/documentacao' || path === '/docs' || sp.get('docs') === '1') {
    return { view: 'docs', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }

  // 4. Auth & Support shortcut routes
  if (path === '/entrar' || path === '/login') {
    return { view: 'login', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }
  if (path === '/criar-conta' || path === '/registar' || path === '/ativar') {
    return { view: 'signup', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }
  if (path === '/suporte' || path === '/ajuda') {
    return { view: 'support', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }
  if (path === '/admin/entrar' || path === '/admin-login') {
    return { view: 'admin_login', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }

  // 4b. Legal & Compliance Pages
  if (path === '/privacidade' || path === '/privacy') {
    return { view: 'privacy', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }
  if (path === '/termos' || path === '/terms') {
    return { view: 'terms', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }
  if (path === '/cookies') {
    return { view: 'cookies', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }

  // 5. Merchant Workspace sections: /painel/*
  if (path in PATH_TO_MERCHANT_TAB) {
    return {
      view: 'merchant',
      merchantTab: PATH_TO_MERCHANT_TAB[path],
      adminTab: 'overview',
      paySlug: null,
    };
  }
  if (path.startsWith('/painel/')) {
    return { view: 'merchant', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }

  // 6. Admin Dashboard sections: /admin/*
  if (path in PATH_TO_ADMIN_TAB) {
    return {
      view: 'admin',
      merchantTab: 'inicio',
      adminTab: PATH_TO_ADMIN_TAB[path],
      paySlug: null,
    };
  }
  if (path.startsWith('/admin/')) {
    return { view: 'admin', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
  }

  return { view: 'landing', merchantTab: 'inicio', adminTab: 'overview', paySlug: null };
}

export function navigateToPath(path: string, title?: string, replace = false): void {
  if (typeof window === 'undefined') return;
  const cleanTarget = path.startsWith('/') ? path : `/${path}`;
  const currentFull = `${window.location.pathname}${window.location.search}`;
  if (currentFull !== cleanTarget) {
    if (replace) {
      window.history.replaceState({}, '', cleanTarget);
    } else {
      window.history.pushState({}, '', cleanTarget);
    }
  }
  if (title) {
    document.title = title;
  }
}
