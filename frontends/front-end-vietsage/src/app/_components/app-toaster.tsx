"use client";

import { Toaster } from "sonner";

export function AppToaster() {
  return (
    <Toaster
      position="top-right"
      theme="light"
      closeButton
      expand={false}
      visibleToasts={3}
      gap={8}
      duration={2500}
      toastOptions={{
        className: "!font-sans !rounded-2xl text-sm !shadow-lg",
        duration: 2500,
      }}
    />
  );
}
