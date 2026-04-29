import { config as loadDotenv } from "dotenv";
import { z } from "zod";

loadDotenv();

const Schema = z.object({
  // Empty allowed: read-only flows (scan/analyze) and dry-run pipeline tests
  // don't need it. The Anthropic client lazily checks for it before any call.
  ANTHROPIC_API_KEY: z.string().default(""),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-4-6"),

  POLYGON_PRIVATE_KEY: z.string().default(""),
  POLYMARKET_FUNDER_ADDRESS: z.string().default(""),
  POLYMARKET_SIGNATURE_TYPE: z.coerce.number().int().min(0).max(2).default(0),

  LIVE_TRADING: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  MAX_TRADE_USD: z.coerce.number().positive().default(10),
  MAX_DAILY_LOSS_USD: z.coerce.number().positive().default(50),
  MAX_EXPOSURE_USD: z.coerce.number().positive().default(200),
  MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.7),

  SCAN_LOOKBACK_DAYS: z.coerce.number().int().positive().default(90),
  TOP_K: z.coerce.number().int().positive().default(20),
  SIGNAL_WINDOW_HOURS: z.coerce.number().int().positive().default(48),
  MIN_CONSENSUS: z.coerce.number().int().positive().default(3),
  MIN_TRADE_SIZE_USD: z.coerce.number().nonnegative().default(50),

  LOOP_INTERVAL_MINUTES: z.coerce.number().int().positive().default(15),
  KILL_SWITCH_FILE: z.string().default(".kill"),

  DATA_API_HOST: z.string().url().default("https://data-api.polymarket.com"),
  GAMMA_API_HOST: z.string().url().default("https://gamma-api.polymarket.com"),
  CLOB_HOST: z.string().url().default("https://clob.polymarket.com"),

  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),
  NODE_ENV: z.string().default("development"),
});

export type Config = z.infer<typeof Schema>;

let cached: Config | null = null;

export function getConfig(): Config {
  if (cached) return cached;
  const parsed = Schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n  ");
    throw new Error(`Invalid environment configuration:\n  ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export function canTradeLive(cfg: Config): boolean {
  return cfg.LIVE_TRADING && cfg.POLYGON_PRIVATE_KEY.length > 0;
}
