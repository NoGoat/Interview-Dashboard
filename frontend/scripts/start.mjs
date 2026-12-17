import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

if (!process.env.RENDER && !process.env.PORT) {
  const vite = await import("vite");
  const server = await vite.createServer();
  await server.listen();
  server.printUrls();
  server.bindCLIShortcuts({ print: true });
} else {
  const host = process.env.RENDER ? "0.0.0.0" : "127.0.0.1";
  const port = Number(process.env.PORT || 10000);
  const dist = new URL("../dist/", import.meta.url);
  const index = await readFile(new URL("index.html", dist));
  const types = {
    js: "text/javascript",
    css: "text/css",
    woff2: "font/woff2",
  };
  const api = new URL(
    "/api/service-usage",
    process.env.BACKEND_URL || "http://127.0.0.1:8080",
  );
  createServer(async (req, res) => {
    const path = req.url.split("?")[0];
    if (req.method !== "GET" && req.method !== "HEAD") {
      return res.writeHead(405, { Allow: "GET, HEAD" }).end();
    }
    if (path === "/" || path === "/index.html") {
      return res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(index);
    }
    if (path === "/api/service-usage") {
      try {
        const upstream = await fetch(api, {
          signal: AbortSignal.timeout(30000),
        });
        const data = await upstream.json();
        return res
          .writeHead(upstream.status, { "Content-Type": "application/json" })
          .end(JSON.stringify(data));
      } catch {
        return res
          .writeHead(502)
          .end("Service usage API unavailable. Check BACKEND_URL.");
      }
    }
    const asset = path.match(/^\/assets\/[\w.-]+\.(css|js|woff2)$/);
    if (asset) {
      try {
        const file = await readFile(new URL(path.slice(1), dist));
        return res
          .writeHead(200, { "Content-Type": types[asset[1]] })
          .end(file);
      } catch (error) {
        if (error.code !== "ENOENT") return res.writeHead(500).end();
      }
    }
    res.writeHead(404).end();
  }).listen(port, host, () =>
    console.log("Dashboard listening on " + host + ":" + port),
  );
}
