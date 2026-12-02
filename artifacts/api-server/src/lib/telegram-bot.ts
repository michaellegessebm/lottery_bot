import { logger } from "./logger";
import {
  announceResult,
  cancelReservation,
  findCurrentHold,
  findCurrentReceiptReservations,
  formatChoice,
  getAdminState,
  getLotteryState,
  getPlayerLanguage,
  getWinnerReservationForPlayer,
  getPaymentSettings,
  loadTelegramUpdateOffset,
  listPendingReservations,
  reserveChoice,
  reviewPaymentByTelegram,
  submitPaymentReference,
  setPlayerLanguage,
  saveTelegramUpdateId,
  upsertTelegramPlayer,
  type LotteryGame,
  type TelegramPlayer,
} from "./lottery";
import {
  botText,
  formatDrawDate,
  LOTTERY_PRIZES_BIRR,
  type Language,
} from "./bot-copy";
import { notifyDrawParticipants } from "./telegram-notifications";
import {
  answerTelegramCallback,
  getTelegramUpdates,
  sendTelegramMessage,
  sendTelegramPhoto,
  sendTelegramPhotoFileId,
  telegramRequest,
  type TelegramInlineButton,
  type TelegramReplyMarkup,
  type TelegramUpdate,
} from "./telegram-api";
import { getTelegramAdminIds, isTelegramAdmin } from "./telegram-auth";

let botStarted = false;
let nextOffset: number | undefined;
const pendingAdminDraws = new Map<
  string,
  { game: LotteryGame; expiresAt: number }
>();

function playerFromTelegram(
  user: { id: number; first_name: string; username?: string },
): TelegramPlayer {
  return {
    telegramId: String(user.id),
    firstName: user.first_name || "Player",
    username: user.username ?? null,
  };
}

function mainKeyboard(language: Language, isAdmin = false): TelegramReplyMarkup {
  const rows: TelegramInlineButton[][] = [
    [
      { text: botText(language, "chooseNumber"), callback_data: "game:number" },
      { text: botText(language, "chooseGroup"), callback_data: "game:group" },
    ],
    [{ text: botText(language, "language"), callback_data: "language" }],
  ];
  if (isAdmin) {
    rows.push([{ text: botText(language, "adminMenu"), callback_data: "admin:home" }]);
  }
  return { inline_keyboard: rows };
}

function choiceKeyboard(
  game: LotteryGame,
  unavailable: number[],
  availability: Array<{
    choice: number;
    status: "held" | "pending" | "paid";
  }>,
  language: Language,
  pageIndex = 0,
): TelegramReplyMarkup {
  const statusByChoice = new Map(
    availability.map(({ choice, status }) => [choice, status]),
  );
  const choices =
    game === "number"
      ? Array.from({ length: 100 }, (_, index) => index + 1)
      : Array.from({ length: 10 }, (_, index) => index * 10 + 1);
  const pageSize = game === "number" ? 25 : 10;
  const pageCount = Math.ceil(choices.length / pageSize);
  const currentPage = Math.max(0, Math.min(pageIndex, pageCount - 1));
  const pageChoices = choices.slice(
    currentPage * pageSize,
    (currentPage + 1) * pageSize,
  );
  const columns = game === "number" ? 5 : 2;
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let index = 0; index < pageChoices.length; index += columns) {
    rows.push(
      pageChoices.slice(index, index + columns).map((choice) => {
        const taken = unavailable.includes(choice);
        const status = statusByChoice.get(choice);
        const indicator =
          status === "paid" ? "🔴" : status ? "🔵" : "🟢";
        const value =
          game === "number"
            ? String(choice)
            : `${choice}-${Math.min(choice + 9, 100)}`;
        return {
          text: `${indicator} ${value}`,
          callback_data: `${taken ? "taken" : "pick"}:${game}:${choice}`,
        };
      }),
    );
  }
  if (pageCount > 1) {
    const pageControls: Array<{ text: string; callback_data: string }> = [];
    if (currentPage > 0) {
      pageControls.push({
        text: botText(language, "previousPage"),
        callback_data: `page:${game}:${currentPage - 1}`,
      });
    }
    if (currentPage < pageCount - 1) {
      pageControls.push({
        text: botText(language, "nextPage"),
        callback_data: `page:${game}:${currentPage + 1}`,
      });
    }
    rows.push(pageControls);
  }
  rows.push([{ text: botText(language, "backToMenu"), callback_data: "menu" }]);
  return { inline_keyboard: rows };
}

