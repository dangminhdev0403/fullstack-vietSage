import { Controller, Get, Param, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { BreakfastMediaStorageService } from "../infrastructure/storage/breakfast-media-storage.service";

@ApiTags("breakfast-media")
@Controller("breakfast/media")
export class BreakfastMediaController {
  constructor(private readonly mediaStorage: BreakfastMediaStorageService) {}

  @Get(":hotelId/:filename")
  async getBreakfastMedia(
    @Param("hotelId") hotelId: string,
    @Param("filename") filename: string,
    @Res() res: Response,
  ) {
    const media = await this.mediaStorage.readImage(hotelId, filename);
    res.setHeader("Content-Type", media.mimeType);
    res.setHeader("Content-Length", String(media.sizeBytes));
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(media.buffer);
  }
}
