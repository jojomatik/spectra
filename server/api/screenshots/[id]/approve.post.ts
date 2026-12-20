import { defineEventHandler } from "h3";
import { decide } from "../../../utils/review";
export default defineEventHandler((event) =>
  decide(event, "screenshot", "approve"),
);