function languageKeyboard(): TelegramReplyMarkup {
  return {
    inline_keyboard: [
      [
        { text: "English", callback_data: "lang:en" },
        { text: "አማርኛ", callback_data: "lang:am" },
      ],
      [{ text: "Main menu / ዋና ምናሌ", callback_data: "menu" }],
    ],
  };
}

function adminKeyboard(language: Language): TelegramReplyMarkup {
  return {
    inline_keyboard: [
      [{ text: botText(language, "adminPending"), callback_data: "admin:pending" }],
      [
        {
          text: botText(language, "adminDrawNumber"),
          callback_data: "admin:draw:number",
        },
        {
          text: botText(language, "adminDrawGroup"),
          callback_data: "admin:draw:group",
        },
      ],
      [{ text: botText(language, "backToMenu"), callback_data: "menu" }],
    ],
  };
}

function drawPromptKeyboard(language: Language): TelegramReplyMarkup {
  return {
    inline_keyboard: [
      [
        {
          text: botText(language, "drawPromptCancelled"),
          callback_data: "admin:cancel-draw",
        },
      ],
      [{ text: botText(language, "backToMenu"), callback_data: "menu" }],
    ],
  };
}

function gameLabel(language: Language, game: LotteryGame): string {
  if (language === "en") return game === "number" ? "number game" : "group game";
  return game === "number" ? "የቁጥር ጨዋታ" : "የቡድን ጨዋታ";
}

function statusLabel(language: Language, status: string): string {
  const statusKeys = {
    held: "statusHeld",
    pending: "statusPending",
    paid: "statusPaid",
    rejected: "statusRejected",
    expired: "statusExpired",
    cancelled: "statusCancelled",
    won: "statusWon",
    lost: "statusLost",
  } as const;
  const key = statusKeys[status as keyof typeof statusKeys];
  return key ? botText(language, key) : status;
}

async function sendStart(chatId: string, player: TelegramPlayer) {
  const savedPlayer = await upsertTelegramPlayer(player);
  const settings = getPaymentSettings();
  const language: Language = savedPlayer.language === "am" ? "am" : "en";
  const welcome = [
    botText(language, "welcome", {
      name: player.firstName,
      price: settings.ticketPriceBirr,
    }),
    botText(language, "prizeDetails"),
  ].join("\n\n");
  const keyboard = mainKeyboard(language, isTelegramAdmin(player.telegramId));
  try {
    await sendTelegramPhoto(chatId, welcome, keyboard);
  } catch (error) {
    logger.warn({ err: error }, "Could not send the welcome poster; falling back to text.");
    await sendTelegramMessage(chatId, welcome, keyboard);
  }
}

