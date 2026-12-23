import { Injectable, Logger } from "@nestjs/common";
import { RequestContext } from "../../common/logging/request-context";
import type {
  StayCheckedInEvent,
  StayCheckInEventPublisher,
  StayDepartureChangedEvent,
} from "./stay-check-in-events";

export type StayCheckInListener = (event: StayCheckedInEvent) => Promise<void> | void;
export type StayDepartureChangedListener = (
  event: StayDepartureChangedEvent,
) => Promise<void> | void;

@Injectable()
export class StayCheckInEventBus implements StayCheckInEventPublisher {
  private readonly logger = new Logger(StayCheckInEventBus.name);
  private readonly listeners: StayCheckInListener[] = [];
  private readonly departureListeners: StayDepartureChangedListener[] = [];

  subscribe(listener: StayCheckInListener): void {
    this.listeners.push(listener);
  }

  subscribeDepartureChanged(listener: StayDepartureChangedListener): void {
    this.departureListeners.push(listener);
  }

  publishStayCheckedIn(event: StayCheckedInEvent): void {
    const parentContext = RequestContext.snapshot();
    for (const listener of this.listeners) {
      void Promise.resolve()
        .then(() =>
          parentContext
            ? RequestContext.run(
                { ...parentContext, hotelId: event.hotelId, action: "stay_checked_in_listener" },
                () => listener(event),
              )
            : listener(event),
        )
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(
            `Stay check-in listener execution failed non-blocking (requestId=${parentContext?.requestId ?? "n/a"}): ${message}`,
          );
        });
    }
  }

  publishStayDepartureChanged(event: StayDepartureChangedEvent): void {
    const parentContext = RequestContext.snapshot();
    for (const listener of this.departureListeners) {
      void Promise.resolve()
        .then(() =>
          parentContext
            ? RequestContext.run(
                {
                  ...parentContext,
                  hotelId: event.hotelId,
                  action: "stay_departure_changed_listener",
                },
                () => listener(event),
              )
            : listener(event),
        )
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(
            `Stay departure listener execution failed non-blocking (requestId=${parentContext?.requestId ?? "n/a"}): ${message}`,
          );
        });
    }
  }
}
