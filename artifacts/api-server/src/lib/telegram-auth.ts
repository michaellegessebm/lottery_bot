import { createHmac, timingSafeEqual } from "node:crypto";
import type { TelegramPlayer } from "./lottery";

export class TelegramAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TelegramAuthError";
  }
}

export function verifyTelegramInitData(initData: string): TelegramPlayer {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new TelegramAuthError("Telegram bot is not configured.");

  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  const userValue = params.get("user");
  if (!receivedHash || !userValue || !Number.isFinite(authDate)) {
    throw new TelegramAuthError("Open this page from the Telegram bot.");
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (authDate > nowSeconds + 300 || nowSeconds - authDate > 24 * 60 * 60) {
    throw new TelegramAuthError("Telegram session expired. Reopen the Mini App.");
  }

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== "hash")
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(token).digest();
  const expectedHash = createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest();

  let providedHash: Buffer;
  try {
    providedHash = Buffer.from(receivedHash, "hex");
  } catch {
    throw new TelegramAuthError("Invalid Telegram session.");
  }
  if (
    providedHash.length !== expectedHash.length ||
    !timingSafeEqual(providedHash, expectedHash)
  ) {
    throw new TelegramAuthError("Invalid Telegram session.");
  }

  let user: unknown;
  try {
    user = JSON.parse(userValue);
  } catch {
    throw new TelegramAuthError("Invalid Telegram user data.");
  }
  if (
    !user ||
    typeof user !== "object" ||
    !("id" in user) ||
    !("first_name" in user) ||
    (typeof user.id !== "number" && typeof user.id !== "string") ||
    typeof user.first_name !== "string"
  ) {
    throw new TelegramAuthError("Invalid Telegram user data.");
  }
  const telegramUser = user as {
    id: number | string;
    first_name: string;
    username?: unknown;
  };

  return {
    telegramId: String(telegramUser.id),
    firstName: telegramUser.first_name.slice(0, 120),
    username:
      typeof telegramUser.username === "string"
        ? telegramUser.username.slice(0, 64)
        : null,
  };
}

export function getTelegramAdminIds(): string[] {
  return (process.env.TELEGRAM_ADMIN_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

export function isTelegramAdmin(telegramId: string): boolean {
  return getTelegramAdminIds().includes(telegramId);
}
