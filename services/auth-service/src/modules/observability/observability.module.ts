import { Module, OnModuleInit, Optional } from "@nestjs/common";
import { LoggingModule } from "../../common/logging/logging.module";
import { PrismaModule } from "../../prisma/prisma.module";
import { ChannexAriSyncTrigger } from "../../shared/events";
import { OpsBffTelemetryController } from "./api/ops-bff-telemetry.controller";
import { OccupiedRoomIntegrityWatchdogService } from "./application/occupied-room-integrity-watchdog.service";
import { OpsTelegramAlertService } from "./application/ops-telegram-alert.service";
import { OpsTelemetryService } from "./application/ops-telemetry.service";

@Module({
  imports: [LoggingModule, PrismaModule],
  controllers: [OpsBffTelemetryController],
  providers: [
    OpsTelegramAlertService,
    OpsTelemetryService,
    OccupiedRoomIntegrityWatchdogService,
  ],
  exports: [
    OpsTelegramAlertService,
    OpsTelemetryService,
    OccupiedRoomIntegrityWatchdogService,
  ],
})
export class ObservabilityModule implements OnModuleInit {
  constructor(
    private readonly opsTelemetry: OpsTelemetryService,
    @Optional() private readonly channexAriSyncTrigger?: ChannexAriSyncTrigger,
  ) {}

  onModuleInit(): void {
    this.channexAriSyncTrigger?.registerFailureHook((failure) =>
      this.opsTelemetry.recordPostCommitAsyncFailure({
        requestId: failure.requestId,
        hotelId: failure.hotelId,
        flowKey: "channel.ari_sync",
        action: "channex_availability_sync",
        errorCode: failure.errorCode,
        releaseSha: failure.releaseSha,
        roleCode: failure.roleCode,
      }),
    );
  }
}
