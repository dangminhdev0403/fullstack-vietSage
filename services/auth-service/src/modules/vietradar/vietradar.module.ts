import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { NotificationsModule } from "../notifications/notifications-public";
import { VietRadarSalesController } from "./api/sales.controller";
import { VietRadarSalesService } from "./application/sales.service";
import { VietRadarScheduler } from "./application/radar.scheduler";
import { VietRadarSalesRepository } from "./infrastructure/sales.repository";
import { VietRadarBigQueryReader } from "./infrastructure/bigquery-reader";
import { VietRadarBatchRepository } from "./infrastructure/batch.repository";

@Module({
  imports: [PrismaModule, NotificationsModule],
  controllers: [VietRadarSalesController],
  providers: [
    VietRadarSalesService,
    VietRadarSalesRepository,
    VietRadarBigQueryReader,
    VietRadarBatchRepository,
    VietRadarScheduler,
  ],
})
export class VietRadarModule {}
