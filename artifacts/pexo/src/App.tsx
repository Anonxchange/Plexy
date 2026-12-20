import { Switch, Route, useLocation, Redirect, Router as WouterRouter } from "wouter";
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useHead } from "@unhead/react";
import { supabase } from "@/lib/supabase";
import i18n from "@/lib/i18n";
import { isValidLang } from "@/lib/detect-language";
import { siteMetadata, siteStructuredData, buildCanonicalUrl } from "@/lib/site-document";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { EvmWalletProvider, useEvmWallet } from "@/lib/wallet-provider";
import { CartProvider } from "@/hooks/use-shop-cart";

const LAZY_RELOAD_KEY = "pexly.lazy.reload_at";
const LAZY_RELOAD_COOLDOWN_MS = 15_000;

function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Outdated Optimize Dep|Loading chunk .* failed/i.test(
    msg,
  );
}

function trySinglePageReload(): boolean {
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(LAZY_RELOAD_KEY) || "0");
    if (!Number.isFinite(last) || now - last > LAZY_RELOAD_COOLDOWN_MS) {
      window.sessionStorage.setItem(LAZY_RELOAD_KEY, String(now));
      window.location.reload();
      return true;
    }
  } catch {
    // sessionStorage unavailable — avoid unguarded infinite reloads
  }
  return false;
}

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    trySinglePageReload();
  });
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const delays = [250, 600];
    let lastError: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < delays.length && isChunkLoadError(err)) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
          continue;
        }
        break;
      }
    }
    if (isChunkLoadError(lastError) && trySinglePageReload()) {
      return new Promise<{ default: T }>(() => {});
    }
    throw lastError;
  });
}

// Deferred — invisible until triggered, no need to block initial paint
const Toaster = lazyWithRetry(() => import("@/components/ui/toaster").then(m => ({ default: m.Toaster })));
const SonnerToaster = lazyWithRetry(() => import("sonner").then(m => ({ default: m.Toaster })));
import { AppHeader } from "@/components/app-header";
import { PexlyFooter } from "@/components/pexly-footer";
const LiveChatWidget = lazyWithRetry(() =>
  import("@/components/live-chat/LiveChatWidget").then(m => ({ default: m.LiveChatWidget })),
);
const CookieConsent = lazyWithRetry(() => import("@/components/cookie-consent").then(m => ({ default: m.CookieConsent })));
import { PageSkeleton, WalletPageSkeleton } from "@/components/page-skeleton";
const PexlyHomepage = lazyWithRetry(() => import("@/pages/current-html/home").then(m => ({ default: m.PexlyHomepage })));
const PhysicalProductsExport = lazyWithRetry(() => import("@/pages/current-html/physical-products").then(m => ({ default: m.PhysicalProductsExport })));
const GiftCardsExport = lazyWithRetry(() => import("@/pages/current-html/gift-cards").then(m => ({ default: m.GiftCardsExport })));
const GiftCardsAllPage = lazyWithRetry(() => import("@/pages/current-html/gift-cards-all").then(m => ({ default: m.GiftCardsAllPage })));
const AboutUsExport = lazyWithRetry(() => import("@/pages/current-html/about-us").then(m => ({ default: m.AboutUsExport })));
const TeamsExport = lazyWithRetry(() => import("@/pages/current-html/teams").then(m => ({ default: m.TeamsExport })));
const CareerExport = lazyWithRetry(() => import("@/pages/current-html/career").then(m => ({ default: m.CareerExport })));
const BlogsExport = lazyWithRetry(() => import("@/pages/current-html/blogs").then(m => ({ default: m.BlogsExport })));
const VerifyEmail = lazyWithRetry(() => import("@/pages/verify-email").then(m => ({ default: m.VerifyEmail })));
const PrivacyPage = lazyWithRetry(() => import("@/pages/legal-pages").then(m => ({ default: m.PrivacyPage })));
const TermsPage = lazyWithRetry(() => import("@/pages/legal-pages").then(m => ({ default: m.TermsPage })));
const RefundPolicyPage = lazyWithRetry(() => import("@/pages/legal-pages").then(m => ({ default: m.RefundPolicyPage })));
const DisputeResolutionPage = lazyWithRetry(() => import("@/pages/legal-pages").then(m => ({ default: m.DisputeResolutionPage })));

