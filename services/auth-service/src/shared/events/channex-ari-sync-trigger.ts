import { Injectable, Logger } from "@nestjs/common";

export type ChannexAriSyncHandler = (
  hotelId: string,
  startDate: string,
  endDate: string,
) => Promise<unknown> | unknown;

@Injectable()
export class ChannexAriSyncTrigger {
  private readonly logger = new Logger(ChannexAriSyncTrigger.name);
  private handler: ChannexAriSyncHandler | null = null;

  registerHandler(handler: ChannexAriSyncHandler): void {
    this.handler = handler;
  }

  triggerAvailabilitySync(hotelId: string, startDate: string, endDate: string): void {
    const handler = this.handler;
    if (!handler) {
      return;
    }
    setImmediate(() => {
      Promise.resolve(handler(hotelId, startDate, endDate)).catch((error) => {
        this.logger.debug(
          `Channex availability sync skipped/failed for hotel=${hotelId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    });
  }
}
