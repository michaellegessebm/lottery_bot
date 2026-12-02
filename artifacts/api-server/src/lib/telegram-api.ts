import { readFile } from "node:fs/promises";

export type TelegramInlineButton = {
  text: string;
  callback_data?: string;
  web_app?: { url: string };
};

export type TelegramInlineKeyboardMarkup = {
  inline_keyboard: TelegramInlineButton[][];
};

export type TelegramReplyKeyboardButton = {
  text: string;
  request_contact?: boolean;
};

export type TelegramReplyKeyboardMarkup = {
  keyboard: TelegramReplyKeyboardButton[][];
  resize_keyboard?: boolean;
  one_time_keyboard?: boolean;
  input_field_placeholder?: string;
};

export type TelegramRemoveKeyboardMarkup = {
  remove_keyboard: true;
};

export type TelegramReplyMarkup =
  | TelegramInlineKeyboardMarkup
  | TelegramReplyKeyboardMarkup
  | TelegramRemoveKeyboardMarkup;

export type TelegramUpdate = {
  update_id: number;
  message?: {
    text?: string;
    caption?: string;
    chat: { id: number };
    photo?: Array<{
      file_id: string;
      file_size?: number;
    }>;
    contact?: {
      phone_number: string;
      first_name: string;
      last_name?: string;
      user_id?: number;
    };
    from?: {
      id: number;
      first_name: string;
      username?: string;
    };
  };
  callback_query?: {
    id: string;
    data?: string;
    from: { id: number; first_name: string; username?: string };
    message?: { chat: { id: number } };
  };
};

type TelegramResponse<T> = {
  ok: boolean;
  result?: T;
};

export async function telegramRequest<T>(
  method: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured.");

  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(35_000),
  });
  const result = (await response.json()) as TelegramResponse<T>;
  if (!response.ok || !result.ok || result.result === undefined) {
    throw new Error(`Telegram API request ${method} failed.`);
  }
  return result.result;
}

export async function sendTelegramMessage(
  chatId: string,
  text: string,
  replyMarkup?: TelegramReplyMarkup,
): Promise<void> {
  await telegramRequest("sendMessage", {
    chat_id: chatId,
    text,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export async function sendTelegramPhoto(
  chatId: string,
  caption: string,
  replyMarkup?: TelegramReplyMarkup,
): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured.");

  const imageBytes = await readFile(
    new URL("../assets/lottery-number-prize.jpg", import.meta.url),
  );
  const form = new FormData();
  form.set("chat_id", chatId);
  form.set("caption", caption);
  if (replyMarkup) form.set("reply_markup", JSON.stringify(replyMarkup));
  form.set(
    "photo",
    new Blob([new Uint8Array(imageBytes)], { type: "image/jpeg" }),
    "lottery-number-prize.jpg",
  );

  const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(35_000),
  });
  const result = (await response.json()) as TelegramResponse<unknown>;
  if (!response.ok || !result.ok || result.result === undefined) {
    throw new Error("Telegram API request sendPhoto failed.");
  }
}

export async function sendTelegramPhotoFileId(
  chatId: string,
  fileId: string,
  caption: string,
): Promise<void> {
  await telegramRequest("sendPhoto", {
    chat_id: chatId,
    photo: fileId,
    caption,
  });
}

export async function answerTelegramCallback(
  callbackQueryId: string,
  text?: string,
  showAlert = false,
): Promise<void> {
  await telegramRequest("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
    ...(showAlert ? { show_alert: true } : {}),
  });
}

export async function getTelegramUpdates(
  offset: number | undefined,
  timeout = 25,
): Promise<TelegramUpdate[]> {
  return telegramRequest("getUpdates", {
    ...(offset !== undefined ? { offset } : {}),
    timeout,
    allowed_updates: ["message", "callback_query"],
  });
}
