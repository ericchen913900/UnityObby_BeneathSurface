import { ClobClient } from "@polymarket/clob-client";
import { Wallet } from "@ethersproject/wallet";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { getConfig } from "../config.js";
import { logger } from "../logger.js";

const POLYGON_CHAIN_ID = 137;
const CREDS_FILE = resolve("data/creds.json");

let client: ClobClient | null = null;

interface ApiCreds {
  key: string;
  secret: string;
  passphrase: string;
}

function loadCreds(): ApiCreds | null {
  if (!existsSync(CREDS_FILE)) return null;
  try {
    return JSON.parse(readFileSync(CREDS_FILE, "utf-8")) as ApiCreds;
  } catch (err) {
    logger.warn({ err }, "failed to read creds file, will re-derive");
    return null;
  }
}

function saveCreds(creds: ApiCreds): void {
  writeFileSync(CREDS_FILE, JSON.stringify(creds, null, 2));
  try {
    chmodSync(CREDS_FILE, 0o600);
  } catch {
    // chmod may fail on Windows; not fatal
  }
}

/**
 * Initialize a ClobClient for live trading. Requires POLYGON_PRIVATE_KEY.
 *
 * On first run, derives L2 API credentials from the signer and persists them
 * to data/creds.json (chmod 600). Subsequent runs reuse the cached creds.
 */
export async function getClobClient(): Promise<ClobClient> {
  if (client) return client;
  const cfg = getConfig();
  if (!cfg.POLYGON_PRIVATE_KEY) {
    throw new Error("POLYGON_PRIVATE_KEY is not set; cannot initialize CLOB client");
  }
  const signer = new Wallet(cfg.POLYGON_PRIVATE_KEY);
  const funder = cfg.POLYMARKET_FUNDER_ADDRESS || signer.address;

  let creds = loadCreds();
  if (!creds) {
    const tmp = new ClobClient(cfg.CLOB_HOST, POLYGON_CHAIN_ID, signer);
    const derived = await tmp.createOrDeriveApiKey();
    creds = {
      key: derived.key,
      secret: derived.secret,
      passphrase: derived.passphrase,
    };
    saveCreds(creds);
    logger.info("derived and cached new Polymarket API credentials");
  }

  client = new ClobClient(
    cfg.CLOB_HOST,
    POLYGON_CHAIN_ID,
    signer,
    creds,
    cfg.POLYMARKET_SIGNATURE_TYPE,
    funder,
  );
  return client;
}

export function resetClobClient(): void {
  client = null;
}
