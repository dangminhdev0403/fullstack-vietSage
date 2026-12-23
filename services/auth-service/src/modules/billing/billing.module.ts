import { Module } from "@nestjs/common";
import { GuestRequestEventsModule } from "../../shared/events";
import { PrismaModule } from "../../prisma/prisma.module";
import { PropertyModule } from "../property/property.module";
import { DirectBookingModule } from "../direct-booking/direct-booking.module";
import { BillingRepository } from "./infrastructure/repositories/billing.repository";
import { BillingService } from "./application/billing.service";
import { FolioController } from "./api/folio.controller";
import { InvoiceController } from "./api/invoice.controller";
import { PaymentController } from "./api/payment.controller";
import { SePayWebhookController } from "./api/sepay-webhook.controller";
import { SePayPaymentReconciliationService } from "./application/sepay-payment-reconciliation.service";

@Module({
  imports: [PrismaModule, PropertyModule, GuestRequestEventsModule, DirectBookingModule],
  controllers: [FolioController, InvoiceController, PaymentController, SePayWebhookController],
  providers: [BillingService, BillingRepository, SePayPaymentReconciliationService],
  exports: [BillingService],
})
export class BillingModule {}