async function sendGameChoices(
  chatId: string,
  player: TelegramPlayer,
  game: LotteryGame,
  pageIndex = 0,
  showPromo = false,
) {
  const state = await getLotteryState(player);
  const language: Language = state.player.language === "am" ? "am" : "en";
  const unavailable = state.unavailable[game];
  const availability = state.availability[game];
  const currentRound = state.draws.find(
    (draw) => draw.game === game && draw.status === "open",
  )?.roundNumber;
  const choices =
    game === "number"
      ? 100 - unavailable.length
      : 10 - unavailable.length;
  const title =
    game === "number"
      ? botText(language, "numberPrompt")
      : botText(language, "groupPrompt");
  const pageCount = game === "number" ? 4 : 1;
  const pageInfo =
    pageCount > 1
      ? `\n${botText(language, "pageNotice", {
          page: Math.max(0, Math.min(pageIndex, pageCount - 1)) + 1,
          pages: pageCount,
        })}`
      : "";
  if (game === "number" && showPromo) {
    try {
      await sendTelegramPhoto(
        chatId,
        botText(language, "numberGamePromoCaption"),
      );
    } catch (error) {
      logger.warn({ err: error }, "Could not send the number-game promo image.");
    }
  }
  await sendTelegramMessage(
    chatId,
    `${currentRound ? `${botText(language, "currentRound", { round: currentRound })}\n` : ""}${title}\n${botText(language, "choicesAvailable", { count: choices })}${pageInfo}\n${botText(language, "choiceLegend")}`,
    choiceKeyboard(game, unavailable, availability, language, pageIndex),
  );
}

async function handleAdminCommand(
  chatId: string,
  player: TelegramPlayer,
  command: string,
  args: string[],
  language: Language,
) {
  if (!isTelegramAdmin(player.telegramId)) {
    await sendTelegramMessage(chatId, botText(language, "adminRequired"));
    return;
  }

  if (command === "/admin") {
    const state = await getAdminState();
    await sendTelegramMessage(
      chatId,
      botText(language, "adminStats", {
        players: state.counts.players,
        active: state.counts.activeReservations,
        pending: state.counts.pendingReviews,
      }),
      adminKeyboard(language),
    );
    return;
  }

  if (command === "/pending") {
    const pending = await listPendingReservations();
    if (pending.length === 0) {
      await sendTelegramMessage(chatId, botText(language, "pendingNone"), adminKeyboard(language));
      return;
    }
    for (const entry of pending) {
      await sendTelegramMessage(
        chatId,
        botText(language, "pendingEntry", {
          id: entry.id,
          name: entry.playerName ?? "Player",
          game: gameLabel(language, entry.game),
          choice: formatChoice(entry.game, entry.choice),
          reference: entry.transactionReference ?? "missing",
        }),
        {
          inline_keyboard: [
            [
              {
                text: botText(language, "approve"),
                callback_data: `admin:approve:${entry.id}`,
              },
              {
                text: botText(language, "reject"),
                callback_data: `admin:reject:${entry.id}`,
              },
            ],
          ],
        },
      );
    }
    return;
  }

  if (command === "/approve" || command === "/reject") {
    const reservationId = Number(args[0]);
    if (!Number.isInteger(reservationId) || reservationId < 1) {
      await sendTelegramMessage(chatId, botText(language, "reviewUsage"));
      return;
    }
    const result = await reviewPaymentByTelegram(
      reservationId,
      command === "/approve",
    );
    const playerLanguage = await getPlayerLanguage(result.telegramId);
    await sendTelegramMessage(
      result.telegramId,
      command === "/approve"
        ? botText(playerLanguage, "paymentApproved", {
            game: result.game,
            choice: formatChoice(result.game, result.reservation.choice),
          })
        : botText(playerLanguage, "paymentRejected"),
      mainKeyboard(playerLanguage),
    );
    await sendTelegramMessage(
      chatId,
      botText(language, "reviewDone", { id: reservationId }),
      adminKeyboard(language),
    );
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
      await sendTelegramMessage(chatId, botText(language, "drawUsage"));
      return;
    }
    let result;
    try {
      result = await announceResult(game, winningNumber);
    } catch (error) {
      if (error instanceof Error && error.message.includes("Review all submitted")) {
        await sendTelegramMessage(chatId, botText(language, "drawPending"), adminKeyboard(language));
        return;
      }
      throw error;
    }
    const notificationFailures = await notifyDrawParticipants(
      result,
      winningNumber,
    );
    if (notificationFailures > 0) {
      logger.warn(
        { notificationFailures },
        "Some players could not be notified about the draw result.",
      );
    }
    const winners =
      result.winnerNames.length > 0
        ? botText(language, "winnerNames", {
            names: result.winnerNames.join(", "),
          })
        : botText(language, "noWinners");
    await sendTelegramMessage(
      chatId,
      botText(language, "drawResult", {
        number: winningNumber,
        choice: result.displayChoice,
        winners,
        meta: botText(language, "drawMeta", {
          round: result.draw.roundNumber,
          date: formatDrawDate(result.draw.announcedAt, language),
          nextRound: result.nextRoundNumber,
        }),
      }),
      adminKeyboard(language),
    );
    return;
  }

  await sendTelegramMessage(chatId, botText(language, "unknownAdmin"), adminKeyboard(language));
}

