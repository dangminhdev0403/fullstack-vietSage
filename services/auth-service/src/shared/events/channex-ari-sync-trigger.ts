import { Injectable, Logger } from "@nestjs/common";
import { RequestContext } from "../../common/logging/request-context";
import { addDaysYmd, todayYmd, toYmd, VIETNAM_TIME_ZONE } from "../../common/time/vietnam-temporal";

export type ChannexAriSyncHandler = (
  hotelId: string,
  startDate: string,
  endDate: string,
) => unknown;

export type ChannexAriSyncFailureHook = (params: {
  hotelId: string;
  requestId: string;
  releaseSha?: string;
  roleCode?: string;
  errorCode: string;
}) => unknown;

@Injectable()
export class ChannexAriSyncTrigger {
  private readonly logger = new Logger(ChannexAriSyncTrigger.name);
  private handler: ChannexAriSyncHandler | null = null;
  private failureHook: ChannexAriSyncFailureHook | null = null;

  registerHandler(handler: ChannexAriSyncHandler): void {
    this.handler = handler;
  }

  registerFailureHook(hook: ChannexAriSyncFailureHook): void {
    this.failureHook = hook;
  }

  triggerCheckoutAvailabilitySync(hotelId: string, plannedCheckOutAt: Date): void {
    const start = todayYmd(VIETNAM_TIME_ZONE);
    const lastReservedNight = addDaysYmd(toYmd(plannedCheckOutAt, VIETNAM_TIME_ZONE), -1);
    this.triggerAvailabilitySync(
      hotelId,
      start,
      lastReservedNight > start ? lastReservedNight : start,
    );
  }

  triggerAvailabilitySync(hotelId: string, startDate: string, endDate: string): void {
    const handler = this.handler;
    if (!handler) {
      return;
    }

    const parentContext = RequestContext.snapshot();
    const propagatedContext = parentContext
      ? {
          ...parentContext,
          hotelId,
          flowKey: "channel.ari_sync",
          action: "channex_availability_sync",
          impact: "HIGH" as const,
        }
      : {
          requestId: `bg-ari-${Date.now().toString(36)}`,
          hotelId,
          flowKey: "channel.ari_sync",
          action: "channex_availability_sync",
          impact: "HIGH" as const,
        };

    setImmediate(() => {
      RequestContext.run(propagatedContext, () => {
        Promise.resolve(handler(hotelId, startDate, endDate)).catch((error: unknown) => {
          const rawName = error instanceof Error ? error.name : "";
          const errorCode =
            rawName && rawName !== "Error" ? rawName : "CHANNEX_ARI_SYNC_FAILED";
          this.logger.warn(
            `Channex availability sync failed for hotel=${hotelId} requestId=${propagatedContext.requestId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
          if (this.failureHook) {
            Promise.resolve(
              this.failureHook({
                hotelId,
                requestId: propagatedContext.requestId,
                releaseSha: propagatedContext.releaseSha,
                roleCode: propagatedContext.roleCode,
                errorCode,
              }),
            ).catch(() => {
              // Non-blocking: telemetry failure must never disrupt background sync handling.
            });
          }
        });
      });
    });
  }
}
