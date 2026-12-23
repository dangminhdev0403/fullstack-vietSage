import { DirectBookingAdminController } from "./api/direct-booking-admin.controller";
import { DirectBookingAdminService } from "./application/direct-booking-admin.service";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { ChannelManagerModule } from "../channel-manager/channel-manager.module";
import { PropertyModule } from "../property/property.module";
import { DirectBookingManagementController } from "./api/direct-booking-management.controller";
import { DirectBookingRateLimitGuard } from "./api/direct-booking-rate-limit.guard";
import { PublicBookingController } from "./api/public-booking.controller";
import { DirectBookingManagementService } from "./application/direct-booking-management.service";
import { DirectBookingPublicService } from "./application/direct-booking-public.service";
import { DirectBookingPaymentTimeoutService } from "./application/direct-booking-payment-timeout.service";
import { LocalDiskMediaStorageService } from "./infrastructure/storage/local-disk-media-storage.service";
import { MEDIA_STORAGE_PORT } from "./infrastructure/storage/media-storage.port";

@Module({
  imports: [PrismaModule, PropertyModule, ChannelManagerModule],
  controllers: [
    DirectBookingAdminController,
    PublicBookingController,
    DirectBookingManagementController,
  ],
  providers: [
    DirectBookingAdminService,
    {
      provide: MEDIA_STORAGE_PORT,
      useFactory: () => new LocalDiskMediaStorageService(),
    },
    DirectBookingPublicService,
    DirectBookingManagementService,
    DirectBookingRateLimitGuard,
    DirectBookingPaymentTimeoutService,
  ],
  exports: [DirectBookingPublicService, DirectBookingManagementService, MEDIA_STORAGE_PORT],
})
export class DirectBookingModule {}
