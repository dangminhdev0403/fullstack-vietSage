import type { CameraAssignmentItem, CameraEventsQuery, CameraOccupancyStatus, ConfiguredCamera } from "./types/camera-contract";

export type CameraDestination = "UNASSIGNED" | "AREA" | `ROOM:${string}`;
export type CameraJournalFilter = "ALL" | "VACANT_ENTRY" | CameraOccupancyStatus;

export function getJournalFilterQuery(filter: CameraJournalFilter): CameraEventsQuery {
  if (filter === "ALL") return {};
  if (filter === "VACANT_ENTRY") return { vacantEntryOnly: true };
  return { eventOccupancy: filter };
}

export function isDoorway(code: string) {
  return /^door_[0-9a-f]{32}$/.test(code);
}

export function getDoorwayLabel(code: string) {
  return isDoorway(code) ? `Vùng ${code.slice(5, 13).toUpperCase()}` : null;
}

export function getSyncedCameras(cameras: ConfiguredCamera[]) {
  return cameras.filter((camera) => camera.connectionStatus != null);
}

export function getCameraDestination(camera: ConfiguredCamera): CameraDestination {
  if (camera.roomId) return `ROOM:${camera.roomId}`;
  return camera.assignment === "AREA" || (!camera.assignment && camera.zone) ? "AREA" : "UNASSIGNED";
}

export function getChangedCameraAssignments(
  cameras: ConfiguredCamera[],
  drafts: Record<string, CameraDestination>,
): CameraAssignmentItem[] {
  return cameras.flatMap((camera): CameraAssignmentItem[] => {
    const destination = drafts[camera.id];
    if (!destination || destination === getCameraDestination(camera)) return [];
    const roomId = destination.startsWith("ROOM:") ? destination.slice(5) : null;
    return [{
      cameraId: camera.id,
      assignment: roomId ? "ROOM" : destination === "AREA" ? "AREA" : "UNASSIGNED",
      roomId: roomId || null,
    }];
  });
}
