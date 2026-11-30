CREATE UNIQUE INDEX "CameraEvent_hotelId_eventId_key" ON "CameraEvent"("hotelId", "eventId");
DROP INDEX "CameraEvent_eventId_key";
