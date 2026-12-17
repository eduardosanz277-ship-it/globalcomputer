import type { OrderShippingRecipient } from "@/lib/order-shipping-recipient";
import type { StoreOrderStatusHistoryRow } from "@/modules/commerce/store-order-status-history";
import type { ClientBudget } from "@/modules/site/client-budgets.service";

export type CuentaBudget = ClientBudget;

export type CuentaAddress = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  apartment: string | null;
  phone: string | null;
  street: string;
  city: string;
  state: string | null;
  postalCode: string | null;
  country: string;
  isDefault: boolean;
};

export type CuentaOrder = {
  id: string;
  orderNumber: string;
  /** Orden «Recoger en tienda» (marca en el historial de estados). */
  isPickup: boolean;
  /** Enlace de pago de Shopify de la recogida confirmada, si ya se generó. */
  shopifyPaymentUrl: string | null;
  /** El pago de Shopify de la recogida ya quedó confirmado. */
  shopifyPaid: boolean;
  status: string;
  total: number;
  createdAt: string | null;
  itemsCount: number;
  amountSubtotal: number;
  amountTax: number;
  amountShipping: number;
  amountDiscount: number;
  stripeAmountTotal: number;
  shippingAddress: OrderShippingRecipient | null;
  statusHistory: StoreOrderStatusHistoryRow[];
  items: Array<{
    productName: string;
    productSku: string | null;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
};
