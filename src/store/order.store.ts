import type { Order } from '../types/domain.js';

export class OrderStore {
  private readonly store = new Map<string, Order>();
  private sequenceCounter = 0;

  /** Returns counter + 1 WITHOUT incrementing. Caller commits via commitOrder. */
  getNextSequence(): number {
    return this.sequenceCounter + 1;
  }

  /** Persists the order and increments the counter atomically in-process.
   *  Atomicity is guaranteed by the outer orderMutex — do not call outside mutex. */
  commitOrder(order: Order): void {
    this.store.set(order.orderId, order);
    this.sequenceCounter = order.orderSequence;
  }

  getByOrderId(id: string): Order | undefined {
    return this.store.get(id);
  }

  getAllOrders(): Order[] {
    return Array.from(this.store.values());
  }

  getCounter(): number {
    return this.sequenceCounter;
  }

  __reset(): void {
    this.store.clear();
    this.sequenceCounter = 0;
  }
}
