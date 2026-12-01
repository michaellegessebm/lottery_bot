import { logger } from "./logger";
import {
  announceResult,
  findCurrentHold,
  formatChoice,
  getAdminState,
  getLotteryState,
  getPaymentSettings,
  loadTelegramUpdateOffset,
  listPendingReservations,
  reserveChoice,
  reviewPaymentByTelegram,
  submitPaymentReference,
  saveTelegramUpdateId,
  upsertTelegramPlayer,
  type LotteryGame,
  type TelegramPlayer,
} from "./lottery";
import {
  answerTelegramCallback,
  getTelegramUpdates,
  sendTelegramMessage,
  telegramRequest,
  type TelegramInlineButton,
  type TelegramReplyMarkup,
  type TelegramUpdate,
} from "./telegram-api";
import { isTelegramAdmin } from "./telegram-auth";

let botStarted = false;
let nextOffset: number | undefined;

function playerFromTelegram(
  user: { id: number; first_name: string; username?: string },
): TelegramPlayer {
  return {
    telegramId: String(user.id),
    firstName: user.first_name || "Player",
    username: user.username ?? null,
  };
}

function mainKeyboard(): TelegramReplyMarkup {
  const rows: TelegramInlineButton[][] = [
    [
      { text: "Choose a number", callback_data: "game:number" },
      { text: "Choose a group", callback_data: "game:group" },
    ],
  ];
  const deploymentDomain = process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
  const developmentDomain = process.env.REPLIT_DEV_DOMAIN?.trim();
  const inferredUrl = deploymentDomain || developmentDomain;
  const appUrl =
    process.env.LOTTERY_MINI_APP_URL ??
    (inferredUrl ? `https://${inferredUrl}` : undefined);
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (parsed.protocol === "https:") {
        rows.push([{ text: "Open Lottery Mini App", web_app: { url: appUrl } }]);
      }
    } catch {
      logger.warn("LOTTERY_MINI_APP_URL is not a valid URL.");
    }
  }
  return { inline_keyboard: rows };
}

function choiceKeyboard(game: LotteryGame, unavailable: number[]): TelegramReplyMarkup {
  const choices =
    game === "number"
      ? Array.from({ length: 100 }, (_, index) => index + 1)
      : Array.from({ length: 10 }, (_, index) => index * 10 + 1);
  const available = choices.filter((choice) => !unavailable.includes(choice));
  const columns = game === "number" ? 5 : 2;
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let index = 0; index < available.length; index += columns) {
    rows.push(
      available.slice(index, index + columns).map((choice) => ({
        text:
          game === "number"
            ? String(choice)
            : `${choice}-${Math.min(choice + 9, 100)}`,
        callback_data: `pick:${game}:${choice}`,
      })),
    );
  }
  return { inline_keyboard: rows };
}

async function notifyParticipants(
  telegramIds: string[],
  winningIds: string[],
  game: LotteryGame,
  winningChoice: number,
) {
  const uniqueIds = [...new Set(telegramIds)];
  await Promise.allSettled(
    uniqueIds.map((telegramId) =>
      sendTelegramMessage(
        telegramId,
        winningIds.includes(telegramId)
          ? `The ${game} draw result is ${winningChoice}. Your choice matched. You won. The administrator will contact you about the prize.`
          : `The ${game} draw result is ${winningChoice}. Your choice did not win this draw.`,
      ),
    ),
  );
}

async function sendStart(chatId: string, player: TelegramPlayer) {
  await upsertTelegramPlayer(player);
  const settings = getPaymentSettings();
  await sendTelegramMessage(
    chatId,
    `Welcome, ${player.firstName}. Choose one number from 1–100 or one group from 1–10 through 91–100. Each choice costs ${settings.ticketPriceBirr} Birr. A choice is held for 15 minutes while you pay. After sending your transaction reference, the administrator reviews it before the draw.`,
    mainKeyboard(),
  );
}

async function sendGameChoices(
  chatId: string,
  player: TelegramPlayer,
  game: LotteryGame,
) {
  const state = await getLotteryState(player);
  const unavailable = state.unavailable[game];
  const choices =
    game === "number"
      ? 100 - unavailable.length
      : 10 - unavailable.length;
  const title =
    game === "number"
      ? "Choose one available number from 1 to 100."
      : "Choose one available group. Groups are 1–10, 11–20, and so on through 91–100.";
  await sendTelegramMessage(
    chatId,
    `${title}\n${choices} choices available.`,
    choiceKeyboard(game, unavailable),
  );
}

