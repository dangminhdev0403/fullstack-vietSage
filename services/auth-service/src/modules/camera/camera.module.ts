import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { NotificationsModule } from "../notifications/notifications-public";
import { PropertyModule } from "../property/property.module";
import { CameraController } from "./api/camera.controller";
import { CameraService } from "./application/camera.service";
import { CameraLiveSessionStore } from "./application/camera-live-session.store";
import { CameraPhotoTicketStore } from "./application/camera-photo-ticket.store";
import { CameraRepository } from "./infrastructure/camera.repository";

@Module({
  imports: [PrismaModule, PropertyModule, NotificationsModule],
  controllers: [CameraController],
  providers: [CameraService, CameraRepository, CameraLiveSessionStore, CameraPhotoTicketStore],
  exports: [CameraService, CameraRepository, CameraLiveSessionStore, CameraPhotoTicketStore],
})
export class CameraModule {}
