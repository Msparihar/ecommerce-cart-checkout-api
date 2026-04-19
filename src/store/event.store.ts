import type { Event } from '../types/domain.js';

export class EventStore {
  private events: Event[] = [];

  append(event: Event): void {
    this.events.push(event);
  }

  /** Returns a frozen shallow copy — callers cannot mutate the internal log. */
  all(): readonly Event[] {
    return Object.freeze([...this.events]);
  }

  __reset(): void {
    this.events = [];
  }
}