function winnerContactKeyboard(language: Language): TelegramReplyMarkup {
  return {
    keyboard: [
      [{ text: botText(language, "sharePhone"), request_contact: true }],
    ],
    resize_keyboard: true,
    one_time_keyboard: true,
    input_field_placeholder: botText(language, "sharePhone"),
  };
}

async function handleWinnerContact(
  chatId: string,
  player: TelegramPlayer,
  contact: NonNullable<
    NonNullable<TelegramUpdate["message"]>["contact"]
  >,
  language: Language,
) {
  if (String(contact.user_id ?? "") !== player.telegramId) {
    await sendTelegramMessage(
      chatId,
      botText(language, "phoneNotOwn"),
      winnerContactKeyboard(language),
    );
    return;
  }
  const winner = await getWinnerReservationForPlayer(player.telegramId);
  if (!winner) {
    await sendTelegramMessage(chatId, botText(language, "winnerNotFound"), {
      remove_keyboard: true,
    });
    await sendTelegramMessage(
      chatId,
      botText(language, "mainMenu"),
      mainKeyboard(language, isTelegramAdmin(player.telegramId)),
    );
    return;
  }

  const admins = getTelegramAdminIds();
  const deliveries = await Promise.allSettled(
    admins.map(async (adminId) => {
      const adminLanguage = await getPlayerLanguage(adminId);
      return sendTelegramMessage(
        adminId,
        botText(adminLanguage, "withdrawalAdminNotice", {
          name: winner.firstName,
          username: winner.username ? `@${winner.username}` : "not set",
          game: gameLabel(adminLanguage, winner.game),
          number: winner.winningNumber,
          choice: formatChoice(winner.game, winner.choice),
          prize: LOTTERY_PRIZES_BIRR[winner.game],
          phone: contact.phone_number,
        }),
      );
    }),
  );
  if (deliveries.every((delivery) => delivery.status === "rejected")) {
    await sendTelegramMessage(
      chatId,
      botText(language, "withdrawalSendFailed"),
      winnerContactKeyboard(language),
    );
    return;
  }
  await sendTelegramMessage(
    chatId,
    botText(language, "withdrawalSubmitted"),
    { remove_keyboard: true },
  );
  await sendTelegramMessage(
    chatId,
    botText(language, "mainMenu"),
    mainKeyboard(language, isTelegramAdmin(player.telegramId)),
  );
}

