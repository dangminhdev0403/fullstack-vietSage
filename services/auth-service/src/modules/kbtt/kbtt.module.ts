import { KbttReconciliationService } from "./application/kbtt-reconciliation.service";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { PropertyModule } from "../property/property.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { KbttController } from "./api/kbtt.controller";
import { KbttAutoSubmitSchedulerService } from "./application/kbtt-auto-submit-scheduler.service";
import { KbttService } from "./application/kbtt.service";
import { KbttCredentialCipher } from "./infrastructure/kbtt-credential-cipher";
import { KbttProviderReadClient } from "./infrastructure/kbtt-provider-read.client";
import { KbttProviderClient } from "./infrastructure/kbtt-provider.client";
import { KbttRepository } from "./infrastructure/kbtt.repository";
import { KbttStayRepository } from "./infrastructure/kbtt-stay.repository";
import { KbttStaySyncService } from "./application/kbtt-stay-sync.service";
import { BcaTelemetryService } from "./infrastructure/bca-telemetry.service";
import { BcaSubmissionRepository } from "./infrastructure/bca-submission.repository";
import { BcaSubmissionWorkerService } from "./application/bca-submission-worker.service";
import { BcaSubmissionConfigService } from "./application/bca-submission-config.service";
import { KbttExcelExportService } from "./application/kbtt-excel-export.service";

@Module({
  imports: [PrismaModule, PropertyModule, NotificationsModule],
  controllers: [KbttController],
  providers: [
    KbttService,
    KbttReconciliationService,
    KbttExcelExportService,
    KbttRepository,
    KbttCredentialCipher,
    KbttProviderClient,
    KbttProviderReadClient,
    KbttAutoSubmitSchedulerService,
    KbttStayRepository,
    KbttStaySyncService,
    BcaTelemetryService,
    BcaSubmissionRepository,
    BcaSubmissionWorkerService,
    BcaSubmissionConfigService,
  ],
})
export class KbttModule {}
