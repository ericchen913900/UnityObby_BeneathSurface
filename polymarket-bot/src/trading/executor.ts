import { OrderType, Side } from "@polymarket/clob-client";
import { canTradeLive, getConfig } from "../config.js";
import { logger } from "../logger.js";
import { getDb } from "../store/db.js";
import { getClobClient } from "./clobClient.js";
import type { BuiltOrder } from "./orderBuilder.js";
import { checkRisk, defaultCaps, type RiskState } from "./riskGuard.js";

export interface ExecutionResult {
  status: "dry" | "live" | "blocked" | "failed";
  orderRowId: number;
  clobOrderId?: string;
  reason?: string;
}

export async function executeOrder(
  decisionId: number,
  order: BuiltOrder,
  state: RiskState,
): Promise<ExecutionResult> {
  const cfg = getConfig();
  const db = getDb();

  const insertOrder = db.prepare(
    `INSERT INTO our_orders
     (decision_id, placed_at, status, clob_order_id, token_id, side, size, price, size_usd, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const now = Math.floor(Date.now() / 1000);

  const risk = checkRisk(order, state, defaultCaps());
  if (!risk.ok) {
    logger.warn({ reason: risk.reason, order }, "order blocked by risk guard");
    const info = insertOrder.run(
      decisionId,
      now,
      "blocked",
      null,
      order.tokenID,
      order.side === Side.BUY ? "BUY" : "SELL",
      order.size,
      order.price,
      order.sizeUsd,
      risk.reason ?? null,
    );
    return {
      status: "blocked",
      orderRowId: Number(info.lastInsertRowid),
      reason: risk.reason,
    };
  }

  if (!canTradeLive(cfg)) {
    const info = insertOrder.run(
      decisionId,
      now,
      "dry",
      null,
      order.tokenID,
      order.side === Side.BUY ? "BUY" : "SELL",
      order.size,
      order.price,
      order.sizeUsd,
      null,
    );
    logger.info({ order }, "DRY-RUN: order recorded but NOT sent");
    return { status: "dry", orderRowId: Number(info.lastInsertRowid) };
  }

  try {
    const client = await getClobClient();
    const resp = await client.createAndPostOrder(
      {
        tokenID: order.tokenID,
        price: order.price,
        side: order.side,
        size: order.size,
      },
      { tickSize: order.tickSize as "0.001" | "0.01" | "0.1", negRisk: order.negRisk },
      OrderType.GTC,
    );
    const clobOrderId = (resp as { orderID?: string; orderId?: string }).orderID
      ?? (resp as { orderID?: string; orderId?: string }).orderId
      ?? null;
    const info = insertOrder.run(
      decisionId,
      now,
      "live",
      clobOrderId,
      order.tokenID,
      order.side === Side.BUY ? "BUY" : "SELL",
      order.size,
      order.price,
      order.sizeUsd,
      null,
    );
    logger.info({ clobOrderId, order }, "LIVE order placed");
    return {
      status: "live",
      orderRowId: Number(info.lastInsertRowid),
      clobOrderId: clobOrderId ?? undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error({ err, order }, "live order placement failed");
    const info = insertOrder.run(
      decisionId,
      now,
      "failed",
      null,
      order.tokenID,
      order.side === Side.BUY ? "BUY" : "SELL",
      order.size,
      order.price,
      order.sizeUsd,
      msg,
    );
    return { status: "failed", orderRowId: Number(info.lastInsertRowid), reason: msg };
  }
}
