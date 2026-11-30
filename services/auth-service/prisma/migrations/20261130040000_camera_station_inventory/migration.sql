CREATE TYPE "CameraStreamStatus" AS ENUM ('RUNNING', 'CONNECTING', 'STOPPED', 'ERROR');
CREATE TYPE "CameraAssignmentKind" AS ENUM ('UNASSIGNED', 'AREA', 'ROOM');

ALTER TABLE "BiometricWorkstation" ADD COLUMN "cameraInventoryAt" TIMESTAMP(3);
ALTER TABLE "HotelCamera"
  ADD COLUMN "cameraWorkstationId" TEXT,
  ADD COLUMN "streamStatus" "CameraStreamStatus",
  ADD COLUMN "assignmentKind" "CameraAssignmentKind";

CREATE INDEX "HotelCamera_hotelId_cameraWorkstationId_idx" ON "HotelCamera"("hotelId", "cameraWorkstationId");

CREATE TABLE "HotelCameraRoomAssignment" (
  "hotelCameraId" TEXT NOT NULL,
  "effectiveAt" TIMESTAMP(3) NOT NULL,
  "roomId" TEXT,
  CONSTRAINT "HotelCameraRoomAssignment_pkey" PRIMARY KEY ("hotelCameraId", "effectiveAt"),
  CONSTRAINT "HotelCameraRoomAssignment_hotelCameraId_fkey" FOREIGN KEY ("hotelCameraId") REFERENCES "HotelCamera"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "HotelCameraRoomAssignment_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
