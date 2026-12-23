import { Module } from "@nestjs/common";
import { GuestRequestEventsModule } from "../../shared/events";
import { ImportModule } from "../../common/import/import.module";
import { IdentityModule } from "../identity/identity.module";
import { PrismaModule } from "../../prisma/prisma.module";
import { HotelAccessService } from "./application/hotel-access.service";
import { HotelDashboardController } from "./api/hotel-dashboard.controller";
import { HotelDashboardService } from "./application/hotel-dashboard.service";
import { HotelReportsController } from "./api/hotel-reports.controller";
import { HotelReportsService } from "./application/hotel-reports.service";
import { AdminHotelReportsController } from "./api/admin-hotel-reports.controller";
import { AdminHotelReportsService } from "./application/admin-hotel-reports.service";
import { HotelRevenueBookController } from "./api/hotel-revenue-book.controller";
import { HotelRevenueBookExcelService } from "./application/hotel-revenue-book-excel.service";
import { HotelRevenueBookService } from "./application/hotel-revenue-book.service";
import { HotelInventoryLedgerController } from "./api/hotel-inventory-ledger.controller";
import { HotelInventoryExcelService } from "./application/hotel-inventory-excel.service";
import { HotelInventoryLedgerService } from "./application/hotel-inventory-ledger.service";
import { HotelRoomsController } from "./api/hotel-rooms.controller";
import { HotelRoomsService } from "./application/hotel-rooms.service";
import { HotelServicesController } from "./api/hotel-services.controller";
import { HotelServicesService } from "./application/hotel-services.service";
import { HotelsController } from "./api/hotels.controller";
import { HotelsRepository } from "./infrastructure/repositories/hotels.repository";
import { HotelsService } from "./application/hotels.service";
import { HotelFeatureEntitlementsService } from "./application/hotel-feature-entitlements.service";
import { HotelOnboardingExcelService } from "./application/hotel-onboarding-excel.service";
import { GoogleSheetsServiceCatalogSyncService } from "./infrastructure/imports/google-sheets-service-catalog-sync.service";
import { ServiceCatalogImportAdapter } from "./infrastructure/imports/service-catalog-import.adapter";
import { HotelCoreRepository } from "./infrastructure/repositories/hotel-core.repository";
import { HotelRoomsRepository } from "./infrastructure/repositories/hotel-rooms.repository";
import { HotelServiceCatalogRepository } from "./infrastructure/repositories/hotel-service-catalog.repository";
import { ReservationsController } from "./api/reservations.controller";
import { ReservationExcelController } from "./api/reservation-excel.controller";
import { ReservationExcelService } from "./application/reservation-excel.service";
import { ReservationsService } from "./application/reservations.service";
import { ReservationsRepository } from "./infrastructure/repositories/reservations.repository";
import { HotelStaffAssignmentsController } from "./api/hotel-staff-assignments.controller";
import { HotelStaffAssignmentsService } from "./application/hotel-staff-assignments.service";
import { HotelStaffAssignmentsRepository } from "./infrastructure/repositories/hotel-staff-assignments.repository";
import { HotelStayOccupantsReadService } from "./application/hotel-stay-occupants-read.service";
import { ReservationRoomAllocationService } from "./application/reservation-room-allocation.service";

@Module({
  imports: [PrismaModule, ImportModule, IdentityModule, GuestRequestEventsModule],
  controllers: [
    HotelsController,
    HotelRoomsController,
    HotelServicesController,
    HotelDashboardController,
    HotelReportsController,
    AdminHotelReportsController,
    HotelRevenueBookController,
    HotelInventoryLedgerController,
    ReservationsController,
    ReservationExcelController,
    HotelStaffAssignmentsController,
  ],
  providers: [
    HotelsService,
    HotelRoomsService,
    HotelServicesService,
    HotelDashboardService,
    HotelReportsService,
    AdminHotelReportsService,
    HotelRevenueBookService,
    HotelRevenueBookExcelService,
    HotelInventoryLedgerService,
    HotelInventoryExcelService,
    HotelAccessService,
    HotelCoreRepository,
    HotelRoomsRepository,
    HotelServiceCatalogRepository,
    HotelsRepository,
    GoogleSheetsServiceCatalogSyncService,
    ServiceCatalogImportAdapter,
    ReservationsService,
    ReservationExcelService,
    ReservationsRepository,
    HotelStaffAssignmentsService,
    HotelStaffAssignmentsRepository,
    HotelStayOccupantsReadService,
    HotelFeatureEntitlementsService,
    HotelOnboardingExcelService,
    ReservationRoomAllocationService,
    {
      provide: "RESERVATION_ROOM_ALLOCATION_SERVICE",
      useExisting: ReservationRoomAllocationService,
    },
  ],
  exports: [
    HotelAccessService,
    HotelStayOccupantsReadService,
    HotelFeatureEntitlementsService,
    ReservationRoomAllocationService,
    "RESERVATION_ROOM_ALLOCATION_SERVICE",
  ],
})
export class PropertyModule {}
