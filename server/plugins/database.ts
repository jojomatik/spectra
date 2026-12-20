import { initializeDatabase } from "../utils/database";

export default defineNitroPlugin(async () => {
  await initializeDatabase();
});
