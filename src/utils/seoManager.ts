/**
 * Route-aware SEO metadata manager for PAGUEI! SPA.
 * Updates document title, meta description, canonical URL, and robots directives
 * (enforcing `noindex, nofollow` on private/authenticated/checkout views).
 */

export interface RouteSeoMeta {
  title: string;
  description: string;
  canonicalPath: string;
  robots: 'index, follow' | 'noindex, nofollow';
}

const CANONICAL_ORIGIN = 'https://paguei.ao';

const SEO_MAP: Record<string, RouteSeoMeta> = {
  landing: {
    title: 'PAGUEI! — Pagamentos Online Imediatos em Angola em 2 Minutos',
    description:
      'Aceite pagamentos online em Angola em 2 minutos com Multicaixa Express e Referência Bancária. Taxa única de 4%, cobrança mínima de 2.500 Kz e zero mensalidades.',
    canonicalPath: '/',
    robots: 'index, follow',
  },
  docs: {
    title: 'Guia de Uso — PAGUEI! Pagamentos Online Angola',
    description:
      'Aprenda a ativar a sua conta, criar links de pagamento, gerar referências bancárias e receber vendas em Kwanzas com o PAGUEI!.',
    canonicalPath: '/documentacao',
    robots: 'index, follow',
  },
  developers: {
    title: 'Portal de Desenvolvedores & API v1 — PAGUEI!',
    description:
      'Documentação técnica da API REST v1, Webhooks HMAC-SHA256, OAuth 2.0 PKCE e checkout embutido do PAGUEI! para Angola.',
    canonicalPath: '/developers',
    robots: 'index, follow',
  },
  support: {
    title: 'Suporte & Ajuda 24h — PAGUEI!',
    description:
      'Fale com a equipa de suporte do PAGUEI! em Angola para ativação de conta, pagamentos Multicaixa Express e integrações técnicas.',
    canonicalPath: '/suporte',
    robots: 'index, follow',
  },
  privacy: {
    title: 'Política de Privacidade — PAGUEI!',
    description:
      'Saiba como o PAGUEI! recolhe, protege, retém e trata dados pessoais em conformidade com a Lei n.º 22/11 de Angola e boas práticas internacionais.',
    canonicalPath: '/privacidade',
    robots: 'index, follow',
  },
  terms: {
    title: 'Termos de Utilização — PAGUEI!',
    description:
      'Condições de utilização, taxas de 4%, valor mínimo de cobrança de 2.500 Kz e regras de conformidade da plataforma PAGUEI!.',
    canonicalPath: '/termos',
    robots: 'index, follow',
  },
  cookies: {
    title: 'Política de Cookies — PAGUEI!',
    description:
      'Gerencie as suas preferências de cookies essenciais, analítica e marketing na plataforma PAGUEI!.',
    canonicalPath: '/cookies',
    robots: 'index, follow',
  },
  merchant: {
    title: 'Painel do Comerciante — PAGUEI!',
    description: 'Área privada de gestão de vendas, cobranças, links e liquidações.',
    canonicalPath: '/painel/inicio',
    robots: 'noindex, nofollow',
  },
  admin: {
    title: 'Painel Administrativo — PAGUEI!',
    description: 'Área administrativa restrita da plataforma PAGUEI!.',
    canonicalPath: '/admin/visao-geral',
    robots: 'noindex, nofollow',
  },
  checkout: {
    title: 'Checkout Seguro — PAGUEI!',
    description: 'Finalize o seu pagamento em Kwanzas com segurança via Multicaixa Express ou Referência.',
    canonicalPath: '/checkout',
    robots: 'noindex, nofollow',
  },
  pay: {
    title: 'Pagamento Seguro — PAGUEI!',
    description: 'Página de pagamento segura PAGUEI!.',
    canonicalPath: '/',
    robots: 'noindex, nofollow',
  },
  login: {
    title: 'Entrar — PAGUEI!',
    description: 'Aceda à sua conta de comerciante PAGUEI!.',
    canonicalPath: '/entrar',
    robots: 'noindex, nofollow',
  },
  signup: {
    title: 'Criar Conta — PAGUEI!',
    description: 'Ative a sua conta PAGUEI! em 2 minutos.',
    canonicalPath: '/criar-conta',
    robots: 'noindex, nofollow',
  },
  admin_login: {
    title: 'Acesso Administrativo — PAGUEI!',
    description: 'Autenticação administrativa restrita.',
    canonicalPath: '/admin-login',
    robots: 'noindex, nofollow',
  },
};

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  if (typeof document === 'undefined') return;
  let link = document.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function applyRouteSeo(view: string, overrideTitle?: string): void {
  if (typeof document === 'undefined') return;
  const meta = SEO_MAP[view] || SEO_MAP.landing;
  const resolvedTitle = overrideTitle || meta.title;
  const canonicalUrl = `${CANONICAL_ORIGIN}${meta.canonicalPath}`;

  document.title = resolvedTitle;
  upsertMeta('name', 'description', meta.description);
  upsertMeta('name', 'robots', meta.robots);
  upsertMeta('property', 'og:title', resolvedTitle);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('name', 'twitter:title', resolvedTitle);
  upsertMeta('name', 'twitter:description', meta.description);
  upsertCanonical(canonicalUrl);
}
