"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HttpError } from "@/core/http/http-error";
import { cameraRepository } from "../repositories/camera-repository";
import type { CameraLiveSessionResponse, ConfiguredCamera } from "../types/camera-contract";

export type LiveStreamState =
  | "idle"
  | "starting"
  | "waiting_station"
  | "connecting"
  | "connected"
  | "failed"
  | "closed";

export type LiveStreamErrorCode =
  | "BROWSER_UNSUPPORTED"
  | "SOURCE_UNAVAILABLE"
  | "NEGOTIATION_FAILED"
  | "P2P_FAILED"
  | "TIMEOUT"
  | "ACCESS_DENIED"
  | "SESSION_CLOSED";

type UseCameraLiveStreamOptions = {
  hotelId: string;
  camera: ConfiguredCamera | null;
  autoStart?: boolean;
};

type LiveAttempt = {
  hotelId: string;
  cameraId: string;
  controller: AbortController;
  peer?: RTCPeerConnection;
  session?: Promise<CameraLiveSessionResponse>;
  timer?: ReturnType<typeof setTimeout>;
  hasFrames: boolean;
};

const STUN_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }];
const CANDIDATE_GATHERING_TIMEOUT_MS = 1_500;
const STATION_POLL_INTERVAL_MS = 1_000;
const STATION_POLL_TIMEOUT_MS = 30_000;
const PLAYBACK_TIMEOUT_MS = 20_000;
const LEASE_RENEW_INTERVAL_MS = 15_000;

function waitForIceGathering(peer: RTCPeerConnection, signal: AbortSignal) {
  if (peer.iceGatheringState === "complete" || signal.aborted) return Promise.resolve();

  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      peer.removeEventListener("icegatheringstatechange", onStateChange);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const onStateChange = () => {
      if (peer.iceGatheringState === "complete") finish();
    };
    const timer = setTimeout(finish, CANDIDATE_GATHERING_TIMEOUT_MS);
    peer.addEventListener("icegatheringstatechange", onStateChange);
    signal.addEventListener("abort", finish, { once: true });
  });
}

function waitForNextRequest(delayMs: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve();

  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, delayMs);
    signal.addEventListener("abort", finish, { once: true });
  });
}

