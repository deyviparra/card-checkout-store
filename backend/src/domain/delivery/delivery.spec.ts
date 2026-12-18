import { err } from '../shared/result.js';
import {
  changeDeliveryStatus,
  createPendingDelivery,
  isDeliveryStatus,
  type Delivery,
  type DeliveryStatus,
} from './delivery.js';

const createdAt = new Date('2026-12-18T10:00:00Z');
const changedAt = new Date('2026-12-19T09:00:00Z');

const address = {
  recipientName: 'Ana Gómez',
  phone: '3001234567',
  addressLine: 'Calle 10 # 20-30',
  city: 'Medellín',
  region: 'Antioquia',
};

const deliveryIn = (status: DeliveryStatus): Delivery => ({
  ...createPendingDelivery({
    id: 'd-1',
    transactionId: 'tx-1',
    address,
    createdAt,
  }),
  status,
});

describe('createPendingDelivery', () => {
  it('waits for the payment', () => {
    expect(
      createPendingDelivery({
        id: 'd-1',
        transactionId: 'tx-1',
        address,
        createdAt,
      }),
    ).toEqual({
      ...address,
      id: 'd-1',
      transactionId: 'tx-1',
      status: 'PENDING_PAYMENT',
      createdAt,
      updatedAt: createdAt,
    });
  });
});

describe('changeDeliveryStatus', () => {
  it.each<[DeliveryStatus, DeliveryStatus]>([
    ['PENDING_PAYMENT', 'READY_TO_SHIP'],
    ['PENDING_PAYMENT', 'CANCELLED'],
    ['READY_TO_SHIP', 'SHIPPED'],
    ['SHIPPED', 'DELIVERED'],
  ])('allows %s → %s', (from, to) => {
    const result = changeDeliveryStatus(deliveryIn(from), to, changedAt);
    expect(result.ok && result.value).toMatchObject({
      status: to,
      updatedAt: changedAt,
    });
  });

  it.each<[DeliveryStatus, DeliveryStatus]>([
    ['PENDING_PAYMENT', 'SHIPPED'],
    ['READY_TO_SHIP', 'DELIVERED'],
    ['SHIPPED', 'READY_TO_SHIP'],
    ['DELIVERED', 'SHIPPED'],
    ['CANCELLED', 'READY_TO_SHIP'],
  ])('rejects %s → %s', (from, to) => {
    expect(changeDeliveryStatus(deliveryIn(from), to, changedAt)).toEqual(
      err({
        code: 'INVALID_DELIVERY_TRANSITION',
        message: `A delivery cannot go from ${from} to ${to}`,
        from,
        to,
      }),
    );
  });

  it('recognizes delivery statuses', () => {
    expect(isDeliveryStatus('SHIPPED')).toBe(true);
    expect(isDeliveryStatus('LOST')).toBe(false);
  });
});
