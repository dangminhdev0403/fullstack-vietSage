import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { GuestOperationsModule } from "../guest-operations/guest-operations.module";
import { PropertyModule } from "../property/property.module";
import { BreakfastMediaController } from "./api/breakfast-media.controller";
import { GuestBreakfastController } from "./api/guest-breakfast.controller";
import { HotelBreakfastController } from "./api/hotel-breakfast.controller";
import { BreakfastService } from "./application/breakfast.service";
import { BreakfastGoogleSheetsService } from "./application/breakfast-google-sheets.service";
import { BreakfastRepository } from "./infrastructure/repositories/breakfast.repository";
import { BreakfastMediaStorageService } from "./infrastructure/storage/breakfast-media-storage.service";

@Module({
  imports: [PrismaModule, PropertyModule, GuestOperationsModule],
  controllers: [HotelBreakfastController, GuestBreakfastController, BreakfastMediaController],
  providers: [
    BreakfastService,
    BreakfastGoogleSheetsService,
    BreakfastRepository,
    BreakfastMediaStorageService,
  ],
  exports: [BreakfastService],
})
export class BreakfastModule {}
