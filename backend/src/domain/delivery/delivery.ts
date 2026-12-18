import type { DomainError } from '../shared/domain-error.js';
import { err, ok, type Result } from '../shared/result.js';

export const DELIVERY_STATUSES = [
  'PENDING_PAYMENT',
  'READY_TO_SHIP',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/**
 * Allowed moves. The payment decides the first one (approved → READY_TO_SHIP, otherwise CANCELLED);
 * the store moves the rest. DELIVERED and CANCELLED are final.
 */
const NEXT_STATUSES: Readonly<
  Record<DeliveryStatus, readonly DeliveryStatus[]>
> = {
  PENDING_PAYMENT: ['READY_TO_SHIP', 'CANCELLED'],
  READY_TO_SHIP: ['SHIPPED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

export interface DeliveryAddress {
  readonly recipientName: string;
  readonly phone: string;
  readonly addressLine: string;
  readonly city: string;
  readonly region: string;
}

export interface Delivery extends DeliveryAddress {
  readonly id: string;
  /** One delivery per transaction, created with it (D-018). */
  readonly transactionId: string;
  readonly status: DeliveryStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface InvalidDeliveryTransitionError extends DomainError<'INVALID_DELIVERY_TRANSITION'> {
  readonly from: DeliveryStatus;
  readonly to: DeliveryStatus;
}

export interface NewDelivery {
  readonly id: string;
  readonly transactionId: string;
  readonly address: DeliveryAddress;
  readonly createdAt: Date;
}

/** Created together with the PENDING transaction: the order is not shippable until it is paid. */
export function createPendingDelivery(input: NewDelivery): Delivery {
  return {
    ...input.address,
    id: input.id,
    transactionId: input.transactionId,
    status: 'PENDING_PAYMENT',
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  };
}

export function isDeliveryStatus(value: string): value is DeliveryStatus {
  return (DELIVERY_STATUSES as readonly string[]).includes(value);
}

export function changeDeliveryStatus(
  delivery: Delivery,
  next: DeliveryStatus,
  changedAt: Date,
): Result<Delivery, InvalidDeliveryTransitionError> {
  if (!NEXT_STATUSES[delivery.status].includes(next)) {
    return err({
      code: 'INVALID_DELIVERY_TRANSITION',
      message: `A delivery cannot go from ${delivery.status} to ${next}`,
      from: delivery.status,
      to: next,
    });
  }
  return ok({ ...delivery, status: next, updatedAt: changedAt });
}