async function handleAdminCommand(
  chatId: string,
  player: TelegramPlayer,
  command: string,
  args: string[],
) {
  if (!isTelegramAdmin(player.telegramId)) {
    await sendTelegramMessage(chatId, "Administrator access is required.");
    return;
  }

  if (command === "/admin") {
    const state = await getAdminState();
    await sendTelegramMessage(
      chatId,
      `Admin panel\nPlayers: ${state.counts.players}\nActive choices: ${state.counts.activeReservations}\nPayments to review: ${state.counts.pendingReviews}\n\nCommands:\n/pending — list submitted references\n/approve ID — confirm a payment\n/reject ID — reject a reference and release the choice\n/draw number 42 — announce a winning number\n/draw group 42 — announce a winning number for group game\n/myid — show your Telegram ID`,
    );
    return;
  }

  if (command === "/pending") {
    const pending = await listPendingReservations();
    if (pending.length === 0) {
      await sendTelegramMessage(chatId, "There are no payment references waiting for review.");
      return;
    }
    const lines = pending.map(
      (entry) =>
        `#${entry.id} ${entry.playerName ?? "Player"} — ${entry.game} ${formatChoice(entry.game, entry.choice)} — reference: ${entry.transactionReference ?? "missing"}`,
    );
    await sendTelegramMessage(chatId, lines.join("\n"));
    return;
  }

  if (command === "/approve" || command === "/reject") {
    const reservationId = Number(args[0]);
    if (!Number.isInteger(reservationId) || reservationId < 1) {
      await sendTelegramMessage(chatId, `Usage: ${command} RESERVATION_ID`);
      return;
    }
    const result = await reviewPaymentByTelegram(
      reservationId,
      command === "/approve",
    );
    await sendTelegramMessage(
      result.telegramId,
      command === "/approve"
        ? `Your payment reference was approved. Your ${result.game} choice ${formatChoice(result.game, result.reservation.choice)} is confirmed.`
        : `Your payment reference was rejected. Your choice has been released. You can choose again with /start.`,
    );
    await sendTelegramMessage(chatId, `Reservation #${reservationId} reviewed.`);
    return;
  }

  if (command === "/draw") {
    const game = args[0] as LotteryGame;
    const winningNumber = Number(args[1]);
    if (
      (game !== "number" && game !== "group") ||
      !Number.isInteger(winningNumber) ||
      winningNumber < 1 ||
      winningNumber > 100
    ) {
      await sendTelegramMessage(chatId, "Usage: /draw number 42 or /draw group 42");
      return;
    }
    const result = await announceResult(game, winningNumber);
    await notifyParticipants(
      result.participantTelegramIds,
      result.winnerTelegramIds,
      game,
      result.winningChoice,
    );
    const winners =
      result.winnerNames.length > 0
        ? result.winnerNames.join(", ")
        : "No confirmed players chose the winning option.";
    await sendTelegramMessage(
      chatId,
      `Result announced. Winning number: ${winningNumber}. Winning choice: ${result.displayChoice}. ${winners}`,
    );
    return;
  }

  await sendTelegramMessage(chatId, "Unknown administrator command. Use /admin for help.");
}

async function handleMessage(update: NonNullable<TelegramUpdate["message"]>) {
  if (!update.from || update.chat.id !== update.from.id) {
    if (update.from) {
      await sendTelegramMessage(
        String(update.chat.id),
        "For privacy, please open a private chat with the lottery bot and continue there.",
      );
    }
    return;
  }
  const player = playerFromTelegram(update.from);
  const chatId = String(update.chat.id);
  const text = update.text?.trim() ?? "";
  const [rawCommand, ...args] = text.split(/\s+/);
  const command = rawCommand?.split("@")[0]?.toLowerCase() ?? "";

  if (command === "/start") {
    await sendStart(chatId, player);
    return;
  }
  if (command === "/myid") {
    await sendTelegramMessage(chatId, `Your Telegram user ID is ${player.telegramId}.`);
    return;
  }
  if (command === "/status") {
    const state = await getLotteryState(player);
    const entries = state.reservations;
    await sendTelegramMessage(
      chatId,
      entries.length === 0
        ? "You have no current reservations."
        : entries
            .map(
              (entry) =>
                `#${entry.id} ${entry.game} ${formatChoice(entry.game, entry.choice)} — ${entry.status}${entry.status === "held" ? ` until ${new Date(entry.heldUntil).toLocaleTimeString("en-ET", { timeZone: "Africa/Addis_Ababa" })}` : ""}`,
            )
            .join("\n"),
    );
    return;
  }
  if (["/admin", "/pending", "/approve", "/reject", "/draw"].includes(command)) {
    await handleAdminCommand(chatId, player, command, args);
    return;
  }
  if (text.startsWith("/")) {
    await sendTelegramMessage(chatId, "Use /start to choose a game or /status to check your reservation.");
    return;
  }

  const hold = await findCurrentHold(player.telegramId);
  if (!hold) {
    await sendTelegramMessage(
      chatId,
      "I couldn't find an active 15-minute hold for your account. Use /start to choose an available number or group.",
    );
    return;
  }
  const updated = await submitPaymentReference(player, hold.id, text);
  await sendTelegramMessage(
    chatId,
    `Reference received for ${updated.game} ${formatChoice(updated.game, updated.choice)}. It is waiting for administrator review. Your choice remains reserved until the draw is announced.`,
  );
}

