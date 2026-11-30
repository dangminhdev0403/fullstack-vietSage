import type { CameraAssignmentItem, ConfiguredCamera } from "./types/camera-contract";

export type CameraDestination = "UNASSIGNED" | "AREA" | `ROOM:${string}`;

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
