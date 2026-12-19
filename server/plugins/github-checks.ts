import { defineNitroPlugin } from "nitropack/runtime";
import { retryPendingChecks } from "../github/checks";

export default defineNitroPlugin((nitro) => {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await retryPendingChecks();
    } catch {
      console.error("Could not retry GitHub checks");
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => {
    void tick();
  }, 30_000);
  timer.unref();
  nitro.hooks.hook("close", () => {
    clearInterval(timer);
  });
});
