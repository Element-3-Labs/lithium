import { showHUD, showToast, Toast } from "@raycast/api";
import type { AppCommand } from "@lithium/core";
import { explain, loadCtx } from "./servers";

/** Sends one command to the app Raycast controls; says what happened, or why not. */
export async function run(command: AppCommand) {
  try {
    const { app } = await loadCtx(true);
    if (!app) throw new Error("No Lithium app is open");
    await showHUD(await app.send(command));
  } catch (e) {
    await showToast({ style: Toast.Style.Failure, title: "Lithium", message: explain(e) });
  }
}
