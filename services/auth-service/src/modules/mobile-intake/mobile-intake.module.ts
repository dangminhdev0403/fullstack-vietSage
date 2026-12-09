import { Module } from "@nestjs/common";
import { PropertyModule } from "../property/property.module";
import { MobileIntakeController } from "./api/mobile-intake.controller";
import { MobileIntakeService } from "./application/mobile-intake.service";

@Module({
  imports: [PropertyModule],
  controllers: [MobileIntakeController],
  providers: [MobileIntakeService],
  exports: [MobileIntakeService],
})
export class MobileIntakeModule {}