const SignIn = lazyWithRetry(() => import("@/pages/signin").then(m => ({ default: m.SignIn })));
const SignUp = lazyWithRetry(() => import("@/pages/signup").then(m => ({ default: m.SignUp })));
const Wallet = lazyWithRetry(() => import("@/pages/wallet"));
const WalletToolsRouteProvider = lazyWithRetry(() =>
  import("@/lib/evm-wallet-provider").then(module => ({ default: module.WalletToolsRouteProvider })),
);
const MobileTopup = lazyWithRetry(() => import("@/pages/mobile-topup"));
const Support = lazyWithRetry(() => import("@/pages/support"));
const SupportArticle = lazyWithRetry(() => import("@/pages/support-article"));
const SupportCategory = lazyWithRetry(() => import("@/pages/support-category"));
const Contact = lazyWithRetry(() => import("@/pages/contact"));
const Checkout = lazyWithRetry(() => import("@/pages/checkout").then(m => ({ default: m.Checkout })));
const CheckoutPayCrypto = lazyWithRetry(() => import("@/pages/checkout-pay-crypto").then(m => ({ default: m.CheckoutPayCrypto })));
const PhysicalCheckout = lazyWithRetry(() =>
  import("./physical-checkout/PhysicalCheckout").then(m => ({ default: m.default })),
);
const GiftCardBrowse = lazyWithRetry(() => import("@/pages/gift-card-browse").then(m => ({ default: m.GiftCardBrowse })));
const GiftCardDetail = lazyWithRetry(() => import("@/pages/gift-card-detail").then(m => ({ default: m.GiftCardDetail })));
const SearchPage = lazyWithRetry(() => import("@/pages/search").then(m => ({ default: m.SearchPage })));
const ProductDetail = lazyWithRetry(() => import("@/pages/product-detail").then(m => ({ default: m.ProductDetail })));
const ShopCategories = lazyWithRetry(() => import("@/pages/shop-categories").then(m => ({ default: m.ShopCategoriesPage })));
const ShopCollection = lazyWithRetry(() => import("@/pages/shop-collection").then(m => ({ default: m.ShopCollectionPage })));
import { GiftCardCartProvider } from "@/hooks/use-gift-card-cart";

// ─── Route guard helpers ──────────────────────────────────────────────────────

type LazyComponent = React.LazyExoticComponent<React.ComponentType<any>>;

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Something went wrong." };
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Something went wrong loading this page</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          A page module failed to load or updated in the background. Reload to get the latest version.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex h-10 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground"
        >
          Reload page
        </button>
      </div>
    );
  }
}

/** Renders a lazy component with a skeleton fallback — no auth check. */
function LazyRoute({
  component: Component,
  skeleton = <PageSkeleton />,
}: {
  component: LazyComponent;
  skeleton?: React.ReactNode;
}) {
  return (
    <Suspense fallback={skeleton}>
      <Component />
    </Suspense>
  );
}

/**
 * Checks the user's presence AND their Authenticator Assurance Level.
 *
 * Returns:
 *   'pending'   — still resolving (show skeleton)
 *   'authed'    — fully authenticated (AAL2, or no 2FA enrolled)
 *   'needs-mfa' — AAL1 session exists but a verified TOTP factor is enrolled;
 *                 the user must complete the second factor before proceeding
 *   'unauthed'  — no session at all
 *
 * Per Supabase docs (supabase.com/docs/guides/auth/auth-mfa), the recommended
 * gate check is getAuthenticatorAssuranceLevel() — "very fast (microseconds),
 * rarely uses the network" — not listFactors() + status check.
 */
