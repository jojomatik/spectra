import { defineEventHandler } from "h3";
import { session } from "../../utils/api";

export default defineEventHandler(async (event) => {
  const { user } = await session(event);
  return { user };
});
