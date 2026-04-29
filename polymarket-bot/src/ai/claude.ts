import Anthropic from "@anthropic-ai/sdk";
import { getConfig } from "../config.js";

let client: Anthropic | null = null;

export function getAnthropic(): Anthropic {
  if (client) return client;
  const cfg = getConfig();
  if (!cfg.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is not set; cannot call Claude.");
  }
  client = new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY });
  return client;
}
