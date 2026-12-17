import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:net";

const host = "127.0.0.1";
const apiPort = Number(process.env.API_PORT || 8080);
const webPort = Number(process.env.WEB_PORT || 5173);
const children = new Set();
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    try {
      // Stop the entire process group, including Maven's Spring Boot JVM.
      process.kill(-child.pid, "SIGTERM");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

function run(cwd, command, args, oneShot = false) {
  const child = spawn(command, args, {
    cwd,
    stdio: "inherit",
    detached: true,
    env: { ...process.env, API_PORT: String(apiPort) },
  });
  children.add(child);
  child.on("error", (error) => {
    children.delete(child);
    console.error(error.message);
    stop(1);
  });
  child.on("exit", (code) => {
    children.delete(child);
    if (!oneShot || code !== 0) stop(code ?? 1);
  });
  return child;
}

async function checkPort(port) {
  const server = createServer();
  server.listen(port, host);
  await once(server, "listening");
  server.close();
  await once(server, "close");
}

async function start() {
  if (apiPort === webPort) throw Error("API_PORT and WEB_PORT must differ.");
  await Promise.all([apiPort, webPort].map(checkPort));
  if (!existsSync("frontend/node_modules/.bin/vite")) {
    await once(run("frontend", "npm", ["ci"], true), "exit");
  }
  if (stopping) return;
  run("backend", "./mvnw", [
    "spring-boot:run",
    "-Dspring-boot.run.arguments=--server.address=" +
      host +
      " --server.port=" +
      apiPort,
  ]);
  // Avoid showing an API error on first load while Spring is starting.
  while (!stopping) {
    try {
      const response = await fetch(
        "http://" + host + ":" + apiPort + "/api/service-usage",
        {
          signal: AbortSignal.timeout(2000),
        },
      );
      await response.body?.cancel();
      if (!response.ok) throw Error("API returned HTTP " + response.status);
      break;
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED" && error.name !== "TimeoutError")
        throw error;
      await delay(400);
    }
  }
  if (!stopping)
    run("frontend", "npm", [
      "run",
      "dev",
      "--",
      "--host",
      host,
      "--port",
      String(webPort),
      "--strictPort",
    ]);
}
start().catch((error) => {
  console.error(error.message);
  if (error.code === "EADDRINUSE")
    console.error(
      "Stop the existing server or choose different API_PORT and WEB_PORT values.",
    );
  stop(1);
});
