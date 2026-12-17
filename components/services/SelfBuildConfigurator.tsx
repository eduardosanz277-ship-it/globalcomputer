"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { TurnstileInstance } from "@marsidev/react-turnstile";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Info,
  Loader2,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Search,
  SendHorizontal,
  Share2,
  ShoppingCart,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { toast } from "react-toastify";
import { useI18n } from "@/components/i18n/I18nProvider";
import { TurnstileFit } from "@/components/site/TurnstileFit";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { measureOpenAiLeadCreated } from "@/lib/analytics/openai-pixel";
import { inter } from "@/lib/fonts/inter";
import { gcCartAddProduct } from "@/lib/store-cart";
import {
  SITE_BRAND_NAME,
  SITE_CONTACT_ADDRESS,
  SITE_CONTACT_PHONE_DISPLAY,
} from "@/lib/site";
import { cn } from "@/utils/cn";
import type { BuildSystemProduct } from "@/modules/catalog/build-system.service";
import type {
  ContactPropertyTypeValue,
} from "@/modules/site/contact-requests.schema";
import {
  isValidLeadEmail,
  isValidLeadName,
  isValidLeadPhone,
  stripUnsafeChars,
  submitServiceLead,
} from "@/components/services/service-lead";
import { CountStepper } from "@/components/services/ServiceDetailFields";
import {
  SELF_BUILD_DISK_OPTIONS,
  SELF_BUILD_DRAFT_KEY,
  SELF_BUILD_MAX_ITEMS,
  SELF_BUILD_MAX_QTY,
  composeSelfBuildLead,
  composeSelfBuildShareText,
  createEmptySelfBuildDraft,
  diskLineName,
  diskOptionPrice,
  formatMoney,
  looksLikeReference,
  parseSelfBuildDraft,
  quoteSheetRows,
  selfBuildCapacityWarning,
  selfBuildGrandTotal,
  serializeSelfBuildDraft,
  similarChannelDifference,
  type SelfBuildDiskLine,
  type SelfBuildItem,
} from "@/components/services/self-build";

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

const INPUT_CLASS = cn(
  "h-11 w-full rounded-xl border border-border/80 bg-white px-3 py-2.5 text-sm shadow-sm transition",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-0",
  "placeholder:text-muted-foreground/70",
);
const TEXTAREA_CLASS = cn(
  "min-h-[84px] w-full resize-y rounded-xl border border-border/80 bg-white px-3 py-2.5 text-sm shadow-sm transition",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
  "placeholder:text-muted-foreground/70",
);
const ERROR_CLASS = "border-destructive focus-visible:ring-destructive/30";

/** Solo la hoja de cotización se ve al imprimir (patrón de visibilidad). */
const PRINT_CSS = `
@media print {
  @page { margin: 12mm; }
  body * { visibility: hidden !important; }
  #self-build-quote-sheet, #self-build-quote-sheet * { visibility: visible !important; }
  #self-build-quote-sheet {
    position: fixed !important; inset: 0 auto auto 0 !important;
    width: 100% !important; height: auto !important; overflow: visible !important;
  }
}
`;

type ScopeValue = "all" | "camaras" | "alarmas" | "acceso";
type BrowseTab = "grabadores" | "camaras" | "kits" | "discos" | "accesorios";

type SearchState = {
  status: "idle" | "loading" | "error" | "done";
  query: string;
  exact: BuildSystemProduct | null;
  matches: BuildSystemProduct[];
  similars: BuildSystemProduct[];
};

const EMPTY_SEARCH: SearchState = {
  status: "idle",
  query: "",
  exact: null,
  matches: [],
  similars: [],
};

function itemKey(item: Pick<SelfBuildItem, "productId" | "variantSku">): string {
  return `${item.productId}::${item.variantSku ?? ""}`;
}

function toItem(
  product: BuildSystemProduct,
  similarTo?: string,
): SelfBuildItem {
  const item: SelfBuildItem = {
    productId: product.id,
    sku: product.defaultVariant?.sku ?? product.sku,
    name: product.name,
    brand: product.brand,
    family: product.family,
    unitPrice: product.price,
    qty: 1,
    imageUrl: product.imageUrl,
    channels: product.channels,
  };
  if (product.defaultVariant) {
    item.variantSku = product.defaultVariant.sku;
    if (Object.keys(product.defaultVariant.options).length > 0) {
      item.variantOptions = product.defaultVariant.options;
    }
  }
  if (similarTo) item.similarTo = similarTo;
  return item;
}

