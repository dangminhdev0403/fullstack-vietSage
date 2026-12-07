import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { ChannelManagerModule } from "../channel-manager/channel-manager.module";
import { PropertyModule } from "../property/property.module";
import { DirectBookingManagementController } from "./api/direct-booking-management.controller";
import { DirectBookingRateLimitGuard } from "./api/direct-booking-rate-limit.guard";
import { PublicBookingController } from "./api/public-booking.controller";
import { DirectBookingManagementService } from "./application/direct-booking-management.service";
import { DirectBookingPublicService } from "./application/direct-booking-public.service";

@Module({
  imports: [PrismaModule, PropertyModule, ChannelManagerModule],
  controllers: [PublicBookingController, DirectBookingManagementController],
  providers: [
    DirectBookingPublicService,
    DirectBookingManagementService,
    DirectBookingRateLimitGuard,
  ],
  exports: [DirectBookingPublicService, DirectBookingManagementService],
})
export class DirectBookingModule {}
