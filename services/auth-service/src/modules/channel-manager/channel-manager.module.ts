import { ConflictException, Logger, Module, OnModuleInit, Optional } from "@nestjs/common";
import { ChannexAriSyncTrigger } from "../../shared/events";
import { PrismaModule } from "../../prisma/prisma.module";
import { PropertyModule } from "../property/property.module";
import { ChannelManagerController } from "./controllers/channel-manager.controller";
import { DirectBookingController } from "./controllers/direct-booking.controller";
import { DirectBookingHmacGuard } from "./guards/direct-booking-hmac.guard";
import { AriCoreService } from "./services/ari-core.service";
import { ChannelManagerService } from "./services/channel-manager.service";
import { ChannexApiClient } from "./services/channex-api-client.service";
import { ChannexAriSyncService } from "./services/channex-ari-sync.service";
import { ChannexBookingIngestionService } from "./services/channex-booking-ingestion.service";
import { ChannexChannelSessionService } from "./services/channex-channel-session.service";
import { ChannexDoctorService } from "./services/channex-doctor.service";
import { ChannexFeedScheduler } from "./services/channex-feed-scheduler.service";
import { ChannelManagerAdminOverviewService } from "./services/channel-manager-admin-overview.service";
import { ChannelManagerAuditService } from "./services/channel-manager-audit.service";
import { ChannexMappingReadinessService } from "./services/channex-mapping-readiness.service";
import { ChannexSyncService } from "./services/channex-sync.service";
import { DirectBookingService } from "./services/direct-booking.service";
import { IcalService } from "./services/ical.service";

@Module({
  imports: [PrismaModule, PropertyModule],
  controllers: [ChannelManagerController, DirectBookingController],
  providers: [
    ChannelManagerService,
    DirectBookingService,
    DirectBookingHmacGuard,
    AriCoreService,
    IcalService,
    ChannexApiClient,
    ChannexSyncService,
    ChannexAriSyncService,
    ChannexBookingIngestionService,
    ChannexDoctorService,
    ChannexFeedScheduler,
    ChannexChannelSessionService,
    ChannelManagerAdminOverviewService,
    ChannelManagerAuditService,
    ChannexMappingReadinessService,
  ],
  exports: [
    ChannelManagerService,
    DirectBookingService,
    AriCoreService,
    IcalService,
    ChannexApiClient,
    ChannexSyncService,
    ChannexAriSyncService,
    ChannexBookingIngestionService,
    ChannexDoctorService,
    ChannelManagerAdminOverviewService,
    ChannelManagerAuditService,
    ChannexMappingReadinessService,
  ],
})
export class ChannelManagerModule implements OnModuleInit {
  private readonly logger = new Logger(ChannelManagerModule.name);

  constructor(
    private readonly channexAriSyncService: ChannexAriSyncService,
    private readonly channexMappingReadinessService: ChannexMappingReadinessService,
    @Optional() private readonly channexAriSyncTrigger?: ChannexAriSyncTrigger,
  ) {}

  onModuleInit(): void {
    this.channexAriSyncTrigger?.registerHandler(async (hotelId, startDate, endDate) => {
      const readiness = await this.channexMappingReadinessService.resolveReadiness(hotelId);
      if (!readiness.propertyReady) {
        this.logger.debug(
          `[ChannexAriSyncTrigger] Skipped availability sync for hotel=${hotelId}: property not mapped (${readiness.propertyBlockers.join(", ")})`,
        );
        return;
      }

      if (readiness.allReady) {
        await this.pushAvailabilityQuietlyOnUnmapped(hotelId, startDate, endDate);
        return;
      }

      const readyRoomTypes = readiness.roomTypes.filter((rt) => rt.isReady);
      if (readyRoomTypes.length === 0) {
        this.logger.debug(
          `[ChannexAriSyncTrigger] Skipped availability sync for hotel=${hotelId}: no mapped room types ready`,
        );
        return;
      }

      for (const rt of readyRoomTypes) {
        await this.pushAvailabilityQuietlyOnUnmapped(hotelId, startDate, endDate, rt.roomType);
      }
    });
  }

  private async pushAvailabilityQuietlyOnUnmapped(
    hotelId: string,
    startDate: string,
    endDate: string,
    roomType?: string,
  ): Promise<void> {
    try {
      const result = await this.channexAriSyncService.pushAri(hotelId, {
        availabilityOnly: true,
        startDate,
        endDate,
        ...(roomType ? { roomType } : {}),
      });
      if (!result.success) {
        const err = new Error("Channex ARI availability sync verification failed");
        err.name = result.failureCode ?? "CHANNEX_ARI_SYNC_FAILED";
        throw err;
      }
    } catch (error) {
      if (error instanceof ConflictException) {
        const response = error.getResponse();
        const code =
          typeof response === "object" && response !== null && "code" in response
            ? (response as { code?: unknown }).code
            : undefined;
        if (code === "CHANNEX_MAPPING_REQUIRED") {
          this.logger.debug(
            `[ChannexAriSyncTrigger] Skipped availability sync for hotel=${hotelId}${roomType ? ` roomType=${roomType}` : ""}: CHANNEX_MAPPING_REQUIRED`,
          );
          return;
        }
      }
      throw error;
    }
  }
}