export function SelfBuildConfigurator() {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const router = useRouter();

  const [hydrated, setHydrated] = useState(false);
  const [gatePassed, setGatePassed] = useState(false);
  const [items, setItems] = useState<SelfBuildItem[]>([]);
  const [disks, setDisks] = useState<SelfBuildDiskLine[]>([]);

  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<ScopeValue>("all");
  const [search, setSearch] = useState<SearchState>(EMPTY_SEARCH);
  const searchSeqRef = useRef(0);

  const [browseTab, setBrowseTab] = useState<BrowseTab>("grabadores");
  const [browseProducts, setBrowseProducts] = useState<BuildSystemProduct[]>([]);
  const [browsePage, setBrowsePage] = useState(0);
  const [browseTotal, setBrowseTotal] = useState(0);
  const [browseLoading, setBrowseLoading] = useState(false);

  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteMode, setQuoteMode] = useState<"install" | "reference">("install");
  const [missingRef, setMissingRef] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [propertyType, setPropertyType] =
    useState<ContactPropertyTypeValue>("residencial");
  const [message, setMessage] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [formErrors, setFormErrors] = useState<
    Partial<Record<"name" | "phone" | "email" | "city", string>>
  >({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [buying, setBuying] = useState(false);
  /**
   * Registro del cliente con el envío (objetivo de Jose, 2026-12-16
   * 22:03): la casilla va visible y con su lenguaje claro; si está
   * marcada, tras guardar el lead se crea la cuenta de cliente con
   * la maquinaria existente del sitio (ver el servicio
   * register-quote-client) usando un token NUEVO de Turnstile.
   */
  const [createAccount, setCreateAccount] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [registrationResult, setRegistrationResult] = useState<
    null | "created" | "exists" | "failed"
  >(null);
  const pendingRegistrationRef = useRef(false);
  const registrationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const [confirmingStartOver, setConfirmingStartOver] = useState(false);
  const startOverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileInstance>(null);
  const [turnstileEpoch, setTurnstileEpoch] = useState(0);
  const [turnstileFailed, setTurnstileFailed] = useState(false);
  const [turnstileNotice, setTurnstileNotice] = useState(false);
  const sendRequestedRef = useRef(false);
  const turnstileBoxRef = useRef<HTMLDivElement>(null);
  const quoteRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const retryTurnstile = () => {
    setTurnstileFailed(false);
    setTurnstileEpoch((epoch) => epoch + 1);
  };

  /* ------------------------- Borrador persistente ------------------------- */
  useEffect(() => {
    try {
      const restored = parseSelfBuildDraft(
        window.sessionStorage.getItem(SELF_BUILD_DRAFT_KEY),
      );
      if (restored) {
        setItems(restored.items);
        setDisks(restored.disks);
        setGatePassed(restored.gatePassed);
        setName(restored.name);
        setPhone(restored.phone);
        setEmail(restored.email);
        setCity(restored.city);
        setPropertyType(restored.propertyType);
        setMessage(restored.message);
        setSmsConsent(restored.smsConsent);
      }
    } catch {
      // Sin almacenamiento: la vía sigue solo en memoria.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || sent) return;
    try {
      window.sessionStorage.setItem(
        SELF_BUILD_DRAFT_KEY,
        serializeSelfBuildDraft({
          items,
          disks,
          gatePassed,
          name,
          phone,
          email,
          city,
          propertyType,
          message,
          smsConsent,
        }),
      );
    } catch {
      // Sin almacenamiento disponible: se sigue en memoria.
    }
  }, [
    hydrated,
    sent,
    items,
    disks,
    gatePassed,
    name,
    phone,
    email,
    city,
    propertyType,
    message,
    smsConsent,
  ]);

  /* ------------------------------- Búsqueda ------------------------------- */
  const runSearch = async (raw: string, familyScope: ScopeValue) => {
    const q = raw.trim();
    if (q.length < 2) {
      setSearch(EMPTY_SEARCH);
      return;
    }
    const seq = ++searchSeqRef.current;
    setSearch((prev) => ({ ...prev, status: "loading", query: q }));
    try {
      const response = await fetch(
        `/api/build-system?mode=search&q=${encodeURIComponent(q)}&family=${familyScope}&locale=${locale}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        exact: BuildSystemProduct | null;
        matches: BuildSystemProduct[];
        similars: BuildSystemProduct[];
      };
      if (seq !== searchSeqRef.current) return;
      setSearch({
        status: "done",
        query: q,
        exact: data.exact ?? null,
        matches: data.matches ?? [],
        similars: data.similars ?? [],
      });
    } catch {
      if (seq !== searchSeqRef.current) return;
      setSearch({ status: "error", query: q, exact: null, matches: [], similars: [] });
    }
  };

  // Búsqueda con debounce mientras escribe (la referencia manda).
  useEffect(() => {
    if (!gatePassed || sent) return;
    const q = query.trim();
    if (q.length < 2) {
      setSearch(EMPTY_SEARCH);
      return;
    }
    const timer = setTimeout(() => {
      void runSearch(q, scope);
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, scope, gatePassed, sent, locale]);

  const onSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    void runSearch(query, scope);
  };

  /* --------------------------- Navegación por categoría --------------------------- */
  const loadBrowse = async (tab: BrowseTab, page: number, append: boolean) => {
    setBrowseLoading(true);
    try {
      const response = await fetch(
        `/api/build-system?mode=browse&tab=${tab}&page=${page}&locale=${locale}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        products: BuildSystemProduct[];
        total: number;
      };
      setBrowseProducts((prev) =>
        append ? [...prev, ...(data.products ?? [])] : (data.products ?? []),
      );
      setBrowseTotal(data.total ?? 0);
      setBrowsePage(page);
    } catch {
      if (!append) {
        setBrowseProducts([]);
        setBrowseTotal(0);
      }
    } finally {
      setBrowseLoading(false);
    }
  };

  useEffect(() => {
    if (!gatePassed || sent) return;
    // La pestaña de discos es el selector por capacidad (local, sin
    // catálogo): no se pide nada al servidor.
    if (browseTab === "discos") {
      setBrowseProducts([]);
      setBrowseTotal(0);
      return;
    }
    void loadBrowse(browseTab, 0, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [browseTab, gatePassed, sent, locale]);

  /* ------------------------------ La lista ------------------------------ */
  const total = useMemo(
    () => selfBuildGrandTotal(items, disks),
    [items, disks],
  );
  const capacityWarning = useMemo(
    () => selfBuildCapacityWarning(items),
    [items],
  );
  const itemByKey = useMemo(() => {
    const map = new Map<string, SelfBuildItem>();
    for (const item of items) map.set(itemKey(item), item);
    return map;
  }, [items]);

  const addProduct = (product: BuildSystemProduct, similarTo?: string) => {
    const candidate = toItem(product, similarTo);
    const key = itemKey(candidate);
    setItems((prev) => {
      const existing = prev.find((i) => itemKey(i) === key);
      if (existing) {
        return prev.map((i) =>
          itemKey(i) === key
            ? { ...i, qty: Math.min(SELF_BUILD_MAX_QTY, i.qty + 1) }
            : i,
        );
      }
      if (prev.length >= SELF_BUILD_MAX_ITEMS) {
        toast.error(
          en
            ? `You can add up to ${SELF_BUILD_MAX_ITEMS} different products.`
            : `Puedes agregar hasta ${SELF_BUILD_MAX_ITEMS} productos distintos.`,
        );
        return prev;
      }
      return [...prev, candidate];
    });
  };

  const setItemQty = (key: string, value: string) => {
    const parsed = Number.parseInt(value, 10);
    setItems((prev) => {
      if (Number.isNaN(parsed) || parsed <= 0) {
        return prev.filter((i) => itemKey(i) !== key);
      }
      return prev.map((i) =>
        itemKey(i) === key
          ? { ...i, qty: Math.min(SELF_BUILD_MAX_QTY, parsed) }
          : i,
      );
    });
  };

  const removeItem = (key: string) => {
    setItems((prev) => prev.filter((i) => itemKey(i) !== key));
  };

  /* Discos por capacidad: líneas de cotización, no productos. */
  const addDisk = (tb: number) => {
    if (diskOptionPrice(tb) === null) return;
    setDisks((prev) => {
      const existing = prev.find((d) => d.tb === tb);
      if (existing) {
        return prev.map((d) =>
          d.tb === tb
            ? { ...d, qty: Math.min(SELF_BUILD_MAX_QTY, d.qty + 1) }
            : d,
        );
      }
      return [...prev, { tb, qty: 1 }];
    });
  };

  const setDiskQty = (tb: number, value: string) => {
    const parsed = Number.parseInt(value, 10);
    setDisks((prev) => {
      if (Number.isNaN(parsed) || parsed <= 0) {
        return prev.filter((d) => d.tb !== tb);
      }
      return prev.map((d) =>
        d.tb === tb ? { ...d, qty: Math.min(SELF_BUILD_MAX_QTY, parsed) } : d,
      );
    });
  };

  const removeDisk = (tb: number) => {
    setDisks((prev) => prev.filter((d) => d.tb !== tb));
  };

  /** Precios y stock del momento (al cotizar o comprar): los del catálogo mandan. */
  const refreshPrices = async (): Promise<SelfBuildItem[]> => {
    if (items.length === 0) return items;
    try {
      const ids = items.map((i) => i.productId).join(",");
      const response = await fetch(
        `/api/build-system?mode=refresh&ids=${encodeURIComponent(ids)}&locale=${locale}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        products: BuildSystemProduct[];
      };
      const fresh = new Map((data.products ?? []).map((p) => [p.id, p]));
      const updated = items.map((item) => {
        const product = fresh.get(item.productId);
        if (!product) return item;
        const variant = product.defaultVariant;
        return {
          ...item,
          unitPrice: variant ? variant.price : product.price,
          channels: product.channels,
        };
      });
      setItems(updated);
      return updated;
    } catch {
      return items;
    }
  };

  const startOver = () => {
    if (startOverTimerRef.current) {
      clearTimeout(startOverTimerRef.current);
      startOverTimerRef.current = null;
    }
    setConfirmingStartOver(false);
    const empty = createEmptySelfBuildDraft();
    setItems(empty.items);
    setDisks(empty.disks);
    setName(empty.name);
    setPhone(empty.phone);
    setEmail(empty.email);
    setCity(empty.city);
    setPropertyType(empty.propertyType);
    setMessage(empty.message);
    setSmsConsent(empty.smsConsent);
    setFormErrors({});
    setQuoteOpen(false);
    setQuoteMode("install");
    setMissingRef("");
    setRegistrationResult(null);
    setSent(false);
    setTurnstileToken(null);
    setTurnstileFailed(false);
    setTurnstileNotice(false);
    setTurnstileEpoch((epoch) => epoch + 1);
    try {
      window.sessionStorage.removeItem(SELF_BUILD_DRAFT_KEY);
    } catch {
      // Sin almacenamiento: el reinicio en memoria manda.
    }
  };

  /** Confirmación en dos toques, el mismo patrón del asistente guiado. */
  const onStartOverTap = () => {
    if (!confirmingStartOver) {
      setConfirmingStartOver(true);
      if (startOverTimerRef.current) {
        clearTimeout(startOverTimerRef.current);
      }
      startOverTimerRef.current = setTimeout(() => {
        setConfirmingStartOver(false);
        startOverTimerRef.current = null;
      }, 4000);
      return;
    }
    startOver();
  };

  useEffect(() => {
    return () => {
      if (startOverTimerRef.current) {
        clearTimeout(startOverTimerRef.current);
        startOverTimerRef.current = null;
      }
    };
  }, []);

  /* ------------------------------ Salida: comprar ------------------------------ */
  const onBuy = async () => {
    if (buying || items.length === 0) return;
    setBuying(true);
    const current = await refreshPrices();
    let failed = false;
    for (const item of current) {
      try {
        await gcCartAddProduct(
          item.productId,
          item.qty,
          item.variantSku
            ? { sku: item.variantSku, options: item.variantOptions ?? {} }
            : undefined,
          { notifyAdded: false },
        );
      } catch {
        failed = true;
      }
    }
    setBuying(false);
    if (failed) {
      toast.error(t("servicePage.selfBuild.build.addedToCartError"));
      return;
    }
    if (disks.length > 0) {
      // Los discos NO entran al carrito (son por capacidad, sin
      // SKU): el cliente va al carrito con sus productos reales y
      // los discos se quedan en su lista, guardados en el
      // borrador, para confirmarlos con la cotización. El aviso
      // del panel ya lo decía antes de comprar; este toast lo
      // repite en el momento de la compra.
      toast.warning(t("servicePage.selfBuild.build.diskNotInCart"));
      setItems([]);
      try {
        window.sessionStorage.setItem(
          SELF_BUILD_DRAFT_KEY,
          serializeSelfBuildDraft({
            items: [],
            disks,
            gatePassed,
            name,
            phone,
            email,
            city,
            propertyType,
            message,
            smsConsent,
          }),
        );
      } catch {
        // Sin almacenamiento: los discos quedan solo en memoria.
      }
    } else {
      try {
        window.sessionStorage.removeItem(SELF_BUILD_DRAFT_KEY);
      } catch {
        // Sin almacenamiento: nada que limpiar.
      }
    }
    router.push("/cart");
  };

  /* ------------------------------ Salida: cotizar ------------------------------ */
  const openQuote = async (mode: "install" | "reference", reference = "") => {
    setQuoteMode(mode);
    setMissingRef(reference);
    setQuoteOpen(true);
    if (mode === "install") {
      await refreshPrices();
    }
    requestAnimationFrame(() => {
      quoteRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  };

  const validateQuote = (): boolean => {
    const next: typeof formErrors = {};
    if (!name.trim()) {
      next.name = t("servicePage.estimate.errors.nameRequired");
    } else if (!isValidLeadName(name)) {
      next.name = t("servicePage.estimate.errors.nameInvalid");
    }
    if (!phone.trim()) {
      next.phone = t("servicePage.estimate.errors.phoneRequired");
    } else if (!isValidLeadPhone(phone)) {
      next.phone = t("servicePage.estimate.errors.phoneInvalid");
    }
    if (!email.trim()) {
      next.email = t("servicePage.estimate.errors.emailRequired");
    } else if (!isValidLeadEmail(email)) {
      next.email = t("servicePage.estimate.errors.emailInvalid");
    }
    if (!city.trim()) {
      next.city = t("servicePage.estimate.errors.cityRequired");
    }
    setFormErrors(next);
    return Object.keys(next).length === 0;
  };

  const doSubmitQuote = async () => {
    if (isSubmitting || sent) return;
    if (!validateQuote()) return;
    if (!turnstileToken) {
      // Sin token NO se bloquea en silencio (regla de Jose tras la
      // caza del 2026-12-16): aviso visible, reto relanzado y el
      // envío sale solo cuando el token llega.
      sendRequestedRef.current = true;
      setTurnstileNotice(true);
      turnstileRef.current?.reset();
      turnstileBoxRef.current?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
      return;
    }
    const current = quoteMode === "install" ? await refreshPrices() : items;
    const lead = composeSelfBuildLead(
      {
        items: current,
        ...(quoteMode === "install" ? { disks } : {}),
        propertyType,
        city: stripUnsafeChars(city),
        customerMessage: stripUnsafeChars(message),
        ...(quoteMode === "reference"
          ? { missingReference: stripUnsafeChars(missingRef) }
          : {}),
      },
      en ? "en" : "es",
    );
    setIsSubmitting(true);
    const result = await submitServiceLead(
      {
        name,
        email,
        phone,
        subject: lead.subject,
        service: lead.service,
        propertyType,
        message: lead.message,
        smsConsent,
      },
      turnstileToken,
    );
    setIsSubmitting(false);
    if (!result.ok) {
      turnstileRef.current?.reset();
      setTurnstileToken(null);
      if (result.status === 429 || result.code === "RATE_LIMIT") {
        toast.error(t("servicePage.estimate.errors.rateLimit"));
      } else if (result.code === "TURNSTILE") {
        toast.error(t("servicePage.estimate.errors.turnstileFailed"));
      } else {
        toast.error(t("servicePage.estimate.errors.generic"));
      }
      return;
    }
    measureOpenAiLeadCreated();
    try {
      window.sessionStorage.removeItem(SELF_BUILD_DRAFT_KEY);
    } catch {
      // Sin almacenamiento: nada que limpiar.
    }
    toast.success(t("contactPage.toastSent"));
    if (createAccount) {
      // El lead ya quedó guardado y avisado a Jose. El alta de la
      // cuenta va DESPUÉS y con un token fresco de Turnstile (el
      // del lead ya se consumió al verificarlo): se relanza el reto
      // y el alta sale sola cuando el token llega (efecto de abajo).
      // Si el reto no resuelve en 25 s, se pasa a la pantalla de
      // éxito con el aviso honesto de registro manual: el lead, que
      // es lo principal, ya está entregado.
      pendingRegistrationRef.current = true;
      setRegistering(true);
      setIsSubmitting(true);
      setTurnstileToken(null);
      turnstileRef.current?.reset();
      registrationTimerRef.current = setTimeout(() => {
        if (pendingRegistrationRef.current) {
          pendingRegistrationRef.current = false;
          setRegistrationResult("failed");
          setRegistering(false);
          setIsSubmitting(false);
          setSent(true);
        }
      }, 25000);
      return;
    }
    setSent(true);
  };

  /** Alta de la cuenta de cliente con el token fresco de Turnstile. */
  const postRegistration = async (token: string) => {
    try {
      const response = await fetch("/api/build-system/register-client", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          name,
          email,
          phone,
          locale,
          cf_turnstile_response: token,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        status?: string;
      };
      setRegistrationResult(
        response.ok && data.status === "created"
          ? "created"
          : response.ok && data.status === "exists"
            ? "exists"
            : "failed",
      );
    } catch {
      setRegistrationResult("failed");
    } finally {
      if (registrationTimerRef.current) {
        clearTimeout(registrationTimerRef.current);
        registrationTimerRef.current = null;
      }
      setRegistering(false);
      setIsSubmitting(false);
      setSent(true);
    }
  };

  const postRegistrationRef = useRef(postRegistration);
  useEffect(() => {
    postRegistrationRef.current = postRegistration;
  });
  useEffect(() => {
    if (turnstileToken && pendingRegistrationRef.current) {
      pendingRegistrationRef.current = false;
      void postRegistrationRef.current(turnstileToken);
    }
  }, [turnstileToken]);

  const doSubmitQuoteRef = useRef(doSubmitQuote);
  useEffect(() => {
    doSubmitQuoteRef.current = doSubmitQuote;
  });
  useEffect(() => {
    if (turnstileToken && sendRequestedRef.current) {
      sendRequestedRef.current = false;
      void doSubmitQuoteRef.current();
    }
  }, [turnstileToken]);

  const onQuoteSubmit = (event: FormEvent) => {
    event.preventDefault();
    void doSubmitQuote();
  };

  /* ------------------------------ Render: piezas ------------------------------ */

  const renderProductCard = (
    product: BuildSystemProduct,
    opts?: { similarTo?: string; wantedChannels?: number | null },
  ) => {
    const key = itemKey({
      productId: product.id,
      variantSku: product.defaultVariant?.sku,
    });
    const inBuild = itemByKey.get(key);
    const outOfStock = product.stock <= 0;
    const canAddDirectly = !product.hasVariants || product.defaultVariant;
    const channelDiff = opts?.similarTo
      ? similarChannelDifference(
          { channels: opts.wantedChannels ?? null },
          { channels: product.channels },
        )
      : null;
    return (
      <article
        key={`${product.id}-${opts?.similarTo ?? "std"}`}
        className="flex gap-3 rounded-2xl border border-border/70 bg-white p-3 shadow-sm sm:gap-4 sm:p-4"
      >
        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-[#f5f8fa] sm:h-24 sm:w-24">
          {product.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={product.imageUrl}
              alt={product.name}
              className="h-full w-full object-contain"
              loading="lazy"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-muted-foreground">
              <Package className="h-8 w-8" strokeWidth={1.5} aria-hidden />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            {product.brand}
          </p>
          <h3 className="mt-0.5 line-clamp-2 text-sm font-semibold leading-snug text-foreground">
            <Link
              href={`/products/${product.slug}`}
              className="transition hover:text-primary"
            >
              {product.name}
            </Link>
          </h3>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground">
            {product.defaultVariant?.sku ?? product.sku}
          </p>
          {product.defaultVariant ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("servicePage.selfBuild.search.defaultConfig")}
              {Object.values(product.defaultVariant.options).length > 0
                ? `: ${Object.values(product.defaultVariant.options).join(" · ")}`
                : ""}
            </p>
          ) : null}
          {channelDiff ? (
            <p className="mt-1 text-xs font-medium text-accent-foreground">
              {t("servicePage.selfBuild.search.channelsDifference")
                .replace("{similar}", String(channelDiff.similarChannels))
                .replace("{wanted}", String(channelDiff.wantedChannels))}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span
              className={cn(
                inter.className,
                "text-lg font-bold tabular-nums text-primary",
              )}
            >
              {formatMoney(product.price)}
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold",
                outOfStock
                  ? "bg-muted text-muted-foreground"
                  : "bg-primary/10 text-primary",
              )}
            >
              {outOfStock ? null : (
                <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
              )}
              {outOfStock
                ? t("servicePage.selfBuild.search.outOfStock")
                : t("servicePage.selfBuild.search.inStock")}
            </span>
          </div>
          <div className="mt-2.5">
            {inBuild ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-primary">
                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                  {t("servicePage.selfBuild.search.inYourBuild")} ×{inBuild.qty}
                </span>
                <div className="w-[190px] max-w-full [&>div]:max-w-full">
                  <CountStepper
                    value={String(inBuild.qty)}
                    onChange={(v) => setItemQty(key, v)}
                    includeNotSure={false}
                    notSureLabel=""
                    lessLabel={t("servicePage.estimate.details.lessLabel")}
                    moreLabel={t("servicePage.estimate.details.moreLabel")}
                  />
                </div>
              </div>
            ) : canAddDirectly ? (
              <Button
                type="button"
                onClick={() => addProduct(product, opts?.similarTo)}
                disabled={outOfStock}
                className="h-10 rounded-xl px-4 text-sm font-semibold"
              >
                <ShoppingCart className="mr-2 h-4 w-4" aria-hidden />
                {t("servicePage.selfBuild.search.add")}
              </Button>
            ) : (
              <Link
                href={`/products/${product.slug}`}
                className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-primary bg-white px-4 text-sm font-bold text-primary transition hover:bg-primary/[0.06]"
              >
                {t("servicePage.selfBuild.search.viewProduct")}
                <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden />
              </Link>
            )}
          </div>
        </div>
      </article>
    );
  };

  const similarBanner = (
    <div className="flex items-start gap-2.5 rounded-xl border border-secondary/50 bg-accent px-4 py-3 text-sm font-semibold leading-snug text-accent-foreground">
      <Info className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden />
      <p>{t("servicePage.selfBuild.search.similarNote")}</p>
    </div>
  );

  const quoteMissingButton = (reference: string) => (
    <button
      type="button"
      onClick={() => void openQuote("reference", reference)}
      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-primary bg-white px-5 text-sm font-bold text-primary transition hover:bg-primary/[0.06]"
    >
      <SendHorizontal className="h-4 w-4" aria-hidden />
      {t("servicePage.selfBuild.search.quoteMissing")}
    </button>
  );

  /* ------------------------------ Render: estados ------------------------------ */

  if (sent) {
    return (
      <div className="rounded-2xl border border-border/60 bg-card p-6 text-center shadow-soft sm:p-10">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/25">
          <CheckCircle2 className="h-7 w-7" strokeWidth={2} aria-hidden />
        </span>
        <h2
          className={cn(
            inter.className,
            "mt-4 text-xl font-bold text-foreground sm:text-2xl",
          )}
        >
          {t("servicePage.selfBuild.quote.successTitle")}
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
          {quoteMode === "reference"
            ? t("servicePage.selfBuild.quote.referenceSuccessDescription")
            : t("servicePage.selfBuild.quote.successDescription")}
        </p>
        {registrationResult ? (
          <p
            className={cn(
              "mx-auto mt-3 max-w-xl rounded-xl px-4 py-3 text-sm leading-relaxed",
              registrationResult === "failed"
                ? "bg-muted text-muted-foreground"
                : "border border-secondary/50 bg-accent text-accent-foreground",
            )}
          >
            {registrationResult === "created"
              ? t("servicePage.selfBuild.quote.accountCreated")
              : registrationResult === "exists"
                ? t("servicePage.selfBuild.quote.accountExists")
                : t("servicePage.selfBuild.quote.accountFailed")}
          </p>
        ) : null}
        <Button
          type="button"
          onClick={startOver}
          className="mt-6 h-11 rounded-xl px-5 text-sm font-semibold"
        >
          <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
          {t("servicePage.selfBuild.quote.buildAnother")}
        </Button>
      </div>
    );
  }

  if (!gatePassed) {
    return (
      <div className="rounded-2xl border border-border/60 bg-card p-6 shadow-soft sm:p-8">
        <style>{PRINT_CSS}</style>
        <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/20">
          <Search className="h-6 w-6" strokeWidth={2} aria-hidden />
        </span>
        <h2
          className={cn(
            inter.className,
            "mt-4 text-xl font-bold text-foreground sm:text-2xl",
          )}
        >
          {t("servicePage.selfBuild.gate.title")}
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
          {t("servicePage.selfBuild.gate.description")}
        </p>
        {/* La condición de la vía, en la franja dorada de la marca. */}
        <p className="mt-4 flex items-start gap-2 rounded-xl border border-secondary/50 bg-accent px-4 py-3 text-sm font-bold leading-snug text-accent-foreground">
          <TriangleAlert
            className="mt-0.5 h-4 w-4 shrink-0"
            strokeWidth={2.5}
            aria-hidden
          />
          {t("servicePage.selfBuild.gate.condition")}
        </p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button
            type="button"
            onClick={() => setGatePassed(true)}
            className="h-11 rounded-xl px-5 text-sm font-semibold"
          >
            {t("servicePage.selfBuild.gate.confirm")}
            <ArrowRight className="ml-2 h-4 w-4" strokeWidth={2.5} aria-hidden />
          </Button>
          <Link
            href="/services/arma-tu-sistema#asistente-guiado"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-primary bg-white px-5 text-sm font-bold text-primary transition hover:bg-primary/[0.06]"
          >
            <Compass className="h-4 w-4" aria-hidden />
            {t("servicePage.selfBuild.gate.toWizardCta")}
          </Link>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          {t("servicePage.selfBuild.gate.toWizard")}
        </p>
      </div>
    );
  }

  /* ------------------------------ Render: principal ------------------------------ */

  const referenceLike = looksLikeReference(search.query);
  const showMatchesAsSimilars =
    search.status === "done" &&
    !search.exact &&
    referenceLike &&
    search.matches.length > 0;
  const showNotFound =
    search.status === "done" &&
    !search.exact &&
    search.matches.length === 0 &&
    search.similars.length === 0;

  const scopeChips: Array<{ value: ScopeValue; label: string }> = [
    { value: "all", label: t("servicePage.selfBuild.search.familyAll") },
    { value: "camaras", label: t("servicePage.selfBuild.search.familyCameras") },
    { value: "alarmas", label: t("servicePage.selfBuild.search.familyAlarms") },
    { value: "acceso", label: t("servicePage.selfBuild.search.familyAccess") },
  ];

  const browseTabs: Array<{ value: BrowseTab; label: string }> = [
    { value: "grabadores", label: t("servicePage.selfBuild.browse.tabRecorders") },
    { value: "camaras", label: t("servicePage.selfBuild.browse.tabCameras") },
    { value: "kits", label: t("servicePage.selfBuild.browse.tabKits") },
    { value: "discos", label: t("servicePage.selfBuild.browse.tabDrives") },
    { value: "accesorios", label: t("servicePage.selfBuild.browse.tabAccessories") },
  ];

  const fieldError = (field: keyof typeof formErrors) =>
    formErrors[field] ? (
      <p role="alert" className="text-xs font-medium text-destructive">
        {formErrors[field]}
      </p>
    ) : null;

  const shareText = composeSelfBuildShareText(items, en ? "en" : "es", disks);
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  return (
    <div>
      <style>{PRINT_CSS}</style>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Columna de búsqueda y navegación */}
        <div className="space-y-6">
          <section className="rounded-2xl border border-border/60 bg-card p-4 shadow-soft sm:p-5">
            <form onSubmit={onSearchSubmit}>
              <Label htmlFor="self-build-search">
                {t("servicePage.selfBuild.search.label")}
              </Label>
              <div className="mt-2 flex gap-2">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <input
                    id="self-build-search"
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("servicePage.selfBuild.search.placeholder")}
                    autoComplete="off"
                    className={cn(INPUT_CLASS, "pl-9")}
                  />
                </div>
                <Button
                  type="submit"
                  className="h-11 shrink-0 rounded-xl px-4 text-sm font-semibold"
                >
                  {t("servicePage.selfBuild.search.button")}
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {scopeChips.map((chip) => (
                  <button
                    key={chip.value}
                    type="button"
                    onClick={() => setScope(chip.value)}
                    aria-pressed={scope === chip.value}
                    className={cn(
                      "min-h-[40px] rounded-full border px-3.5 py-2 text-sm font-semibold transition",
                      scope === chip.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border/80 bg-white text-foreground hover:border-primary/40",
                    )}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </form>

            <div className="mt-4 space-y-3">
              {search.status === "loading" ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {t("servicePage.selfBuild.search.searching")}
                </p>
              ) : null}
              {search.status === "error" ? (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {t("servicePage.selfBuild.search.searchError")}
                </p>
              ) : null}

              {search.status === "done" && search.exact ? (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-foreground">
                    {t("servicePage.selfBuild.search.exactTitle")}
                  </h3>
                  {renderProductCard(search.exact)}
                  {search.exact.stock <= 0 && search.similars.length > 0 ? (
                    <div className="space-y-3 pt-1">
                      {similarBanner}
                      <h4 className="text-sm font-bold text-foreground">
                        {t("servicePage.selfBuild.search.similarTitle")}
                      </h4>
                      {search.similars.map((p) =>
                        renderProductCard(p, {
                          similarTo: search.exact?.sku,
                          wantedChannels: search.exact?.channels,
                        }),
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {search.status === "done" &&
              !search.exact &&
              search.matches.length > 0 ? (
                <div className="space-y-3">
                  {showMatchesAsSimilars ? (
                    <>
                      {similarBanner}
                      <h3 className="text-sm font-bold text-foreground">
                        {t("servicePage.selfBuild.search.similarTitle")}
                      </h3>
                    </>
                  ) : (
                    <h3 className="text-sm font-bold text-foreground">
                      {t("servicePage.selfBuild.search.resultsTitle")}
                    </h3>
                  )}
                  {search.matches.map((p) =>
                    renderProductCard(
                      p,
                      showMatchesAsSimilars
                        ? { similarTo: search.query }
                        : undefined,
                    ),
                  )}
                  {showMatchesAsSimilars ? (
                    <div>{quoteMissingButton(search.query)}</div>
                  ) : null}
                </div>
              ) : null}

              {search.status === "done" &&
              search.exact &&
              search.matches.length > 0 ? (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-foreground">
                    {t("servicePage.selfBuild.search.resultsTitle")}
                  </h3>
                  {search.matches.map((p) => renderProductCard(p))}
                </div>
              ) : null}

              {search.status === "done" &&
              !search.exact &&
              search.matches.length === 0 &&
              search.similars.length > 0 ? (
                <div className="space-y-3">
                  {similarBanner}
                  <h3 className="text-sm font-bold text-foreground">
                    {t("servicePage.selfBuild.search.similarTitle")}
                  </h3>
                  {search.similars.map((p) =>
                    renderProductCard(p, { similarTo: search.query }),
                  )}
                  <div>{quoteMissingButton(search.query)}</div>
                </div>
              ) : null}

              {showNotFound ? (
                <div className="space-y-3 rounded-xl border border-border/70 bg-muted/40 px-4 py-4">
                  <h3 className="text-sm font-bold text-foreground">
                    {t("servicePage.selfBuild.search.notFoundTitle")}
                  </h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {t("servicePage.selfBuild.search.notFoundDescription")}
                  </p>
                  {quoteMissingButton(search.query)}
                </div>
              ) : null}
            </div>
          </section>

          {/* Navegación por categorías (solo cámaras, como pidió Jose) */}
          <section className="rounded-2xl border border-border/60 bg-card p-4 shadow-soft sm:p-5">
            <h3
              className={cn(inter.className, "text-base font-bold text-foreground")}
            >
              {t("servicePage.selfBuild.browse.title")}
            </h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {browseTabs.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setBrowseTab(tab.value)}
                  aria-pressed={browseTab === tab.value}
                  className={cn(
                    "min-h-[40px] rounded-full border px-3.5 py-2 text-sm font-semibold transition",
                    browseTab === tab.value
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border/80 bg-white text-foreground hover:border-primary/40",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            {browseTab === "discos" ? (
              <div className="mt-4">
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {t("servicePage.selfBuild.browse.disksNote")}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {SELF_BUILD_DISK_OPTIONS.map((option) => {
                    const line = disks.find((d) => d.tb === option.tb);
                    return (
                      <div
                        key={option.tb}
                        className="rounded-xl border border-border/60 bg-white p-3"
                      >
                        <p
                          className={cn(
                            inter.className,
                            "text-base font-bold text-foreground",
                          )}
                        >
                          {option.tb} TB
                        </p>
                        <p className="text-sm font-semibold text-primary">
                          {formatMoney(option.price)}
                        </p>
                        {line ? (
                          <div className="mt-2 [&>div]:max-w-full">
                            <CountStepper
                              value={String(line.qty)}
                              onChange={(v) => setDiskQty(option.tb, v)}
                              includeNotSure={false}
                              notSureLabel=""
                              lessLabel={t(
                                "servicePage.estimate.details.lessLabel",
                              )}
                              moreLabel={t(
                                "servicePage.estimate.details.moreLabel",
                              )}
                            />
                          </div>
                        ) : (
                          <Button
                            type="button"
                            onClick={() => addDisk(option.tb)}
                            className="mt-2 h-9 w-full rounded-lg text-[13px] font-semibold"
                          >
                            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                            {t("servicePage.selfBuild.search.add")}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
            <div className="mt-4 space-y-3">
              {browseProducts.map((p) => renderProductCard(p))}
              {!browseLoading && browseProducts.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("servicePage.selfBuild.browse.empty")}
                </p>
              ) : null}
              {browseLoading ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {t("servicePage.selfBuild.browse.loading")}
                </p>
              ) : null}
              {browseProducts.length < browseTotal ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    void loadBrowse(browseTab, browsePage + 1, true)
                  }
                  disabled={browseLoading}
                  className="h-11 w-full rounded-xl text-sm font-semibold"
                >
                  {t("servicePage.selfBuild.browse.loadMore")}
                </Button>
              ) : null}
            </div>
            )}
          </section>
        </div>

        {/* Panel de la lista armada */}
        <aside
          ref={panelRef}
          id="tu-sistema"
          className="rounded-2xl border border-border/60 bg-card p-4 shadow-soft sm:p-5 lg:sticky lg:top-24"
        >
          <div className="flex items-center justify-between gap-2">
            <h3
              className={cn(inter.className, "text-base font-bold text-foreground")}
            >
              {t("servicePage.selfBuild.build.title")}
            </h3>
            {items.length > 0 || disks.length > 0 ? (
              <button
                type="button"
                onClick={onStartOverTap}
                aria-live="polite"
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition",
                  confirmingStartOver
                    ? "bg-destructive text-destructive-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                {confirmingStartOver
                  ? t("servicePage.build.startOverConfirm")
                  : t("servicePage.build.startOver")}
              </button>
            ) : null}
          </div>

          {items.length === 0 && disks.length === 0 ? (
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              {t("servicePage.selfBuild.build.empty")}
            </p>
          ) : (
            <>
              <ul className="mt-3 space-y-3">
                {items.map((item) => {
                  const key = itemKey(item);
                  return (
                    <li
                      key={key}
                      className="rounded-xl border border-border/60 bg-white p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                            {item.name}
                          </p>
                          <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                            {item.sku}
                          </p>
                          {item.similarTo ? (
                            <p className="mt-1 text-xs font-semibold text-accent-foreground">
                              {t("servicePage.selfBuild.print.similarMark").replace(
                                "{ref}",
                                item.similarTo,
                              )}
                            </p>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItem(key)}
                          aria-label={`${t("servicePage.selfBuild.build.remove")}: ${item.sku}`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                      <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
                        <div className="w-[168px] max-w-full [&>div]:max-w-full">
                          <CountStepper
                            value={String(item.qty)}
                            onChange={(v) => setItemQty(key, v)}
                            includeNotSure={false}
                            notSureLabel=""
                            lessLabel={t("servicePage.estimate.details.lessLabel")}
                            moreLabel={t("servicePage.estimate.details.moreLabel")}
                          />
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-muted-foreground">
                            {formatMoney(item.unitPrice)}{" "}
                            {en ? "each" : "c/u"}
                          </p>
                          <p
                            className={cn(
                              inter.className,
                              "text-base font-bold tabular-nums text-foreground",
                            )}
                          >
                            {formatMoney(item.unitPrice * item.qty)}
                          </p>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {disks.length > 0 ? (
                <>
                  <ul className="mt-3 space-y-3">
                    {disks.map((disk) => {
                      const price = diskOptionPrice(disk.tb) ?? 0;
                      return (
                        <li
                          key={`disk-${disk.tb}`}
                          className="rounded-xl border border-border/60 bg-white p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                              {diskLineName(disk.tb, en ? "en" : "es")}
                            </p>
                            <button
                              type="button"
                              onClick={() => removeDisk(disk.tb)}
                              aria-label={`${t("servicePage.selfBuild.build.remove")}: ${disk.tb} TB`}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden />
                            </button>
                          </div>
                          <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
                            <div className="w-[168px] max-w-full [&>div]:max-w-full">
                              <CountStepper
                                value={String(disk.qty)}
                                onChange={(v) => setDiskQty(disk.tb, v)}
                                includeNotSure={false}
                                notSureLabel=""
                                lessLabel={t(
                                  "servicePage.estimate.details.lessLabel",
                                )}
                                moreLabel={t(
                                  "servicePage.estimate.details.moreLabel",
                                )}
                              />
                            </div>
                            <div className="text-right">
                              <p className="text-xs text-muted-foreground">
                                {formatMoney(price)} {en ? "each" : "c/u"}
                              </p>
                              <p
                                className={cn(
                                  inter.className,
                                  "text-base font-bold tabular-nums text-foreground",
                                )}
                              >
                                {formatMoney(price * disk.qty)}
                              </p>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-3 flex items-start gap-2 rounded-xl border border-secondary/50 bg-accent px-3.5 py-2.5 text-[13px] font-medium leading-snug text-accent-foreground">
                    <Info
                      className="mt-0.5 h-4 w-4 shrink-0"
                      strokeWidth={2.5}
                      aria-hidden
                    />
                    {t("servicePage.selfBuild.build.disksNote")}
                  </p>
                </>
              ) : null}

              {capacityWarning ? (
                <p className="mt-3 flex items-start gap-2 rounded-xl border border-secondary/50 bg-accent px-3.5 py-2.5 text-[13px] font-medium leading-snug text-accent-foreground">
                  <Info
                    className="mt-0.5 h-4 w-4 shrink-0"
                    strokeWidth={2.5}
                    aria-hidden
                  />
                  {t("servicePage.selfBuild.build.compatWarning")
                    .replace("{cameras}", String(capacityWarning.cameras))
                    .replace("{capacity}", String(capacityWarning.capacity))}
                </p>
              ) : null}

              <div className="mt-4 border-t border-border/60 pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {t("servicePage.selfBuild.build.totalLabel")}
                  </span>
                  <span
                    className={cn(
                      inter.className,
                      "text-2xl font-bold tabular-nums text-primary",
                    )}
                  >
                    {formatMoney(total)}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {t("servicePage.selfBuild.build.installPending")}
                </p>
              </div>

              <div className="mt-4 space-y-2">
                <Button
                  type="button"
                  onClick={() => void onBuy()}
                  disabled={buying || items.length === 0}
                  aria-busy={buying}
                  className="h-11 w-full rounded-xl text-sm font-semibold"
                >
                  {buying ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                      {t("servicePage.selfBuild.build.buying")}
                    </>
                  ) : (
                    <>
                      <ShoppingCart className="mr-2 h-4 w-4" aria-hidden />
                      {t("servicePage.selfBuild.build.buy")}
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void openQuote("install")}
                  className="h-11 w-full rounded-xl border-2 border-primary text-sm font-bold text-primary hover:bg-primary/[0.06] hover:text-primary"
                >
                  <SendHorizontal className="mr-2 h-4 w-4" aria-hidden />
                  {t("servicePage.selfBuild.build.quote")}
                </Button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-white px-3 text-[13px] font-semibold text-foreground transition hover:border-primary/40 hover:text-primary"
                  >
                    <Printer className="h-4 w-4" aria-hidden />
                    {t("servicePage.selfBuild.print.button")}
                  </button>
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-white px-3 text-[13px] font-semibold text-foreground transition hover:border-primary/40 hover:text-primary"
                  >
                    <Share2 className="h-4 w-4" aria-hidden />
                    {t("servicePage.selfBuild.print.shareWhatsApp")}
                  </a>
                </div>
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Barra fija móvil con el total siempre visible */}
      {items.length > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-white/95 px-4 py-2.5 shadow-[0_-4px_20px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t("servicePage.selfBuild.build.totalLabel")}
              </p>
              <p
                className={cn(
                  inter.className,
                  "text-lg font-bold tabular-nums leading-tight text-primary",
                )}
              >
                {formatMoney(total)}
              </p>
            </div>
            <a
              href="#tu-sistema"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
            >
              {t("servicePage.selfBuild.build.title")} ({items.length})
              <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden />
            </a>
          </div>
        </div>
      ) : null}

      {/* Formulario de cotización (mismo estándar del formulario de estimado) */}
      {quoteOpen ? (
        <div
          ref={quoteRef}
          className="mt-6 scroll-mt-24 rounded-2xl border border-border/60 bg-card p-4 shadow-soft sm:p-6"
        >
          <h3
            className={cn(inter.className, "text-lg font-bold text-foreground")}
          >
            {quoteMode === "reference"
              ? t("servicePage.selfBuild.quote.referenceTitle")
              : t("servicePage.selfBuild.quote.title")}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {quoteMode === "reference"
              ? t("servicePage.selfBuild.quote.referenceDescription")
              : t("servicePage.selfBuild.quote.description")}
          </p>
          {quoteMode === "reference" ? (
            <p className="mt-3 rounded-xl border border-secondary/50 bg-accent px-4 py-3 text-sm font-semibold text-accent-foreground">
              {en ? "Reference: " : "Referencia: "}
              <span className="font-mono">{missingRef}</span>
            </p>
          ) : null}
          <form onSubmit={onQuoteSubmit} className="mt-4 space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="self-build-name">
                  {t("servicePage.estimate.nameLabel")}
                </Label>
                <input
                  id="self-build-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("servicePage.estimate.namePlaceholder")}
                  autoComplete="name"
                  className={cn(INPUT_CLASS, formErrors.name && ERROR_CLASS)}
                />
                {fieldError("name")}
              </div>
              <div className="space-y-2">
                <Label htmlFor="self-build-phone">
                  {t("servicePage.estimate.phoneLabel")}
                </Label>
                <input
                  id="self-build-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t("servicePage.estimate.phonePlaceholder")}
                  autoComplete="tel"
                  className={cn(INPUT_CLASS, formErrors.phone && ERROR_CLASS)}
                />
                {fieldError("phone")}
              </div>
              <div className="space-y-2">
                <Label htmlFor="self-build-email">
                  {t("servicePage.estimate.emailLabel")}
                </Label>
                <input
                  id="self-build-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("servicePage.estimate.emailPlaceholder")}
                  autoComplete="email"
                  className={cn(INPUT_CLASS, formErrors.email && ERROR_CLASS)}
                />
                {fieldError("email")}
              </div>
              <div className="space-y-2">
                <Label htmlFor="self-build-city">
                  {t("servicePage.estimate.cityLabel")}
                </Label>
                <input
                  id="self-build-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder={t("servicePage.estimate.cityPlaceholder")}
                  autoComplete="address-level2"
                  className={cn(INPUT_CLASS, formErrors.city && ERROR_CLASS)}
                />
                {fieldError("city")}
              </div>
            </div>

            <div className="space-y-2">
              <Label>{t("servicePage.estimate.propertyLabel")}</Label>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    {
                      value: "residencial" as ContactPropertyTypeValue,
                      label: t("servicePage.estimate.propertyHome"),
                    },
                    {
                      value: "comercial" as ContactPropertyTypeValue,
                      label: t("servicePage.estimate.propertyBusiness"),
                    },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setPropertyType(option.value)}
                    aria-pressed={propertyType === option.value}
                    className={cn(
                      "min-h-[44px] rounded-full border px-4 py-2.5 text-sm font-semibold transition",
                      propertyType === option.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border/80 bg-white text-foreground hover:border-primary/40",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="self-build-message">
                {t("servicePage.estimate.messageLabel")}
              </Label>
              <textarea
                id="self-build-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={isSubmitting}
                maxLength={1200}
                className={TEXTAREA_CLASS}
                placeholder={t("servicePage.estimate.messagePlaceholder")}
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
              <input
                type="checkbox"
                checked={smsConsent}
                onChange={(e) => setSmsConsent(e.target.checked)}
                disabled={isSubmitting}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-primary"
              />
              <span>{t("contactPage.smsConsentLabel")}</span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
              <input
                type="checkbox"
                checked={createAccount}
                onChange={(e) => setCreateAccount(e.target.checked)}
                disabled={isSubmitting}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-primary"
              />
              <span>{t("servicePage.selfBuild.quote.createAccountLabel")}</span>
            </label>

            {registering ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                {t("servicePage.selfBuild.quote.registeringAccount")}
              </p>
            ) : null}

            <div ref={turnstileBoxRef}>
              <TurnstileFit
                key={turnstileEpoch}
                ref={turnstileRef}
                siteKey={TURNSTILE_SITE_KEY}
                onSuccess={(token) => {
                  setTurnstileToken(token);
                  setTurnstileFailed(false);
                  setTurnstileNotice(false);
                }}
                onExpire={() => {
                  setTurnstileToken(null);
                  turnstileRef.current?.reset();
                }}
                onError={() => {
                  setTurnstileToken(null);
                  setTurnstileFailed(true);
                }}
                options={{
                  theme: "light",
                  language: locale === "es" ? "es" : "en",
                  size: "flexible",
                }}
              />
              {!turnstileToken && (turnstileFailed || turnstileNotice) ? (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-secondary/60 bg-accent px-4 py-3 text-sm text-accent-foreground"
                >
                  <p>{t("servicePage.estimate.errors.turnstilePending")}</p>
                  <button
                    type="button"
                    onClick={retryTurnstile}
                    className="mt-2 font-semibold text-primary underline underline-offset-2"
                  >
                    {t("servicePage.estimate.errors.turnstileRetry")}
                  </button>
                </div>
              ) : null}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button
                type="submit"
                className="h-11 rounded-xl px-6 text-sm font-semibold"
                disabled={isSubmitting}
                aria-busy={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    {t("servicePage.estimate.sending")}
                  </>
                ) : (
                  <>
                    <SendHorizontal className="mr-2 h-4 w-4" aria-hidden />
                    {t("servicePage.selfBuild.quote.submit")}
                  </>
                )}
              </Button>
              <button
                type="button"
                onClick={() => setQuoteOpen(false)}
                className="inline-flex h-11 items-center justify-center px-4 text-sm font-semibold text-muted-foreground transition hover:text-foreground"
              >
                {t("servicePage.selfBuild.quote.backToBuild")}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Hoja de cotización imprimible (fuera de pantalla; solo papel/PDF) */}
      {items.length > 0 ? (
        <div
          id="self-build-quote-sheet"
          aria-hidden
          className="pointer-events-none fixed -left-[9999px] top-0 w-[760px] bg-white text-[#2a2c30]"
        >
          <div className="border-b-4 border-primary pb-4">
            <div className="flex items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logos/logo.png"
                alt={SITE_BRAND_NAME}
                className="h-14 w-auto"
              />
              <div>
                <p className="text-xl font-bold" translate="no">
                  {SITE_BRAND_NAME}
                </p>
                <p className="text-sm text-[#6e7073]">
                  {SITE_CONTACT_ADDRESS} · {SITE_CONTACT_PHONE_DISPLAY}
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-baseline justify-between pt-4">
            <h2 className="text-lg font-bold text-primary">
              {t("servicePage.selfBuild.print.sheetTitle")}
            </h2>
            <p className="text-sm text-[#6e7073]">
              {t("servicePage.selfBuild.print.issuedOn")}:{" "}
              {new Intl.DateTimeFormat(en ? "en-US" : "es-US", {
                dateStyle: "long",
              }).format(new Date())}
            </p>
          </div>
          <table className="mt-4 w-full border-collapse text-sm">
            <thead>
              <tr className="bg-[#eef0f4] text-left">
                <th className="border border-[#d8d8d9] px-2.5 py-2 font-bold">
                  {t("servicePage.selfBuild.print.colReference")}
                </th>
                <th className="border border-[#d8d8d9] px-2.5 py-2 font-bold">
                  {t("servicePage.selfBuild.print.colProduct")}
                </th>
                <th className="border border-[#d8d8d9] px-2.5 py-2 text-center font-bold">
                  {t("servicePage.selfBuild.print.colQty")}
                </th>
                <th className="border border-[#d8d8d9] px-2.5 py-2 text-right font-bold">
                  {t("servicePage.selfBuild.print.colUnit")}
                </th>
                <th className="border border-[#d8d8d9] px-2.5 py-2 text-right font-bold">
                  {t("servicePage.selfBuild.print.colSubtotal")}
                </th>
              </tr>
            </thead>
            <tbody>
              {quoteSheetRows(items, disks, en ? "en" : "es").map((row) => (
                <tr key={`${row.sku}-${row.name}-${row.variantSku ?? ""}`}>
                  <td className="border border-[#d8d8d9] px-2.5 py-2 font-mono text-xs">
                    {row.sku || "—"}
                  </td>
                  <td className="border border-[#d8d8d9] px-2.5 py-2">
                    {row.name}
                    {row.variantSku ? (
                      <span className="block text-xs text-[#6e7073]">
                        {t("servicePage.selfBuild.print.defaultConfig")}:{" "}
                        {row.variantSku}
                      </span>
                    ) : null}
                    {row.similarTo ? (
                      <span className="block text-xs font-semibold text-[#8a6d38]">
                        {t("servicePage.selfBuild.print.similarMark").replace(
                          "{ref}",
                          row.similarTo,
                        )}
                      </span>
                    ) : null}
                  </td>
                  <td className="border border-[#d8d8d9] px-2.5 py-2 text-center tabular-nums">
                    {row.qty}
                  </td>
                  <td className="border border-[#d8d8d9] px-2.5 py-2 text-right tabular-nums">
                    {formatMoney(row.unitPrice)}
                  </td>
                  <td className="border border-[#d8d8d9] px-2.5 py-2 text-right tabular-nums font-semibold">
                    {formatMoney(row.subtotal)}
                  </td>
                </tr>
              ))}
              <tr>
                <td
                  colSpan={4}
                  className="border border-[#d8d8d9] bg-[#eef0f4] px-2.5 py-2.5 text-right font-bold text-primary"
                >
                  {t("servicePage.selfBuild.print.totalLabel")}
                </td>
                <td className="border border-[#d8d8d9] bg-[#eef0f4] px-2.5 py-2.5 text-right text-base font-bold tabular-nums text-primary">
                  {formatMoney(total)}
                </td>
              </tr>
            </tbody>
          </table>
          <div className="mt-4 border-t-2 border-secondary pt-3 text-sm">
            <p className="font-bold">
              {t("servicePage.selfBuild.print.footerInstall")}
            </p>
            <p className="mt-1 text-[#6e7073]">
              {t("servicePage.selfBuild.print.footerPrices")}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