export function useCameraLiveStream({
  hotelId,
  camera,
  autoStart = false,
}: UseCameraLiveStreamOptions) {
  const [state, setState] = useState<LiveStreamState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<LiveStreamErrorCode | null>(null);
  const [isReceivingFrames, setIsReceivingFrames] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const attemptRef = useRef<LiveAttempt | null>(null);
  const closingRef = useRef<Promise<unknown>>(Promise.resolve());
  const cameraId = camera?.id;

  const cleanup = useCallback(() => {
    const attempt = attemptRef.current;
    if (!attempt) return closingRef.current;

    attemptRef.current = null;
    attempt.controller.abort();
    clearTimeout(attempt.timer);
    attempt.peer?.close();
    if (videoRef.current) videoRef.current.srcObject = null;

    if (attempt.session) {
      // Wait for in-flight creation so closing immediately cannot orphan a session.
      closingRef.current = attempt.session
        .then(({ sessionId }) =>
          cameraRepository.closeLiveSession(attempt.hotelId, attempt.cameraId, sessionId),
        )
        .catch(() => {
          // A session that could not be closed remotely expires without renewal.
        });
    }
    return closingRef.current;
  }, []);

  const stop = useCallback(() => {
    void cleanup();
    setIsReceivingFrames(false);
    setState("closed");
  }, [cleanup]);

  const onVideoFrame = useCallback(() => {
    const attempt = attemptRef.current;
    if (!attempt || !videoRef.current?.srcObject) return;

    attempt.hasFrames = true;
    setIsReceivingFrames(true);
    if (attempt.peer?.connectionState === "connected") {
      clearTimeout(attempt.timer);
      setState("connected");
    }
  }, []);

  const start = useCallback(async () => {
    if (!cameraId) return;

    const previousClose = cleanup();
    const attempt: LiveAttempt = {
      hotelId,
      cameraId,
      controller: new AbortController(),
      hasFrames: false,
    };
    attemptRef.current = attempt;
    const { signal } = attempt.controller;
    const fail = (code: LiveStreamErrorCode, message: string) => {
      if (signal.aborted) return;
      void cleanup();
      setIsReceivingFrames(false);
      setErrorCode(code);
      setErrorMessage(message);
      setState("failed");
    };

    setState("starting");
    setErrorMessage(null);
    setErrorCode(null);
    setIsReceivingFrames(false);

    await previousClose;
    if (signal.aborted) return;

    if (typeof RTCPeerConnection === "undefined") {
      fail("BROWSER_UNSUPPORTED", "Trình duyệt chưa hỗ trợ xem camera trực tiếp.");
      return;
    }

    const failConnection = () =>
      fail("P2P_FAILED", "Mất kết nối trực tiếp với Trạm lễ tân.");

    let hasActiveSession = false;
    try {
      const peer = new RTCPeerConnection({ iceServers: STUN_SERVERS });
      attempt.peer = peer;
      peer.ontrack = (event) => {
        const video = videoRef.current;
        if (signal.aborted || !video) return;
        video.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void video.play().catch(() => {
          // The playback deadline covers a blocked or missing first frame.
        });
      };
      peer.onconnectionstatechange = () => {
        if (signal.aborted) return;
        if (peer.connectionState === "failed") {
          failConnection();
        } else if (peer.connectionState === "disconnected") {
          setState("connecting");
          clearTimeout(attempt.timer);
          attempt.timer = setTimeout(failConnection, 3_000);
        } else if (peer.connectionState === "connected" && attempt.hasFrames) {
          clearTimeout(attempt.timer);
          setState("connected");
        }
      };

      peer.addTransceiver("video", { direction: "recvonly" });
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await waitForIceGathering(peer, signal);
      if (signal.aborted) return;

      const offerSdp = peer.localDescription?.sdp ?? offer.sdp;
      if (!offerSdp) {
        fail("NEGOTIATION_FAILED", "Không thể chuẩn bị phiên xem trực tiếp.");
        return;
      }

      attempt.session = cameraRepository.createLiveSession(hotelId, cameraId, offerSdp);
      const created = await attempt.session;
      if (signal.aborted) return;

      hasActiveSession = true;
      const { sessionId } = created;
      setState("waiting_station");
      attempt.timer = setTimeout(
        () => fail("TIMEOUT", "Trạm lễ tân chưa phản hồi sau 30 giây."),
        STATION_POLL_TIMEOUT_MS,
      );

      let session = created;
      while (session.status === "OFFERED" && !signal.aborted) {
        await waitForNextRequest(STATION_POLL_INTERVAL_MS, signal);
        if (signal.aborted) return;
        session = await cameraRepository.getLiveSession(hotelId, cameraId, sessionId, signal);
      }
      if (signal.aborted) return;

      if (session.status === "CLOSED" || session.status === "EXPIRED") {
        fail("SESSION_CLOSED", "Phiên xem trực tiếp đã kết thúc.");
        return;
      }
      if (session.errorCode === "SOURCE_UNAVAILABLE") {
        fail("SOURCE_UNAVAILABLE", "Camera chưa sẵn sàng trên Trạm lễ tân.");
        return;
      }
      if (session.status !== "ANSWERED" || !session.answerSdp) {
        fail("NEGOTIATION_FAILED", "Trạm lễ tân không thể bắt đầu phiên xem trực tiếp.");
        return;
      }
      clearTimeout(attempt.timer);
      attempt.timer = setTimeout(
        () => fail("TIMEOUT", "Camera chưa gửi được hình ảnh."),
        PLAYBACK_TIMEOUT_MS,
      );
      setState("connecting");
      const normalizedAnswerSdp = `${session.answerSdp.trim().replace(/\r?\n/g, "\r\n")}\r\n`;
      await peer.setRemoteDescription({ type: "answer", sdp: normalizedAnswerSdp });
      while (!signal.aborted) {
        await waitForNextRequest(LEASE_RENEW_INTERVAL_MS, signal);
        if (signal.aborted) return;
        session = await cameraRepository.renewLiveSession(
          hotelId,
          cameraId,
          sessionId,
          AbortSignal.any([signal, AbortSignal.timeout(LEASE_RENEW_INTERVAL_MS)]),
        );
        if (session.status !== "ANSWERED") {
          fail("SESSION_CLOSED", "Phiên xem trực tiếp đã kết thúc.");
        }
      }
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        fail(
          "ACCESS_DENIED",
          error.status === 401 ? "Phiên đăng nhập đã hết hạn." : "Bạn không có quyền xem camera này.",
        );
      } else if (error instanceof HttpError && (error.status === 404 || error.status === 410)) {
        if (hasActiveSession) {
          fail("SESSION_CLOSED", "Phiên xem trực tiếp đã kết thúc.");
        } else {
          fail("SOURCE_UNAVAILABLE", "Camera này hiện không khả dụng.");
        }
      } else if (error instanceof HttpError && error.status === 409) {
        fail("SOURCE_UNAVAILABLE", "Camera đang có phiên xem trực tiếp khác.");
      } else {
        fail("P2P_FAILED", "Không thể thiết lập hoặc duy trì phiên xem với Trạm lễ tân.");
      }
    }
  }, [cameraId, cleanup, hotelId]);

  useEffect(() => {
    let canceled = false;
    if (autoStart) {
      queueMicrotask(() => {
        if (!canceled) void start();
      });
    }
    return () => {
      canceled = true;
      void cleanup();
    };
  }, [autoStart, cleanup, start]);

  return { state, errorMessage, errorCode, isReceivingFrames, videoRef, start, stop, onVideoFrame };
}