function useAuthGuard() {
  const { user, loading } = useAuth();
  const [state, setState] = useState<'pending' | 'authed' | 'needs-mfa' | 'unauthed'>('pending');

  useEffect(() => {
    if (loading) { setState('pending'); return; }
    if (!user)   { setState('unauthed'); return; }

    let cancelled = false;
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data?.currentLevel) {
        // Unknown/malformed assurance-level response — do not default to
        // "authed". Treat exactly like a failed check (see .catch below).
        setState('unauthed');
        return;
      }
      if (data.currentLevel === 'aal1' && data.nextLevel === 'aal2') {
        setState('needs-mfa');
      } else if (data.currentLevel === 'aal2' && data.nextLevel === 'aal2') {
        setState('authed'); // fully assured
      } else if (data.currentLevel === 'aal1' && data.nextLevel === 'aal1') {
        setState('authed'); // no 2FA enrolled — AAL1 is the max for this account
      } else {
        // Any other combination is an assurance state we don't recognize —
        // fail closed rather than assume it's safe.
        setState('unauthed');
      }
    }).catch(() => {
      // Fail CLOSED: if the AAL check itself errors (network blip, stale
      // client, Supabase outage), never treat that as "authenticated". An
      // unknown assurance level must not grant access to protected routes.
      if (!cancelled) setState('unauthed');
    });
    return () => { cancelled = true; };
  }, [user, loading]);

  return state;
}

/**
 * Requires an authenticated session with sufficient AAL.
 * - While auth is resolving → shows skeleton.
 * - Unauthenticated or needs-mfa → redirects to /signin (preserving return URL).
 * - Authenticated (AAL2 or no 2FA enrolled) → renders the page.
 */
function ProtectedRoute({
  component: Component,
  skeleton = <PageSkeleton />,
}: {
  component: LazyComponent;
  skeleton?: React.ReactNode;
}) {
  const guard = useAuthGuard();
  const wallet = useEvmWallet();
  const [location] = useLocation();

  if (guard === 'pending') return <>{skeleton}</>;

  if (guard !== 'authed') {
    const returnTo = encodeURIComponent(location);
    return <Redirect to={`/signin?redirect=${returnTo}`} />;
  }

  if (!wallet.ready) return <>{skeleton}</>;

  return (
    <Suspense fallback={skeleton}>
      <WalletToolsRouteProvider>
        <Component />
      </WalletToolsRouteProvider>
    </Suspense>
  );
}

/**
 * Redirects already-authenticated users away from auth pages (signin / signup).
 * - While loading → shows skeleton so there's no flash of the auth form.
 * - Authenticated (AAL2) → redirects to /wallet (or the ?redirect param).
 * - Unauthenticated or needs-mfa → renders the auth page (user must complete TOTP).
 */
