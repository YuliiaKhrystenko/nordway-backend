import { spawn } from "node:child_process";
const children = [
  spawn(process.execPath, ["--watch", "server/index.mjs"], {
    stdio: "inherit",
  }),
  spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "--host",
      "127.0.0.1",
      "--port",
      "4175",
      "--strictPort",
    ],
    { stdio: "inherit" },
  ),
];
let stopped = false;
const stop = () => {
  if (stopped) return;
  stopped = true;
  children.forEach((c) => c.kill("SIGTERM"));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
children.forEach((child) =>
  child.on("exit", () => {
    stop();
  }),
);
