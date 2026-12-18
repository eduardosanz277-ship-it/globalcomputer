"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Camera,
  ChevronDown,
  ImagePlus,
  Loader2,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { translations } from "@/components/i18n/translations";
import { formatUsd } from "@/components/store/store-cart-format";
import { appendPhotoWithCenterCrops } from "@/lib/chat/image-variants";
import { cn } from "@/utils/cn";

/**
 * Chatbot de la tienda: botón flotante y panel presentes en todas las
 * secciones públicas. Habla con /api/chat (texto) y /api/image-search
 * (foto); el conocimiento y los precios viven en el servidor, aquí solo
 * se renderiza lo que la API devuelve.
 */

type ChatCard = {
  id: string;
  name: string;
  sku: string;
  brand: string;
  price: number;
  url: string;
  imageUrl: string | null;
  similarity?: number;
  highlights?: string[];
  /**
   * Configuración exacta resuelta por el servidor cuando el cliente
   * pidió una cantidad de cámaras: el precio de la tarjeta ya es el
   * de esa configuración y la línea se muestra en la tarjeta.
   */
  config?: { cameras: number; hardDrive: string; variantSku: string };
};

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  products?: ChatCard[];
  whatsappUrl?: string;
  photoPreview?: string;
};

const SESSION_KEY = "gc-chat-session";
const TRANSCRIPT_KEY = "gc-chat-transcript";
const WHATSAPP_BASE = "https://wa.me/17863951076";
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const CARDS_PREVIEW = 6;

function shouldShowChat(pathname: string | null): boolean {
  if (!pathname) return true;
  if (pathname.startsWith("/admin")) return false;
  if (pathname.startsWith("/profile")) return false;
  if (pathname.startsWith("/login")) return false;
  if (pathname.startsWith("/register")) return false;
  return true;
}

