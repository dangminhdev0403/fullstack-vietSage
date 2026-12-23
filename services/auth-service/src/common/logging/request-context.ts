import { AsyncLocalStorage } from "node:async_hooks";

export type TelemetryImpactLevel = "LOW" | "MEDIUM" | "HIGH";

export interface RequestLogContext {
  requestId: string;
  method?: string;
  url?: string;
  ip?: string;
  userAgent?: string;
  userId?: string;
  userEmail?: string;
  roleId?: string;
  roleCode?: string;
  tenantId?: string;
  hotelId?: string;
  releaseSha?: string;
  flowKey?: string;
  action?: string;
  impact?: TelemetryImpactLevel;
  authzDecisionReason?: string;
  guestSessionId?: string;
  guestStayId?: string;
  guestRoomId?: string;
}

const storage = new AsyncLocalStorage<RequestLogContext>();

export const RequestContext = {
  run<T>(context: RequestLogContext, callback: () => T): T {
    return storage.run(context, callback);
  },

  get(): RequestLogContext | undefined {
    return storage.getStore();
  },

  snapshot(): RequestLogContext | undefined {
    const current = storage.getStore();
    return current ? { ...current } : undefined;
  },

  update(partial: Partial<RequestLogContext>): void {
    const current = storage.getStore();
    if (!current) {
      return;
    }

    Object.assign(current, partial);
  },
};
