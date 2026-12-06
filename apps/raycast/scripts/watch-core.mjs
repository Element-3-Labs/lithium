// `ray develop` watches only this folder: a change in the shared code (packages/core, api-client)
// touches a command here, so the extension is built again with it.
import { utimesSync, watch } from "node:fs";

const shared = ["../../packages/core/src", "../../packages/api-client/src"];
let timer;
for (const folder of shared)
  watch(new URL(folder, import.meta.url.replace(/scripts\/[^/]+$/, "")), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const now = new Date();
      utimesSync(new URL("../src/lithium.tsx", import.meta.url), now, now);
    }, 200);
  });