function AuthRoute({
  component: LazyComponent,
  skeleton = <PageSkeleton />,
}: {
  component: LazyComponent;
  skeleton?: React.ReactNode;
}) {
  const guard = useAuthGuard();
  const [location] = useLocation();
  const oauthProvider = new URLSearchParams(location.split("?")[1] ?? "").get("oauth");
  const isOAuthCallback = ["google", "wallet", "magiclink"].includes(oauthProvider ?? "");
  const isSignInInProgress = (() => {
    try {
      return sessionStorage.getItem("pexly.oauth.intent") === "signin";
    } catch {
      return false;
    }
  })();

  if (guard === 'pending') return <>{skeleton}</>;

  // OAuth callbacks must render the auth page long enough to validate the
  // provider account and complete MFA. Redirecting immediately here would
  // bypass the callback page before it can reject an account that has not
  // completed Pexly registration.
  if (guard === 'authed' && !isOAuthCallback && !isSignInInProgress) {
    const params = new URLSearchParams(location.split("?")[1] ?? "");
    const raw = params.get("redirect") ?? "/wallet";
    const redirect = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/wallet";
    return <Redirect to={redirect} />;
  }

  return (
    <Suspense fallback={skeleton}>
      <LazyComponent />
    </Suspense>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

function AppRoutes() {
  return (
    <Switch>
      <Route path="/">{() => <LazyRoute component={PexlyHomepage} />}</Route>
      <Route path="/gift-cards/browse">{() => <LazyRoute component={GiftCardBrowse} />}</Route>
      <Route path="/gift-cards/all">{() => <LazyRoute component={GiftCardsAllPage} />}</Route>
      <Route path="/gift-cards/:id">{() => <LazyRoute component={GiftCardDetail} />}</Route>
      <Route path="/gift-cards">{() => <LazyRoute component={GiftCardsExport} />}</Route>
      <Route path="/shop/categories">{() => <LazyRoute component={ShopCategories} />}</Route>
      <Route path="/shop/collection/:handle">{() => <LazyRoute component={ShopCollection} />}</Route>
      <Route path="/shop/product/:id">{() => <LazyRoute component={ProductDetail} />}</Route>
      <Route path="/shop">{() => <LazyRoute component={PhysicalProductsExport} />}</Route>
      <Route path="/search">{() => <LazyRoute component={SearchPage} />}</Route>
      <Route path="/about-us">{() => <LazyRoute component={AboutUsExport} />}</Route>
      <Route path="/about-us.html">{() => <Redirect to="/about-us" />}</Route>
      <Route path="/about">{() => <Redirect to="/about-us" />}</Route>
      <Route path="/teams">{() => <LazyRoute component={TeamsExport} />}</Route>
      <Route path="/teams.html">{() => <Redirect to="/teams" />}</Route>
      <Route path="/team">{() => <Redirect to="/teams" />}</Route>
      <Route path="/career">{() => <LazyRoute component={CareerExport} />}</Route>
      <Route path="/career.html">{() => <Redirect to="/career" />}</Route>
      <Route path="/careers">{() => <Redirect to="/career" />}</Route>
      <Route path="/blogs">{() => <LazyRoute component={BlogsExport} />}</Route>
      <Route path="/blogs.html">{() => <Redirect to="/blogs" />}</Route>
      <Route path="/blog">{() => <Redirect to="/blogs" />}</Route>
      <Route path="/support">{() => <LazyRoute component={Support} />}</Route>
      <Route path="/support/article/:slug">{() => <LazyRoute component={SupportArticle} />}</Route>
      <Route path="/support/:category">{() => <LazyRoute component={SupportCategory} />}</Route>
      <Route path="/contact">{() => <LazyRoute component={Contact} />}</Route>
      <Route path="/privacy">{() => <LazyRoute component={PrivacyPage} />}</Route>
      <Route path="/terms">{() => <LazyRoute component={TermsPage} />}</Route>
      <Route path="/refund-policy">{() => <LazyRoute component={RefundPolicyPage} />}</Route>
      <Route path="/dispute-resolution">{() => <LazyRoute component={DisputeResolutionPage} />}</Route>
      <Route path="/disputes">{() => <Redirect to="/dispute-resolution" />}</Route>
      <Route path="/verify-email">{() => <LazyRoute component={VerifyEmail} />}</Route>

      <Route path="/signin">{() => <AuthRoute component={SignIn} />}</Route>
      <Route path="/signup">{() => <AuthRoute component={SignUp} />}</Route>

      <Route path="/dashboard">{() => <Redirect to="/wallet" />}</Route>
      <Route path="/wallet">{() => <ProtectedRoute component={Wallet} skeleton={<WalletPageSkeleton />} />}</Route>
      {/* Mobile top-up is public: no sign-in needed, so it lives outside /wallet */}
      <Route path="/mobile-topup">{() => <LazyRoute component={MobileTopup} />}</Route>
      <Route path="/wallet/mobile-topup">{() => <Redirect to="/mobile-topup" />}</Route>
      <Route path="/mobile-top-up">{() => <Redirect to="/mobile-topup" />}</Route>
      <Route path="/checkout">{() => <LazyRoute component={Checkout} />}</Route>
      <Route path="/checkout/physical">{() => <LazyRoute component={PhysicalCheckout} />}</Route>
      <Route path="/checkout/pay/crypto">{() => <LazyRoute component={CheckoutPayCrypto} />}</Route>
      <Route><Redirect to="/" /></Route>
    </Switch>
  );
}

function AppContent() {
  const [location] = useLocation();
  const routePath = (location.split("?")[0] || "/").replace(/\.html$/i, "") || "/";
  const routeCanonical = buildCanonicalUrl(routePath);
  useHead({
    meta: [{ property: "og:url", content: routeCanonical }],
    link: [{ rel: "canonical", key: "canonical", href: routeCanonical }],
  });
  const isHomepage = location === "/";
  const isPhysicalProductsPage =
    location === "/shop" ||
    location.startsWith("/shop/categories") ||
    location.startsWith("/shop/collection");
  const isGiftCardsTemplatePage = location === "/gift-cards" || location === "/gift-cards/all" || location === "/mobile-topup";
  const showMarketplaceChat = isPhysicalProductsPage || isGiftCardsTemplatePage;
  const isPhysicalCheckoutPage = routePath === "/checkout/physical";
  const isStandaloneCompanyPage = [
    "/about", "/about-us", "/about-us.html",
    "/blogs", "/blogs.html", "/blog",
    "/career", "/career.html", "/careers",
    "/teams", "/teams.html", "/team",
  ].includes(location);
  const hideShell = isHomepage || isStandaloneCompanyPage || isPhysicalProductsPage || isGiftCardsTemplatePage;
  const isAuthPage = /(?:^|\/)(?:signin|signup)\/?$/.test(location);
  return (
    <div className={`app-shell flex min-h-[100dvh] w-full flex-col ${isPhysicalCheckoutPage ? "" : "pt-[58px] max-[991px]:pt-[44px]"}`}>
      {/* The shared header is the single source of truth on every route. */}
      {!isPhysicalCheckoutPage && <div className="export-page app-header-scope"><AppHeader /></div>}
      <main className="flex-1 flex flex-col">
        <AppErrorBoundary>
          <AppRoutes />
        </AppErrorBoundary>
      </main>
      {!isAuthPage && !isPhysicalCheckoutPage && <div className="export-page app-footer-scope"><PexlyFooter /></div>}
      {showMarketplaceChat && (
        <Suspense fallback={null}>
          <LiveChatWidget />
        </Suspense>
      )}

      <Suspense fallback={null}><Toaster /></Suspense>
      <Suspense fallback={null}><SonnerToaster position="top-center" richColors /></Suspense>
    </div>
  );
}

function getInitialLangBase(): string | null {
  const seg = window.location.pathname.split("/").filter(Boolean)[0];
  return isValidLang(seg) ? `/${seg}` : null;
}

function App() {
  useHead({
    title: siteMetadata.title,
    htmlAttrs: { lang: "en-US" },
    meta: [
      { name: "description", content: siteMetadata.description },
      { name: "color-scheme", content: "light" },
      { property: "og:title", content: siteMetadata.title },
      { property: "og:description", content: siteMetadata.description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteMetadata.url },
      { property: "og:image", content: siteMetadata.image },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: siteMetadata.imageAlt },
      { property: "og:site_name", content: siteMetadata.siteName },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: siteMetadata.title },
      { name: "twitter:description", content: siteMetadata.description },
      { name: "twitter:image", content: siteMetadata.image },
      { name: "twitter:image:alt", content: siteMetadata.imageAlt },
    ],
    link: [
      {
        rel: "canonical",
        key: "canonical",
        href: siteMetadata.url,
      },
      {
        rel: "icon",
        type: "image/webp",
        href: `${import.meta.env.BASE_URL}favicon.webp`,
      },
    ],
    script: [
      {
        type: "application/ld+json",
        innerHTML: JSON.stringify(siteStructuredData).replaceAll("<", "\\u003c"),
      },
    ],
  });

  // The URL is normalized in main.tsx before React and Wouter mount.
  // Keep the router base derived from that already-normalized URL.
  const langBase = getInitialLangBase() ?? "";

  useEffect(() => {
    i18n.changeLanguage(langBase ? langBase.slice(1) : "en");
  }, [langBase]);

  const isHelp = window.location.hostname === "help.pexly.app";

  return (
    <WouterRouter base={langBase}>
      <QueryClientProvider client={queryClient}>
        <EvmWalletProvider>
          <ThemeProvider>
            <AuthProvider>
              <GiftCardCartProvider>
                <CartProvider>
                  <TooltipProvider>
                    {isHelp ? (
                      <div className="app-shell flex min-h-[100dvh] w-full flex-col pt-[58px] max-[991px]:pt-[44px]">
                        <div className="export-page app-header-scope"><AppHeader /></div>
                        <main className="flex flex-1 flex-col">
                          <Suspense fallback={<PageSkeleton />}><Support /></Suspense>
                        </main>
                        <div className="export-page app-footer-scope"><PexlyFooter /></div>
                      </div>
                    ) : (
                      <AppContent />
                    )}
                    <CookieConsent />
                  </TooltipProvider>
                </CartProvider>
              </GiftCardCartProvider>
            </AuthProvider>
          </ThemeProvider>
        </EvmWalletProvider>
      </QueryClientProvider>
    </WouterRouter>
  );
}

export default App;
