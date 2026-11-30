import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { PropertyModule } from "../property/property.module";
import { CameraController } from "./api/camera.controller";
import { CameraService } from "./application/camera.service";
import { CameraLiveSessionStore } from "./application/camera-live-session.store";
import { CameraRepository } from "./infrastructure/camera.repository";

@Module({
  imports: [PrismaModule, PropertyModule],
  controllers: [CameraController],
  providers: [CameraService, CameraRepository, CameraLiveSessionStore],
  exports: [CameraService, CameraRepository, CameraLiveSessionStore],
})
export class CameraModule {}
