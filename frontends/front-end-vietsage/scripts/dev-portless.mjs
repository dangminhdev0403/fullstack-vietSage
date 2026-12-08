import { spawn, spawnSync } from "node:child_process";

const mode = process.argv.includes("--start") ? "start" : "dev";
const isWin = process.platform === "win32";
const appPort = process.env.PORT || "3000";

const aliasResult = spawnSync(
  "portless",
  ["alias", "booking.vietsage", appPort],
  {
    shell: isWin,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  },
);

if (aliasResult.status !== 0 && aliasResult.stderr) {
  console.warn(`[portless] Warning registering booking alias: ${aliasResult.stderr.trim()}`);
}

console.log(`[portless] Main URL:    https://vietsage.localhost`);
console.log(`[portless] Booking URL: https://booking.vietsage.localhost`);

const child = spawn(
  "portless",
  ["vietsage", "--app-port", appPort, "pnpm", "exec", "next", mode, "-p", appPort],
  {
    shell: isWin,
    stdio: "inherit",
  },
);

const forwardSignal = (signal) => {
  if (!child.killed) {
    child.kill(signal);
  }
};

process.on("SIGINT", () => forwardSignal("SIGINT"));
process.on("SIGTERM", () => forwardSignal("SIGTERM"));

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
