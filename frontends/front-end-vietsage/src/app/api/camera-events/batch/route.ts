import { forwardCameraEvent } from "../forward-camera-event";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return forwardCameraEvent(request, "batch");
}
