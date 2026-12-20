import { defineEventHandler, setHeader } from "h3";
import { isDatabaseViewerEnabled } from "../../../utils/database-viewer";

export default defineEventHandler((event) => {
  setHeader(event, "Cache-Control", "no-store");
  return { enabled: isDatabaseViewerEnabled() };
});