async function handleCallback(update: NonNullable<TelegramUpdate["callback_query"]>) {
  if (!update.message) {
    await answerTelegramCallback(update.id, "Open the bot chat to continue.");
    return;
  }
  if (update.message.chat.id !== update.from.id) {
    await answerTelegramCallback(update.id, "Please continue in a private chat.");
    return;
  }

  const player = playerFromTelegram(update.from);
  const chatId = String(update.message.chat.id);
  const [action, gameValue, choiceValue] = (update.data ?? "").split(":");
  try {
    if (action === "game" && (gameValue === "number" || gameValue === "group")) {
      await answerTelegramCallback(update.id);
      await sendGameChoices(chatId, player, gameValue);
      return;
    }
    if (
      action === "pick" &&
      (gameValue === "number" || gameValue === "group") &&
      choiceValue
    ) {
      const choice = Number(choiceValue);
      const reservation = await reserveChoice(player, gameValue, choice);
      const settings = getPaymentSettings();
      await answerTelegramCallback(update.id, "Choice held for 15 minutes.");
      await sendTelegramMessage(
        chatId,
        `Your ${gameValue} choice ${formatChoice(gameValue, choice)} is held until ${new Date(reservation.heldUntil).toLocaleTimeString("en-ET", { timeZone: "Africa/Addis_Ababa" })} East Africa Time.\n\nDeposit ${settings.ticketPriceBirr} Birr using:\n${settings.paymentInstructions}\n\nThen reply to this message with your transaction reference. The administrator will review it. A reference alone does not confirm payment.`,
      );
      return;
    }
    await answerTelegramCallback(update.id, "This action is no longer available.");
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to complete that action.";
    await answerTelegramCallback(update.id, message.slice(0, 180));
    await sendTelegramMessage(chatId, message);
  }
}

async function handleUpdate(update: TelegramUpdate): Promise<void> {
  if (update.message) await handleMessage(update.message);
  if (update.callback_query) await handleCallback(update.callback_query);
}

async function poll(): Promise<void> {
  while (botStarted) {
    try {
      const updates = await getTelegramUpdates(nextOffset);
      for (const update of updates) {
        try {
          await handleUpdate(update);
        } catch {
          logger.warn({ updateId: update.update_id }, "Telegram update handling failed.");
        }
        try {
          await saveTelegramUpdateId(update.update_id);
          nextOffset = update.update_id + 1;
        } catch {
          logger.error({ updateId: update.update_id }, "Could not save Telegram update progress.");
          await new Promise((resolve) => setTimeout(resolve, 2500));
          break;
        }
      }
    } catch {
      if (botStarted) {
        logger.warn("Telegram polling failed; retrying shortly.");
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }
    }
  }
}

export function startTelegramBot(): void {
  if (botStarted) return;
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    logger.warn("Telegram bot is disabled because TELEGRAM_BOT_TOKEN is missing.");
    return;
  }
  botStarted = true;
  void (async () => {
    try {
      const webhookInfo = await telegramRequest<{ url: string }>(
        "getWebhookInfo",
        {},
      );
      if (webhookInfo.url) {
        logger.error(
          "Telegram bot has an existing webhook; polling was not started.",
        );
        botStarted = false;
        return;
      }
      nextOffset = await loadTelegramUpdateOffset();
      logger.info("Telegram lottery bot polling started.");
      void poll();
    } catch {
      logger.error("Telegram bot could not check its polling configuration.");
      botStarted = false;
    }
  })();
}
