import { Command } from "commander";
import { canTradeLive, getConfig } from "./config.js";
import { logger } from "./logger.js";
import { runOneCycle } from "./strategy/pipeline.js";

const program = new Command();
program
  .name("polymarket-bot")
  .description("Polymarket smart-money copy-trading bot powered by Claude")
  .version("0.1.0");

program
  .command("run")
  .description("Run one full pipeline cycle")
  .option("--max-candidates <n>", "limit candidates scanned (for fast iteration)", parseInt)
  .action(async (opts) => {
    const cfg = getConfig();
    logger.info(
      {
        liveTrading: canTradeLive(cfg),
        maxTradeUsd: cfg.MAX_TRADE_USD,
        minConfidence: cfg.MIN_CONFIDENCE,
        topK: cfg.TOP_K,
        lookbackDays: cfg.SCAN_LOOKBACK_DAYS,
      },
      "starting cycle",
    );
    const r = await runOneCycle({ maxCandidates: opts.maxCandidates });
    logger.info(r, "cycle complete");
  });

program
  .command("loop")
  .description("Run the pipeline on a fixed interval (Ctrl-C to stop)")
  .option("--max-candidates <n>", "limit candidates scanned", parseInt)
  .action(async (opts) => {
    const cfg = getConfig();
    let stopping = false;
    process.on("SIGINT", () => {
      logger.info("SIGINT received; will stop after current cycle");
      stopping = true;
    });
    while (!stopping) {
      const start = Date.now();
      try {
        const r = await runOneCycle({ maxCandidates: opts.maxCandidates });
        logger.info(r, "cycle complete");
      } catch (err) {
        logger.error({ err }, "cycle failed");
      }
      if (stopping) break;
      const waitMs = cfg.LOOP_INTERVAL_MINUTES * 60 * 1000 - (Date.now() - start);
      if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    }
    logger.info("loop stopped");
  });

program.parseAsync(process.argv).catch((err) => {
  logger.error({ err }, "fatal");
  process.exit(1);
});
