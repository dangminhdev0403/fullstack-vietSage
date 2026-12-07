import { Global, Module } from "@nestjs/common";
import { ChannexAriSyncTrigger } from "./channex-ari-sync-trigger";
import { StayCheckInEventBus } from "./stay-check-in-event-bus";
import { STAY_CHECK_IN_EVENT_PUBLISHER } from "./stay-check-in-events";

@Global()
@Module({
  providers: [
    StayCheckInEventBus,
    ChannexAriSyncTrigger,
    {
      provide: STAY_CHECK_IN_EVENT_PUBLISHER,
      useExisting: StayCheckInEventBus,
    },
  ],
  exports: [StayCheckInEventBus, STAY_CHECK_IN_EVENT_PUBLISHER, ChannexAriSyncTrigger],
})
export class StayCheckInEventsModule {}
