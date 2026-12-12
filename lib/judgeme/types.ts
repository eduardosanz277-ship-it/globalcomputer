/**
 * Tipos compartidos de la integración de reseñas de Judge.me.
 * Sin lógica ni dependencias del servidor: los importan tanto el módulo
 * de servidor (`judgeme.server.ts`) como los componentes cliente.
 */

export type JudgemeReview = {
  /** Id interno de la reseña en Judge.me (UUID), si el HTML lo trae. */
  id: string | null;
  /** 1..5 */
  rating: number;
  title: string | null;
  body: string | null;
  author: string | null;
  /** Fecha ISO de la reseña, si el HTML la trae. */
  createdAt: string | null;
  /** El autor compró el producto (badge de comprador verificado). */
  verified: boolean;
};

export type JudgemeSummary = {
  /** Promedio 0..5 (0 cuando no hay reseñas). */
  average: number;
  /** Número de reseñas publicadas. */
  count: number;
};

export type JudgemeProductReviews = JudgemeSummary & {
  reviews: JudgemeReview[];
};
