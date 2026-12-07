import { Module, OnModuleInit, Optional } from "@nestjs/common";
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
  constructor(
    private readonly channexAriSyncService: ChannexAriSyncService,
    @Optional() private readonly channexAriSyncTrigger?: ChannexAriSyncTrigger,
  ) {}

  onModuleInit(): void {
    this.channexAriSyncTrigger?.registerHandler((hotelId, startDate, endDate) =>
      this.channexAriSyncService.pushAri(hotelId, {
        availabilityOnly: true,
        startDate,
        endDate,
      }),
    );
  }
}
