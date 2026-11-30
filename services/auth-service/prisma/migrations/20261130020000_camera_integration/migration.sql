-- CreateEnum
CREATE TYPE "CameraDirection" AS ENUM ('IN', 'OUT', 'APPEARANCE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "CameraOccupancyStatus" AS ENUM ('CHECKED_IN', 'NOT_CHECKED_IN', 'AREA');

-- CreateTable
CREATE TABLE "HotelCamera" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "zone" VARCHAR(80),
    "roomId" TEXT,
    "rtspUrl" VARCHAR(500),
    "status" VARCHAR(40) NOT NULL DEFAULT 'ACTIVE',
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelCamera_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CameraEvent" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "cameraId" VARCHAR(80) NOT NULL,
    "hotelCameraId" TEXT,
    "eventId" VARCHAR(80) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "direction" "CameraDirection" NOT NULL DEFAULT 'UNKNOWN',
    "delta" INTEGER NOT NULL DEFAULT 1,
    "occupancyAtEvent" "CameraOccupancyStatus" NOT NULL DEFAULT 'AREA',
    "roomId" TEXT,
    "guestStayId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HotelCamera_hotelId_code_key" ON "HotelCamera"("hotelId", "code");

-- CreateIndex
CREATE INDEX "HotelCamera_hotelId_status_idx" ON "HotelCamera"("hotelId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CameraEvent_eventId_key" ON "CameraEvent"("eventId");

-- CreateIndex
CREATE INDEX "CameraEvent_hotelId_occurredAt_idx" ON "CameraEvent"("hotelId", "occurredAt");

-- CreateIndex
CREATE INDEX "CameraEvent_hotelId_cameraId_occurredAt_idx" ON "CameraEvent"("hotelId", "cameraId", "occurredAt");

-- CreateIndex
CREATE INDEX "CameraEvent_hotelId_occupancyAtEvent_occurredAt_idx" ON "CameraEvent"("hotelId", "occupancyAtEvent", "occurredAt");

-- AddForeignKey
ALTER TABLE "HotelCamera" ADD CONSTRAINT "HotelCamera_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotelCamera" ADD CONSTRAINT "HotelCamera_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraEvent" ADD CONSTRAINT "CameraEvent_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraEvent" ADD CONSTRAINT "CameraEvent_hotelCameraId_fkey" FOREIGN KEY ("hotelCameraId") REFERENCES "HotelCamera"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraEvent" ADD CONSTRAINT "CameraEvent_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraEvent" ADD CONSTRAINT "CameraEvent_guestStayId_fkey" FOREIGN KEY ("guestStayId") REFERENCES "GuestStay"("id") ON DELETE SET NULL ON UPDATE CASCADE;
