"use client";

import { useEffect, useRef } from "react";

import { toast } from "sonner";

type PermissionsWarningsAlertProps = {
  warnings: string[];
};

export function PermissionsWarningsAlert({ warnings }: PermissionsWarningsAlertProps) {
  const lastWarningsKeyRef = useRef<string>("");

  useEffect(() => {
    if (warnings.length === 0) {
      return;
    }

    const currentWarningsKey = warnings.join("\n");
    if (lastWarningsKeyRef.current === currentWarningsKey) {
      return;
    }

    lastWarningsKeyRef.current = currentWarningsKey;

    const description =
      warnings.length === 1
        ? warnings[0]
        : `${warnings[0]} (+${warnings.length - 1} cảnh báo khác)`;

    toast.error("Cảnh báo phân quyền", {
      id: "rbac-permissions-warning",
      description,
      duration: 5000,
    });
  }, [warnings]);

  return null;
}