function newSessionId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `chat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Icono del asistente elegido por Jose: burbuja de chat blanca con la
 * cara de un búho (ojos de lente concéntricos y pico naranja) sobre el
 * azul del sitio. SVG vectorial para que se vea nítido a cualquier
 * tamaño; se usa en el botón lanzador y en la cabecera del panel.
 */
function OwlChatIcon({ className }: { className?: string }) {
  const eye = (cx: number) => (
    <g key={cx}>
      <circle cx={cx} cy={25} r={9.8} fill="#2b2b2b" />
      <circle cx={cx} cy={25} r={8.3} fill="#8f9296" />
      <circle cx={cx} cy={25} r={6.5} fill="#4a86d8" />
      <circle cx={cx} cy={25} r={3.9} fill="#202124" />
      <circle cx={cx + 1.7} cy={23.3} r={1.35} fill="#ffffff" />
    </g>
  );
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden
      focusable="false"
    >
      <path
        d="M18 7 H46 A11 11 0 0 1 57 18 V34 A11 11 0 0 1 46 45 H37 L27.6 54.4 Q26.2 56 25.7 54.2 L26.1 45 H18 A11 11 0 0 1 7 34 V18 A11 11 0 0 1 18 7 Z"
        fill="#ffffff"
      />
      {eye(22)}
      {eye(42)}
      <path d="M29.9 32.5 H34.1 L32 36.1 Z" fill="#f5a623" />
    </svg>
  );
}

/**
 * Render seguro del texto de los mensajes: el modelo puede emitir algo
 * de markdown y antes se mostraba crudo (asteriscos y URLs escritas).
 * Aquí se convierte a nodos React (nunca HTML inyectado): negrita real,
 * enlaces tappables sin imprimir la URL, y las URLs sueltas de producto
 * se convierten en un enlace «Ver producto» porque la tarjeta ya lleva
 * el destino. El globo usa overflow-wrap:anywhere, así ninguna cadena
 * larga sin espacios puede salirse del cuadro.
 */
const INLINE_RE =
  /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*|(https?:\/\/[^\s<]+)/g;

function isProductUrl(url: string): boolean {
  try {
    return new URL(url).pathname.startsWith("/products/");
  } catch {
    return false;
  }
}

function renderInline(
  text: string,
  keyPrefix: string,
  productLinkLabel: string,
  fromUser: boolean,
): ReactNode[] {
  const linkClass = fromUser
    ? "font-semibold underline underline-offset-2"
    : "font-semibold text-primary underline underline-offset-2 transition hover:text-primary/80";
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let counter = 0;
  let match: RegExpExecArray | null;
  INLINE_RE.lastIndex = 0;
  while ((match = INLINE_RE.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const key = `${keyPrefix}-${counter++}`;
    if (match[1] !== undefined && match[2] !== undefined) {
      nodes.push(
        <a
          key={key}
          href={match[2]}
          target="_blank"
          rel="noreferrer"
          className={linkClass}
        >
          {match[1]}
        </a>,
      );
    } else if (match[3] !== undefined) {
      nodes.push(
        <strong key={key} className="font-semibold">
          {match[3]}
        </strong>,
      );
    } else if (match[4] !== undefined) {
      nodes.push(<em key={key}>{match[4]}</em>);
    } else if (match[5] !== undefined) {
      const url = match[5].replace(/[).,;:]+$/, "");
      const trailing = match[5].slice(url.length);
      nodes.push(
        <a
          key={key}
          href={url}
          target="_blank"
          rel="noreferrer"
          className={linkClass}
        >
          {isProductUrl(url) ? productLinkLabel : url}
        </a>,
      );
      if (trailing) nodes.push(trailing);
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function RichText({
  content,
  productLinkLabel,
  fromUser,
}: {
  content: string;
  productLinkLabel: string;
  fromUser: boolean;
}) {
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];
  const flushList = (key: string) => {
    if (listItems.length === 0) return;
    const items = listItems;
    listItems = [];
    blocks.push(
      <ul key={key} className="list-disc space-y-1 pl-5">
        {items.map((item, i) => (
          <li key={i}>
            {renderInline(item, `${key}-${i}`, productLinkLabel, fromUser)}
          </li>
        ))}
      </ul>,
    );
  };
  content.split("\n").forEach((rawLine, index) => {
    const line = rawLine.trim();
    const listMatch = line.match(/^[-•]\s+(.*)$/);
    if (listMatch) {
      listItems.push(listMatch[1]);
      return;
    }
    flushList(`list-${index}`);
    if (!line) return;
    // Formato viejo: una línea «Enlace: …» se queda solo con el enlace.
    const labelMatch = line.match(/^(?:enlace|link)\s*:\s*(.*)$/i);
    const text = labelMatch ? labelMatch[1] : line;
    if (!text) return;
    // «[Ver producto]» sin URL (quedó en otra línea): texto plano, la
    // tarjeta que sigue al mensaje ya lleva el enlace real.
    const bracketOnly = text.match(/^\[([^\]]+)\]$/);
    blocks.push(
      <p key={`p-${index}`}>
        {bracketOnly
          ? bracketOnly[1]
          : renderInline(text, `p-${index}`, productLinkLabel, fromUser)}
      </p>,
    );
  });
  flushList("list-end");
  return <div className="space-y-2">{blocks}</div>;
}

function ProductCards({
  cards,
  expanded,
  onExpand,
  viewMoreLabel,
}: {
  cards: ChatCard[];
  expanded: boolean;
  onExpand: () => void;
  viewMoreLabel: string;
}) {
  const { locale } = useI18n();
  const visible = expanded ? cards : cards.slice(0, CARDS_PREVIEW);
  return (
    <div className="mt-2 space-y-2">
      {visible.map((card) => (
        <Link
          key={card.id}
          href={card.url}
          className="flex gap-3 rounded-xl border border-border bg-card p-2 transition hover:border-primary/40"
        >
          <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted">
            {card.imageUrl ? (
              <Image
                src={card.imageUrl}
                alt=""
                fill
                sizes="56px"
                className="object-cover"
              />
            ) : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold leading-snug text-foreground">
              {card.name}
            </span>
            <span className="block text-[11px] text-muted-foreground">
              {card.brand} · SKU {card.sku}
              {typeof card.similarity === "number"
                ? ` · ${Math.round(card.similarity * 100)}%`
                : ""}
            </span>
            {card.highlights && card.highlights.length > 0 ? (
              <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                {card.highlights.join(" · ")}
              </span>
            ) : null}
            <span className="mt-0.5 block text-[13px] font-bold text-primary">
              {formatUsd(card.price)}
            </span>
            {card.config ? (
              <span className="block text-[11px] font-medium text-muted-foreground">
                {card.config.cameras}{" "}
                {locale === "en" ? "cameras" : "cámaras"} ·{" "}
                {card.config.hardDrive === "No Hard Drive"
                  ? locale === "en"
                    ? "No hard drive"
                    : "Sin disco duro"
                  : `${locale === "en" ? "Hard drive" : "Disco"} ${card.config.hardDrive}`}
              </span>
            ) : null}
          </span>
        </Link>
      ))}
      {!expanded && cards.length > CARDS_PREVIEW ? (
        <button
          type="button"
          onClick={onExpand}
          className="flex w-full items-center justify-center gap-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-primary transition hover:border-primary/40"
        >
          {viewMoreLabel} ({cards.length - CARDS_PREVIEW})
          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

export function StoreChatWidget() {
  const { t, locale } = useI18n();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [photoMenuOpen, setPhotoMenuOpen] = useState(false);
  const [expandedMsgs, setExpandedMsgs] = useState<Set<number>>(new Set());
  const sessionRef = useRef<string>("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // Sesión y transcripción persistentes entre secciones.
  useEffect(() => {
    let session = window.localStorage.getItem(SESSION_KEY);
    if (!session) {
      session = newSessionId();
      window.localStorage.setItem(SESSION_KEY, session);
    }
    sessionRef.current = session;
    try {
      const raw = window.localStorage.getItem(TRANSCRIPT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatMessage[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          // La transcripción persiste entre visitas y sobrevive al
          // cambio de idioma: el saludo guardado quedaba en el idioma
          // anterior con el sitio ya en el nuevo (prueba real como
          // compañía, 2026-12-15). Si el primer mensaje ES el saludo
          // conocido de cualquiera de los dos idiomas, se repone en
          // el idioma actual; el resto de la conversación no se toca.
          const restored = parsed.slice(-40);
          const knownGreetings: string[] = [
            translations.es.storefront.chat.greeting,
            translations.en.storefront.chat.greeting,
          ];
          const currentGreeting = t("storefront.chat.greeting");
          if (
            restored[0]?.role === "assistant" &&
            knownGreetings.includes(restored[0].content) &&
            restored[0].content !== currentGreeting
          ) {
            restored[0] = { ...restored[0], content: currentGreeting };
          }
          setMessages(restored);
          return;
        }
      }
    } catch {
      // transcripción corrupta: se ignora y se saluda de nuevo
    }
    setMessages([
      { role: "assistant", content: t("storefront.chat.greeting") },
    ]);
    // Solo al montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const persistable = messages
      .filter((m) => !m.photoPreview)
      .slice(-40);
    if (persistable.length > 0) {
      window.localStorage.setItem(
        TRANSCRIPT_KEY,
        JSON.stringify(persistable),
      );
    }
  }, [messages]);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, messages, sending]);

  if (!shouldShowChat(pathname)) return null;

  const pushMessage = (message: ChatMessage) =>
    setMessages((prev) => [...prev, message]);

  const sendText = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;
    setInput("");
    setPhotoMenuOpen(false);
    // Historial amplio (30 mensajes: una conversación larga entra
    // entera) y, en los turnos del asistente con tarjetas, los SKU
    // mostrados en orden: el servidor resuelve con eso las
    // referencias («la segunda», «ese») y la memoria de la sesión.
    const history = messages
      .filter((m) => !m.photoPreview)
      .slice(-30)
      .map((m) => ({
        role: m.role,
        content: m.content.slice(0, 1000),
        ...(m.role === "assistant" && m.products && m.products.length > 0
          ? {
              shownSkus: m.products
                .map((p) => p.sku)
                .filter(Boolean)
                .slice(0, 8),
            }
          : {}),
      }));
    pushMessage({ role: "user", content: text });
    setSending(true);
    try {
      // Un reintento automático ante un CORTE de transporte (el fetch
      // lanza, sin respuesta): la auditoría 2026-12-13 midió cortes
      // en el primer intento desde la red de pruebas (3/14) y el
      // arnés de pruebas del chat ya reintentaba por su cuenta; el
      // widget real no, y el cliente veía el error pelado. Las
      // respuestas HTTP con error NO se reintentan: son una respuesta
      // deliberada del servidor.
      const postChat = () =>
        fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: sessionRef.current,
            locale,
            message: text,
            history,
          }),
        });
      let response: Response;
      try {
        response = await postChat();
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 800));
        response = await postChat();
      }
      const data = (await response.json().catch(() => ({}))) as {
        reply?: string;
        products?: ChatCard[];
        whatsappUrl?: string;
        handoff?: boolean;
        error?: string;
      };
      if (!response.ok || !data.reply) {
        pushMessage({
          role: "assistant",
          content: data.error ?? t("storefront.chat.error"),
          whatsappUrl: WHATSAPP_BASE,
        });
        return;
      }
      pushMessage({
        role: "assistant",
        content: data.reply,
        products: data.products ?? [],
        whatsappUrl: data.handoff ? data.whatsappUrl : undefined,
      });
    } catch {
      pushMessage({
        role: "assistant",
        content: t("storefront.chat.error"),
        whatsappUrl: WHATSAPP_BASE,
      });
    } finally {
      setSending(false);
    }
  };

  const sendPhoto = async (file: File) => {
    setPhotoMenuOpen(false);
    if (sending) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      pushMessage({
        role: "assistant",
        content: t("storefront.imageSearch.errorType"),
      });
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      pushMessage({
        role: "assistant",
        content: t("storefront.imageSearch.errorTooBig"),
      });
      return;
    }
    const preview = URL.createObjectURL(file);
    pushMessage({ role: "user", content: "", photoPreview: preview });
    setSending(true);
    try {
      const form = new FormData();
      await appendPhotoWithCenterCrops(form, file);
      const response = await fetch("/api/image-search", {
        method: "POST",
        body: form,
      });
      const data = (await response.json().catch(() => ({}))) as {
        results?: ChatCard[];
        total?: number;
        distinguishingQuestion?: string | null;
        error?: string;
      };
      if (!response.ok) {
        pushMessage({
          role: "assistant",
          content: data.error ?? t("storefront.chat.photoError"),
        });
        return;
      }
      const results = data.results ?? [];
      if (results.length === 0) {
        pushMessage({
          role: "assistant",
          content: t("storefront.imageSearch.noResults"),
        });
        return;
      }
      const parts = [t("storefront.chat.photoResultsTitle")];
      if (data.distinguishingQuestion) {
        parts.push(data.distinguishingQuestion);
      }
      pushMessage({
        role: "assistant",
        content: parts.join("\n\n"),
        products: results,
      });
    } catch {
      pushMessage({
        role: "assistant",
        content: t("storefront.chat.photoError"),
      });
    } finally {
      setSending(false);
    }
  };

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void sendPhoto(file);
  };

  const productLinkLabel =
    locale === "en" ? "View product" : "Ver producto";
  const chips = [
    t("storefront.chat.chipShipping"),
    t("storefront.chat.chipCameras"),
    t("storefront.chat.chipPickup"),
    t("storefront.chat.chipCompany"),
  ];
  const showChips = messages.length <= 1;

  return (
    <>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("storefront.chat.openAria")}
          className="gc-chat-fab fixed bottom-5 right-5 z-[9000] flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 transition hover:bg-primary/95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:bottom-6 sm:right-6"
        >
          <OwlChatIcon className="h-10 w-10" />
        </button>
      ) : null}

      {open ? (
        <section
          aria-label={t("storefront.chat.title")}
          className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] top-[calc(3.25rem+env(safe-area-inset-top))] z-[9000] flex max-h-[100dvh] flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl sm:inset-x-auto sm:bottom-6 sm:right-6 sm:top-auto sm:h-[min(600px,calc(100dvh-7rem))] sm:w-[380px]"
        >
          <header className="flex shrink-0 items-center gap-2 bg-primary px-3 py-3 text-primary-foreground sm:gap-3 sm:px-4">
            <OwlChatIcon className="h-8 w-8 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold leading-tight">
                {t("storefront.chat.title")}
              </p>
              <p className="truncate text-xs opacity-85">
                {t("storefront.chat.subtitle")}
              </p>
            </div>
            <a
              href={WHATSAPP_BASE}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 whitespace-nowrap rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold transition hover:bg-white/25"
            >
              {/*
                El panel mide 380px fijos: la etiqueta larga se
                elegía por el ancho de la VENTANA (min-[420px]) y en
                escritorio entraba «Hablar por WhatsApp» entero,
                truncando el título a «Asist…» (ronda UX 30,
                2026-12-17). Dentro del panel manda siempre la corta.
              */}
              <span>{t("storefront.chat.whatsappShort")}</span>
            </a>
            {messages.length > 1 ? (
              <button
                type="button"
                onClick={() => {
                  window.localStorage.removeItem(TRANSCRIPT_KEY);
                  setExpandedMsgs(new Set());
                  setMessages([
                    {
                      role: "assistant",
                      content: t("storefront.chat.greeting"),
                    },
                  ]);
                }}
                aria-label={t("storefront.chat.clearAria")}
                title={t("storefront.chat.clearAria")}
                className="shrink-0 rounded-full p-1 transition hover:bg-white/15"
              >
                <Trash2 className="h-5 w-5" aria-hidden />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t("storefront.chat.closeAria")}
              className="shrink-0 rounded-full p-1 transition hover:bg-white/15"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </header>

          <div
            ref={scrollRef}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-muted/40 px-3 py-3"
          >
            {messages.map((message, index) => (
              <div
                key={index}
                className={cn(
                  "min-w-0 max-w-[88%] rounded-2xl px-3 py-2 text-sm leading-relaxed shadow-sm [overflow-wrap:anywhere]",
                  message.role === "user"
                    ? "ml-auto bg-primary text-primary-foreground"
                    : "mr-auto bg-card text-foreground",
                )}
              >
                {message.photoPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={message.photoPreview}
                    alt=""
                    className="max-h-40 w-auto rounded-lg object-cover"
                  />
                ) : null}
                {message.content ? (
                  <RichText
                    content={message.content}
                    productLinkLabel={productLinkLabel}
                    fromUser={message.role === "user"}
                  />
                ) : null}
                {message.products && message.products.length > 0 ? (
                  <ProductCards
                    cards={message.products}
                    expanded={expandedMsgs.has(index)}
                    onExpand={() =>
                      setExpandedMsgs((prev) => new Set(prev).add(index))
                    }
                    viewMoreLabel={t("storefront.imageSearch.viewMore")}
                  />
                ) : null}
                {message.whatsappUrl ? (
                  <a
                    href={message.whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-block rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90"
                  >
                    {t("storefront.chat.advisor")}
                  </a>
                ) : null}
              </div>
            ))}
            {sending ? (
              <div className="mr-auto flex items-center gap-2 rounded-2xl bg-card px-3 py-2 text-sm text-muted-foreground shadow-sm">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                …
              </div>
            ) : null}
            {showChips ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {chips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void sendText(chip)}
                    className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition hover:border-primary/40 hover:text-primary"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="relative shrink-0 border-t border-border bg-background px-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5">
            {photoMenuOpen ? (
              <div className="absolute bottom-full left-3 mb-2 w-56 overflow-hidden rounded-xl border border-border bg-card shadow-xl">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium text-foreground transition hover:bg-muted"
                >
                  <Camera className="h-5 w-5 text-primary" aria-hidden />
                  {t("storefront.chat.takePhoto")}
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="flex w-full items-center gap-3 border-t border-border px-4 py-3 text-left text-sm font-medium text-foreground transition hover:bg-muted"
                >
                  <ImagePlus className="h-5 w-5 text-primary" aria-hidden />
                  {t("storefront.chat.fromGallery")}
                </button>
              </div>
            ) : null}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void sendText(input);
              }}
              className="flex items-end gap-2"
            >
              <button
                type="button"
                onClick={() => setPhotoMenuOpen((v) => !v)}
                aria-label={t("storefront.chat.photoAria")}
                aria-expanded={photoMenuOpen}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition hover:border-primary/40 hover:text-primary"
              >
                <Camera className="h-5 w-5" aria-hidden />
              </button>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handleFile}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleFile}
              />
              <input
                type="text"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder={t("storefront.chat.placeholder")}
                maxLength={1000}
                className="h-10 min-w-0 flex-1 rounded-full border border-border bg-background px-4 text-sm outline-none transition placeholder:text-muted-foreground focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/25"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label={t("storefront.chat.send")}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40"
              >
                <Send className="h-5 w-5" aria-hidden />
              </button>
            </form>
          </div>
        </section>
      ) : null}
    </>
  );
}
