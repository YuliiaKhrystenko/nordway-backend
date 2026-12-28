import { createApp } from "./app.mjs";
const { server, store } = createApp();
const host = process.env.HOST || "127.0.0.1",
  port = Number(process.env.PORT || 1337);
server.listen(port, host, () =>
  console.log(
    `Nordway CMS API: http://${host}:${port}\nNordway Studio: http://${host}:${port} (production build) or http://localhost:4175 (development)`,
  ),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(() => {
      store.close();
      process.exit(0);
    }),
  );