async function handleReceiptPhoto(
  chatId: string,
  player: TelegramPlayer,
  photoFileId: string,
  userCaption: string | undefined,
  language: Language,
) {
  const reservations = await findCurrentReceiptReservations(player.telegramId);
  if (reservations.length === 0) {
    await sendTelegramMessage(
      chatId,
      botText(language, "receiptPhotoNoReservation"),
      mainKeyboard(language, isTelegramAdmin(player.telegramId)),
    );
    return;
  }

  let reservation = reservations[0];
  if (reservations.length > 1) {
    const requestedId = userCaption?.match(/#\s*(\d+)/)?.[1];
    const requestedReservation = reservations.find(
      (item) => item.id === Number(requestedId),
    );
    if (!requestedReservation) {
      await sendTelegramMessage(
        chatId,
        botText(language, "receiptPhotoNeedId", {
          reservations: reservations
            .map(
              (item) =>
                `#${item.id} ${gameLabel(language, item.game)} ${formatChoice(item.game, item.choice)}`,
            )
            .join("\n"),
        }),
        mainKeyboard(language, isTelegramAdmin(player.telegramId)),
      );
      return;
    }
    reservation = requestedReservation;
  }

  const admins = getTelegramAdminIds();
  if (admins.length === 0) {
    await sendTelegramMessage(
      chatId,
      botText(language, "receiptPhotoNoAdmins"),
      mainKeyboard(language, isTelegramAdmin(player.telegramId)),
    );
    return;
  }

  const note = userCaption?.trim().slice(0, 350) ?? "";
  const deliveries = await Promise.allSettled(
    admins.map(async (adminId) => {
      const adminLanguage = await getPlayerLanguage(adminId);
      const caption = botText(adminLanguage, "receiptPhotoAdminCaption", {
        player: player.firstName,
        username: player.username ? `@${player.username}` : "not set",
        id: reservation.id,
        game: gameLabel(adminLanguage, reservation.game),
        choice: formatChoice(reservation.game, reservation.choice),
        status: statusLabel(adminLanguage, reservation.status),
        reference: reservation.transactionReference ?? "not submitted",
        note,
      }).slice(0, 1024);
      await sendTelegramPhotoFileId(adminId, photoFileId, caption);
    }),
  );
  const failures = deliveries.filter((delivery) => delivery.status === "rejected").length;
  if (failures > 0) {
    logger.warn(
      { failures, reservationId: reservation.id },
      "Could not deliver a payment screenshot to every administrator.",
    );
  }
  if (failures === admins.length) {
    await sendTelegramMessage(
      chatId,
      botText(language, "receiptPhotoForwardFailed"),
      mainKeyboard(language, isTelegramAdmin(player.telegramId)),
    );
    return;
  }

  await sendTelegramMessage(
    chatId,
    botText(language, "receiptPhotoForwarded"),
    mainKeyboard(language, isTelegramAdmin(player.telegramId)),
  );
}

async function handleMessage(update: NonNullable<TelegramUpdate["message"]>) {
  if (!update.from || update.chat.id !== update.from.id) {
    if (update.from) {
      await sendTelegramMessage(
        String(update.chat.id),
        "For privacy, please continue in a private chat with the lottery bot. ለደህንነት ከቦቱ ጋር በግል ውይይት ይቀጥሉ።",
      );
    }
    return;
  }
  const player = playerFromTelegram(update.from);
  const chatId = String(update.chat.id);
  const savedPlayer = await upsertTelegramPlayer(player);
  const language: Language = savedPlayer.language === "am" ? "am" : "en";
  if (update.contact) {
    await handleWinnerContact(chatId, player, update.contact, language);
    return;
  }
  const screenshot = update.photo?.at(-1);
  if (screenshot?.file_id) {
    await handleReceiptPhoto(
      chatId,
      player,
      screenshot.file_id,
      update.caption,
      language,
    );
    return;
  }
  const text = update.text?.trim() ?? "";
  const [rawCommand, ...args] = text.split(/\s+/);
  const command = rawCommand?.split("@")[0]?.toLowerCase() ?? "";

  const pendingDraw = pendingAdminDraws.get(player.telegramId);
  if (pendingDraw) {
    if (pendingDraw.expiresAt <= Date.now()) {
      pendingAdminDraws.delete(player.telegramId);
      await sendTelegramMessage(chatId, botText(language, "drawPromptExpired"), adminKeyboard(language));
      return;
    }
    if (command === "/cancel") {
      pendingAdminDraws.delete(player.telegramId);
      await sendTelegramMessage(chatId, botText(language, "drawPromptCancelled"), adminKeyboard(language));
      return;
    }
    if (text.startsWith("/") && command === "/draw") {
      pendingAdminDraws.delete(player.telegramId);
    } else if (text.startsWith("/")) {
      pendingAdminDraws.delete(player.telegramId);
    } else {
      const winningNumber = Number(text);
      if (!isTelegramAdmin(player.telegramId)) {
        pendingAdminDraws.delete(player.telegramId);
        await sendTelegramMessage(chatId, botText(language, "adminRequired"));
        return;
      }
      if (!Number.isInteger(winningNumber) || winningNumber < 1 || winningNumber > 100) {
        await sendTelegramMessage(
          chatId,
          botText(language, "adminDrawInvalid"),
          drawPromptKeyboard(language),
        );
        return;
      }
      pendingAdminDraws.delete(player.telegramId);
      await handleAdminCommand(
        chatId,
        player,
        "/draw",
        [pendingDraw.game, String(winningNumber)],
        language,
      );
      return;
    }
  }

  if (command === "/start") {
    await sendStart(chatId, player);
    return;
  }
  if (command === "/myid") {
    await sendTelegramMessage(
      chatId,
      botText(language, "usageMyId", { id: player.telegramId }),
    );
    return;
  }
  if (command === "/language") {
    if (args[0] === "en" || args[0] === "am") {
      const updated = await setPlayerLanguage(player, args[0]);
      const updatedLanguage: Language = updated.language;
      await sendTelegramMessage(
        chatId,
        botText(updatedLanguage, "languageSaved"),
        mainKeyboard(updatedLanguage, isTelegramAdmin(player.telegramId)),
      );
    } else {
      await sendTelegramMessage(
        chatId,
        botText(language, "chooseLanguage"),
        languageKeyboard(),
      );
    }
    return;
  }
  if (command === "/status") {
    const state = await getLotteryState(player);
    const entries = state.reservations;
    const stateLanguage: Language = state.player.language === "am" ? "am" : "en";
    await sendTelegramMessage(
      chatId,
      entries.length === 0
        ? botText(stateLanguage, "statusNone")
        : entries
            .map(
              (entry) =>
                botText(stateLanguage, "statusEntry", {
                  id: entry.id,
                  game: gameLabel(stateLanguage, entry.game),
                  choice: formatChoice(entry.game, entry.choice),
                  status: statusLabel(stateLanguage, entry.status),
                  timeSuffix:
                    entry.status === "held"
                      ? ` ${new Date(entry.heldUntil).toLocaleTimeString(stateLanguage === "am" ? "am-ET" : "en-ET", { timeZone: "Africa/Addis_Ababa" })}`
                      : "",
                }),
            )
            .join("\n"),
    );
    return;
  }
  if (command === "/cancel") {
    const hold = await findCurrentHold(player.telegramId);
    if (!hold) {
      const state = await getLotteryState(player);
      const hasSubmittedReference = state.reservations.some((entry) =>
        ["pending", "paid"].includes(entry.status),
      );
      await sendTelegramMessage(
        chatId,
        botText(language, hasSubmittedReference ? "cancelNoActive" : "noHold"),
        mainKeyboard(language, isTelegramAdmin(player.telegramId)),
      );
      return;
    }
    const cancelled = await cancelReservation(player, hold.id);
    await sendTelegramMessage(
      chatId,
      botText(language, "cancelled", {
        game: gameLabel(language, cancelled.game),
        choice: formatChoice(cancelled.game, cancelled.choice),
      }),
      mainKeyboard(language, isTelegramAdmin(player.telegramId)),
    );
    return;
  }
  if (["/admin", "/pending", "/approve", "/reject", "/draw"].includes(command)) {
    await handleAdminCommand(chatId, player, command, args, language);
    return;
  }
  if (text.startsWith("/")) {
    await sendTelegramMessage(chatId, botText(language, "unknownCommand"), mainKeyboard(language, isTelegramAdmin(player.telegramId)));
    return;
  }

  const hold = await findCurrentHold(player.telegramId);
  if (!hold) {
    await sendTelegramMessage(
      chatId,
      botText(language, "noHold"),
      mainKeyboard(language, isTelegramAdmin(player.telegramId)),
    );
    return;
  }
  const updated = await submitPaymentReference(player, hold.id, text);
  await sendTelegramMessage(
    chatId,
    botText(language, "referenceReceived", {
      game: gameLabel(language, updated.game),
      choice: formatChoice(updated.game, updated.choice),
    }),
    mainKeyboard(language, isTelegramAdmin(player.telegramId)),
  );
}

async function handleAdminCallback(
  chatId: string,
  player: TelegramPlayer,
  language: Language,
  action: string,
  target?: string,
) {
  if (!isTelegramAdmin(player.telegramId)) {
    await sendTelegramMessage(chatId, botText(language, "adminRequired"));
    return;
  }
  if (action === "home") {
    const state = await getAdminState();
    await sendTelegramMessage(
      chatId,
      botText(language, "adminStats", {
        players: state.counts.players,
        active: state.counts.activeReservations,
        pending: state.counts.pendingReviews,
      }),
      adminKeyboard(language),
    );
    return;
  }
  if (action === "pending") {
    const pending = await listPendingReservations();
    if (pending.length === 0) {
      await sendTelegramMessage(chatId, botText(language, "pendingNone"), adminKeyboard(language));
      return;
    }
    for (const entry of pending) {
      await sendTelegramMessage(
        chatId,
        botText(language, "pendingEntry", {
          id: entry.id,
          name: entry.playerName ?? "Player",
          game: gameLabel(language, entry.game),
          choice: formatChoice(entry.game, entry.choice),
          reference: entry.transactionReference ?? "missing",
        }),
        {
          inline_keyboard: [
            [
              { text: botText(language, "approve"), callback_data: `admin:approve:${entry.id}` },
              { text: botText(language, "reject"), callback_data: `admin:reject:${entry.id}` },
            ],
          ],
        },
      );
    }
    await sendTelegramMessage(chatId, botText(language, "adminMenuTitle"), adminKeyboard(language));
    return;
  }
  if (action === "cancel-draw") {
    pendingAdminDraws.delete(player.telegramId);
    await sendTelegramMessage(
      chatId,
      botText(language, "drawPromptCancelled"),
      adminKeyboard(language),
    );
    return;
  }
  if (action === "draw:number" || action === "draw:group") {
    const game = action.slice("draw:".length);
    pendingAdminDraws.set(player.telegramId, {
      game: game as LotteryGame,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    await sendTelegramMessage(
      chatId,
      botText(language, "adminDrawPrompt", {
        game: gameLabel(language, game as LotteryGame),
        gameCommand: game,
      }),
      drawPromptKeyboard(language),
    );
    return;
  }
  if (
    (action === "approve" || action === "reject") &&
    target &&
    /^\d+$/.test(target)
  ) {
    const reservationId = Number(target);
    const result = await reviewPaymentByTelegram(
      reservationId,
      action === "approve",
    );
    const playerLanguage = await getPlayerLanguage(result.telegramId);
    await sendTelegramMessage(
      result.telegramId,
      action === "approve"
        ? botText(playerLanguage, "paymentApproved", {
            game: gameLabel(playerLanguage, result.game),
            choice: formatChoice(result.game, result.reservation.choice),
          })
        : botText(playerLanguage, "paymentRejected"),
      mainKeyboard(playerLanguage),
    );
    await sendTelegramMessage(
      chatId,
      botText(language, "reviewDone", { id: reservationId }),
      adminKeyboard(language),
    );
    return;
  }
  await sendTelegramMessage(chatId, botText(language, "unknownAdmin"), adminKeyboard(language));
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
  const language = await getPlayerLanguage(player.telegramId);
  const [action, gameValue, choiceValue] = (update.data ?? "").split(":");
  try {
    if (action === "menu") {
      pendingAdminDraws.delete(player.telegramId);
      await answerTelegramCallback(update.id);
      await sendStart(chatId, player);
      return;
    }
    if (action === "language") {
      await answerTelegramCallback(update.id);
      await sendTelegramMessage(
        chatId,
        botText(language, "chooseLanguage"),
        languageKeyboard(),
      );
      return;
    }
    if (action === "lang" && (gameValue === "en" || gameValue === "am")) {
      const updated = await setPlayerLanguage(player, gameValue);
      await answerTelegramCallback(update.id);
      await sendTelegramMessage(
        chatId,
        botText(updated.language, "languageSaved"),
        mainKeyboard(updated.language, isTelegramAdmin(player.telegramId)),
      );
      return;
    }
    if (action === "cancel" && gameValue && /^\d+$/.test(gameValue)) {
      const reservation = await cancelReservation(player, Number(gameValue));
      await answerTelegramCallback(update.id, botText(language, "holdCancelledNotice"));
      await sendTelegramMessage(
        chatId,
        botText(language, "cancelled", {
          game: gameLabel(language, reservation.game),
          choice: formatChoice(reservation.game, reservation.choice),
        }),
        mainKeyboard(language, isTelegramAdmin(player.telegramId)),
      );
      return;
    }
    if (action === "admin" && gameValue) {
      await answerTelegramCallback(update.id);
      const adminAction = choiceValue
        ? `${gameValue}:${choiceValue}`
        : gameValue;
      if (gameValue === "approve" || gameValue === "reject") {
        await handleAdminCallback(
          chatId,
          player,
          language,
          gameValue,
          choiceValue,
        );
      } else {
        await handleAdminCallback(chatId, player, language, adminAction);
      }
      return;
    }
    if (action === "game" && (gameValue === "number" || gameValue === "group")) {
      await answerTelegramCallback(update.id);
      await sendGameChoices(
        chatId,
        player,
        gameValue,
        0,
        gameValue === "number",
      );
      return;
    }
    if (
      action === "page" &&
      (gameValue === "number" || gameValue === "group") &&
      choiceValue &&
      /^\d+$/.test(choiceValue)
    ) {
      await answerTelegramCallback(update.id);
      await sendGameChoices(chatId, player, gameValue, Number(choiceValue));
      return;
    }
    if (
      action === "taken" &&
      (gameValue === "number" || gameValue === "group") &&
      choiceValue
    ) {
      await answerTelegramCallback(
        update.id,
        botText(language, "choiceTaken"),
        true,
      );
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
      await answerTelegramCallback(update.id);
      await sendTelegramMessage(
        chatId,
        botText(language, "held", {
          game: gameLabel(language, gameValue),
          choice: formatChoice(gameValue, choice),
          time: new Date(reservation.heldUntil).toLocaleTimeString(
            language === "am" ? "am-ET" : "en-ET",
            { timeZone: "Africa/Addis_Ababa" },
          ),
          price: settings.ticketPriceBirr,
          instructions: settings.paymentInstructions,
          prizes: botText(language, "prizeDetails"),
        }),
        {
          inline_keyboard: [
            [
              {
                text: botText(language, "cancelHold"),
                callback_data: `cancel:${reservation.id}`,
              },
            ],
            [{ text: botText(language, "backToMenu"), callback_data: "menu" }],
          ],
        },
      );
      return;
    }
    await answerTelegramCallback(update.id, botText(language, "callbackUnavailable"));
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "";
    const isTakenChoice =
      action === "pick" && /already held|just taken/i.test(errorMessage);
    if (isTakenChoice) {
      await answerTelegramCallback(
        update.id,
        botText(language, "choiceTaken"),
        true,
      );
      return;
    }
    const message =
      action === "cancel"
        ? botText(language, "cancelNotAllowed")
        : botText(language, "actionFailed");
    await answerTelegramCallback(update.id, message.slice(0, 180));
    await sendTelegramMessage(
      chatId,
      message,
      mainKeyboard(language, isTelegramAdmin(player.telegramId)),
    );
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
