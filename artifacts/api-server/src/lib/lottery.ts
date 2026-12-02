import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  lt,
  lte,
  sql,
} from "drizzle-orm";
import {
  db,
  lotteryDraws,
  lotteryPlayers,
  lotteryReservations,
  telegramBotState,
} from "@workspace/db";
import { botText, type Language } from "./bot-copy";
import { sendTelegramMessage } from "./telegram-api";

export type LotteryGame = "number" | "group";

export type TelegramPlayer = {
  telegramId: string;
  firstName: string;
  username: string | null;
};

export type { Language } from "./bot-copy";

const ACTIVE_STATUSES = ["held", "pending", "paid"] as const;
const GAME_TYPES: LotteryGame[] = ["number", "group"];
const HOLD_DURATION_MS = 15 * 60 * 1000;

export class LotteryError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "LotteryError";
  }
}

function readSettings() {
  const ticketPriceBirr = Number(process.env.LOTTERY_TICKET_PRICE_BIRR ?? "0");
  return {
    ticketPriceBirr:
      Number.isFinite(ticketPriceBirr) && ticketPriceBirr > 0
        ? ticketPriceBirr
        : 0,
    paymentInstructions:
      process.env.LOTTERY_PAYMENT_INSTRUCTIONS ??
      "Contact the lottery administrator for payment instructions.",
  };
}

function groupChoiceForNumber(number: number): number {
  return Math.floor((number - 1) / 10) * 10 + 1;
}

function displayChoice(game: LotteryGame, choice: number): string {
  if (game === "number") return String(choice);
  return `${choice}-${Math.min(choice + 9, 100)}`;
}

export async function ensureOpenDraws(): Promise<void> {
  for (const game of GAME_TYPES) {
    const [openDraw] = await db
      .select({ id: lotteryDraws.id })
      .from(lotteryDraws)
      .where(and(eq(lotteryDraws.game, game), eq(lotteryDraws.status, "open")))
      .limit(1);
    if (!openDraw) {
      await db.insert(lotteryDraws).values({ game, status: "open" }).onConflictDoNothing();
    }
  }
}

export async function loadTelegramUpdateOffset(): Promise<number | undefined> {
  const [state] = await db
    .select({ lastUpdateId: telegramBotState.lastUpdateId })
    .from(telegramBotState)
    .where(eq(telegramBotState.id, 1))
    .limit(1);
  return state?.lastUpdateId == null ? undefined : state.lastUpdateId + 1;
}

export async function saveTelegramUpdateId(updateId: number): Promise<void> {
  await db
    .insert(telegramBotState)
    .values({ id: 1, lastUpdateId: updateId })
    .onConflictDoUpdate({
      target: telegramBotState.id,
      set: { lastUpdateId: updateId, updatedAt: new Date() },
    });
}

export async function upsertTelegramPlayer(
  player: TelegramPlayer,
): Promise<typeof lotteryPlayers.$inferSelect> {
  const [saved] = await db
    .insert(lotteryPlayers)
    .values({
      telegramId: player.telegramId,
      firstName: player.firstName,
      username: player.username,
    })
    .onConflictDoUpdate({
      target: lotteryPlayers.telegramId,
      set: {
        firstName: player.firstName,
        username: player.username,
      },
    })
    .returning();
  return saved;
}

export async function expireOverdueHolds(): Promise<void> {
  const expired = await db
    .update(lotteryReservations)
    .set({ status: "expired" })
    .where(
      and(
        eq(lotteryReservations.status, "held"),
        lt(lotteryReservations.heldUntil, new Date()),
      ),
    )
    .returning({
      playerId: lotteryReservations.playerId,
      game: lotteryReservations.game,
      choice: lotteryReservations.choice,
    });
  if (expired.length === 0) return;

  const playerIds = [...new Set(expired.map((reservation) => reservation.playerId))];
  const players = await db
    .select({
      id: lotteryPlayers.id,
      telegramId: lotteryPlayers.telegramId,
      language: lotteryPlayers.language,
    })
    .from(lotteryPlayers)
    .where(inArray(lotteryPlayers.id, playerIds));
  const playerById = new Map(players.map((player) => [player.id, player]));
  await Promise.allSettled(
    expired.map((reservation) => {
      const player = playerById.get(reservation.playerId);
      if (!player) return Promise.resolve();
      const language = player.language === "am" ? "am" : "en";
      const gameName =
        language === "am"
          ? reservation.game === "number"
            ? "የቁጥር ጨዋታ"
            : "የቡድን ጨዋታ"
          : reservation.game;
      return sendTelegramMessage(
        player.telegramId,
        botText(language, "expired", {
          game: gameName,
          choice: displayChoice(
            reservation.game as LotteryGame,
            reservation.choice,
          ),
        }),
        {
          inline_keyboard: [
            [
              {
                text: botText(language, "mainMenu"),
                callback_data: "menu",
              },
            ],
          ],
        },
      );
    }),
  );
}

async function openDrawFor(game: LotteryGame) {
  const [draw] = await db
    .select()
    .from(lotteryDraws)
    .where(and(eq(lotteryDraws.game, game), eq(lotteryDraws.status, "open")))
    .limit(1);
  if (!draw) {
    await ensureOpenDraws();
    const [created] = await db
      .select()
      .from(lotteryDraws)
      .where(and(eq(lotteryDraws.game, game), eq(lotteryDraws.status, "open")))
      .limit(1);
    if (!created) throw new LotteryError("There is no open draw for this game.", 409);
    return created;
  }
  return draw;
}

async function roundNumberForDraw(drawId: number, game: string): Promise<number> {
  const [result] = await db
    .select({ value: count() })
    .from(lotteryDraws)
    .where(
      and(
        eq(lotteryDraws.game, game),
        lte(lotteryDraws.id, drawId),
      ),
    );
  return result.value;
}

async function getVisibleDraws() {
  const open = await db
    .select()
    .from(lotteryDraws)
    .where(eq(lotteryDraws.status, "open"))
    .orderBy(lotteryDraws.id);
  const latestAnnounced = [];
  for (const game of GAME_TYPES) {
    const [latest] = await db
      .select()
      .from(lotteryDraws)
      .where(
        and(
          eq(lotteryDraws.game, game),
          eq(lotteryDraws.status, "announced"),
        ),
      )
      .orderBy(desc(lotteryDraws.announcedAt))
      .limit(1);
    if (latest) latestAnnounced.push(latest);
  }
  return Promise.all(
    [...open, ...latestAnnounced].map(async (draw) => ({
      ...draw,
      roundNumber: await roundNumberForDraw(draw.id, draw.game),
    })),
  );
}

function reservationView(
  reservation: typeof lotteryReservations.$inferSelect,
  game: LotteryGame,
  playerName: string | null,
) {
  return {
    id: reservation.id,
    game,
    choice: reservation.choice,
    status: reservation.status as
      | "held"
      | "pending"
      | "paid"
      | "rejected"
      | "expired"
      | "cancelled"
      | "won"
      | "lost",
    heldUntil: reservation.heldUntil.toISOString(),
    transactionReference: reservation.transactionReference,
    playerName,
    createdAt: reservation.createdAt.toISOString(),
  };
}

export async function getLotteryState(player: TelegramPlayer) {
  const savedPlayer = await upsertTelegramPlayer(player);
  await ensureOpenDraws();
  await expireOverdueHolds();

  const draws = await getVisibleDraws();
  const activeDrawIds = draws
    .filter((draw) => draw.status === "open")
    .map((draw) => draw.id);

  const playerReservations =
    activeDrawIds.length === 0
      ? []
      : await db
          .select({ reservation: lotteryReservations, firstName: lotteryPlayers.firstName, game: lotteryDraws.game })
          .from(lotteryReservations)
          .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
          .innerJoin(lotteryPlayers, eq(lotteryReservations.playerId, lotteryPlayers.id))
          .where(eq(lotteryReservations.playerId, savedPlayer.id))
          .orderBy(desc(lotteryReservations.createdAt))
          .limit(25);

  const occupied =
    activeDrawIds.length === 0
      ? []
      : await db
          .select({
            game: lotteryDraws.game,
            choice: lotteryReservations.choice,
            status: lotteryReservations.status,
          })
          .from(lotteryReservations)
          .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
          .where(
            and(
              inArray(lotteryReservations.drawId, activeDrawIds),
              inArray(lotteryReservations.status, [...ACTIVE_STATUSES]),
            ),
          );

  const settings = readSettings();
  const availability = {
    number: occupied
      .filter((entry) => entry.game === "number")
      .map((entry) => ({
        choice: entry.choice,
        status: entry.status as "held" | "pending" | "paid",
      })),
    group: occupied
      .filter((entry) => entry.game === "group")
      .map((entry) => ({
        choice: entry.choice,
        status: entry.status as "held" | "pending" | "paid",
      })),
  };
  return {
    player: {
      telegramId: savedPlayer.telegramId,
      firstName: savedPlayer.firstName,
      username: savedPlayer.username,
      language: savedPlayer.language === "am" ? "am" : "en",
    },
    ...settings,
    draws: draws.map((draw) => ({
      id: draw.id,
      roundNumber: draw.roundNumber,
      game: draw.game,
      status: draw.status,
      winningNumber: draw.winningNumber,
      announcedAt: draw.announcedAt?.toISOString() ?? null,
    })),
    reservations: playerReservations.map(({ reservation, firstName, game }) =>
      reservationView(reservation, game as LotteryGame, firstName),
    ),
    unavailable: {
      number: availability.number.map((entry) => entry.choice),
      group: availability.group.map((entry) => entry.choice),
    },
    availability,
  };
}

export async function reserveChoice(
  player: TelegramPlayer,
  game: LotteryGame,
  choice: number,
) {
  const allowedChoice =
    game === "number"
      ? Number.isInteger(choice) && choice >= 1 && choice <= 100
      : Number.isInteger(choice) && choice >= 1 && choice <= 91 && (choice - 1) % 10 === 0;
  if (!allowedChoice) {
    throw new LotteryError(
      game === "number"
        ? "Choose a number from 1 to 100."
        : "Choose a group starting at 1, 11, 21, and so on through 91.",
      400,
    );
  }

  const savedPlayer = await upsertTelegramPlayer(player);
  await expireOverdueHolds();
  const draw = await openDrawFor(game);

  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(42017, ${draw.id})`);

      const [existingReservation] = await tx
        .select({ id: lotteryReservations.id })
        .from(lotteryReservations)
        .where(
          and(
            eq(lotteryReservations.drawId, draw.id),
            eq(lotteryReservations.playerId, savedPlayer.id),
            inArray(lotteryReservations.status, [...ACTIVE_STATUSES]),
          ),
        )
        .limit(1);
      if (existingReservation) {
        throw new LotteryError(
          "You already have an active choice in this game. Check your reservation status first.",
          409,
        );
      }

      const [occupied] = await tx
        .select({ id: lotteryReservations.id })
        .from(lotteryReservations)
        .where(
          and(
            eq(lotteryReservations.drawId, draw.id),
            eq(lotteryReservations.choice, choice),
            inArray(lotteryReservations.status, [...ACTIVE_STATUSES]),
          ),
        )
        .limit(1);
      if (occupied) throw new LotteryError("That choice is already held. Please choose another.", 409);

      const [reservation] = await tx
        .insert(lotteryReservations)
        .values({
          playerId: savedPlayer.id,
          drawId: draw.id,
          game,
          choice,
          status: "held",
          heldUntil: new Date(Date.now() + HOLD_DURATION_MS),
        })
        .returning();
      return reservationView(reservation, game, savedPlayer.firstName);
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    ) {
      throw new LotteryError("That choice was just taken. Please choose another.", 409);
    }
    throw error;
  }
}

export async function cancelReservation(
  player: TelegramPlayer,
  reservationId: number,
) {
  const savedPlayer = await upsertTelegramPlayer(player);
  const [initial] = await db
    .select({ drawId: lotteryReservations.drawId })
    .from(lotteryReservations)
    .where(
      and(
        eq(lotteryReservations.id, reservationId),
        eq(lotteryReservations.playerId, savedPlayer.id),
      ),
    )
    .limit(1);
  if (!initial) throw new LotteryError("Reservation not found.", 404);

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(42017, ${initial.drawId})`);
    const [existing] = await tx
      .select({
        reservation: lotteryReservations,
        game: lotteryDraws.game,
        drawStatus: lotteryDraws.status,
      })
      .from(lotteryReservations)
      .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
      .where(
        and(
          eq(lotteryReservations.id, reservationId),
          eq(lotteryReservations.playerId, savedPlayer.id),
        ),
      )
      .limit(1);
    if (!existing) throw new LotteryError("Reservation not found.", 404);
    if (
      existing.drawStatus !== "open" ||
      existing.reservation.status !== "held" ||
      existing.reservation.heldUntil <= new Date()
    ) {
      throw new LotteryError(
        "This hold can only be cancelled before it expires and before a payment reference is submitted.",
        400,
      );
    }
    const [cancelled] = await tx
      .update(lotteryReservations)
      .set({ status: "cancelled" })
      .where(
        and(
          eq(lotteryReservations.id, reservationId),
          eq(lotteryReservations.status, "held"),
        ),
      )
      .returning();
    if (!cancelled) throw new LotteryError("This hold is no longer active.", 409);
    return reservationView(
      cancelled,
      existing.game as LotteryGame,
      savedPlayer.firstName,
    );
  });
}

export async function setPlayerLanguage(
  player: TelegramPlayer,
  language: Language,
) {
  const savedPlayer = await upsertTelegramPlayer(player);
  const [updated] = await db
    .update(lotteryPlayers)
    .set({ language })
    .where(eq(lotteryPlayers.id, savedPlayer.id))
    .returning();
  return {
    telegramId: updated.telegramId,
    firstName: updated.firstName,
    username: updated.username,
    language,
  };
}

export async function getPlayerLanguage(telegramId: string): Promise<Language> {
  const [player] = await db
    .select({ language: lotteryPlayers.language })
    .from(lotteryPlayers)
    .where(eq(lotteryPlayers.telegramId, telegramId))
    .limit(1);
  return player?.language === "am" ? "am" : "en";
}

export async function getWinnerReservationForPlayer(telegramId: string) {
  const [winner] = await db
    .select({
      reservationId: lotteryReservations.id,
      drawId: lotteryDraws.id,
      game: lotteryDraws.game,
      winningNumber: lotteryDraws.winningNumber,
      choice: lotteryReservations.choice,
      firstName: lotteryPlayers.firstName,
      username: lotteryPlayers.username,
    })
    .from(lotteryReservations)
    .innerJoin(lotteryPlayers, eq(lotteryReservations.playerId, lotteryPlayers.id))
    .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
    .where(
      and(
        eq(lotteryPlayers.telegramId, telegramId),
        eq(lotteryReservations.status, "won"),
        eq(lotteryDraws.status, "announced"),
      ),
    )
    .orderBy(desc(lotteryDraws.announcedAt))
    .limit(1);
  if (!winner || winner.winningNumber === null) return null;
  return { ...winner, game: winner.game as LotteryGame, winningNumber: winner.winningNumber };
}

export async function submitPaymentReference(
  player: TelegramPlayer,
  reservationId: number,
  reference: string,
) {
  const savedPlayer = await upsertTelegramPlayer(player);
  const [initial] = await db
    .select({ drawId: lotteryReservations.drawId })
    .from(lotteryReservations)
    .where(
      and(
        eq(lotteryReservations.id, reservationId),
        eq(lotteryReservations.playerId, savedPlayer.id),
      ),
    )
    .limit(1);
  if (!initial) throw new LotteryError("Reservation not found.", 404);

  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(42017, ${initial.drawId})`);
      const [reservation] = await tx
        .select({
          reservation: lotteryReservations,
          game: lotteryDraws.game,
          drawStatus: lotteryDraws.status,
        })
        .from(lotteryReservations)
        .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
        .where(
          and(
            eq(lotteryReservations.id, reservationId),
            eq(lotteryReservations.playerId, savedPlayer.id),
          ),
        )
        .limit(1);
      if (!reservation) throw new LotteryError("Reservation not found.", 404);
      if (
        reservation.drawStatus !== "open" ||
        reservation.reservation.status !== "held" ||
        reservation.reservation.heldUntil <= new Date()
      ) {
        throw new LotteryError("The 15-minute hold has expired. Please choose again.", 400);
      }

      const [updated] = await tx
        .update(lotteryReservations)
        .set({ transactionReference: reference.trim(), status: "pending" })
        .where(
          and(
            eq(lotteryReservations.id, reservationId),
            eq(lotteryReservations.status, "held"),
          ),
        )
        .returning();
      if (!updated) throw new LotteryError("The hold is no longer active.", 409);
      return reservationView(
        updated,
        reservation.game as LotteryGame,
        savedPlayer.firstName,
      );
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    ) {
      throw new LotteryError(
        "That transaction reference has already been submitted.",
        409,
      );
    }
    throw error;
  }
}

export async function findCurrentHold(telegramId: string) {
  await expireOverdueHolds();
  const [result] = await db
    .select({ reservation: lotteryReservations, game: lotteryDraws.game })
    .from(lotteryReservations)
    .innerJoin(lotteryPlayers, eq(lotteryReservations.playerId, lotteryPlayers.id))
    .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
    .where(
      and(
        eq(lotteryPlayers.telegramId, telegramId),
        eq(lotteryReservations.status, "held"),
        gt(lotteryReservations.heldUntil, new Date()),
        eq(lotteryDraws.status, "open"),
      ),
    )
    .orderBy(desc(lotteryReservations.createdAt))
    .limit(1);
  return result
    ? {
        ...reservationView(result.reservation, result.game as LotteryGame, null),
        playerId: result.reservation.playerId,
      }
    : null;
}

export async function findCurrentReceiptReservations(telegramId: string) {
  await expireOverdueHolds();
  const results = await db
    .select({ reservation: lotteryReservations, game: lotteryDraws.game })
    .from(lotteryReservations)
    .innerJoin(lotteryPlayers, eq(lotteryReservations.playerId, lotteryPlayers.id))
    .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
    .where(
      and(
        eq(lotteryPlayers.telegramId, telegramId),
        inArray(lotteryReservations.status, ["held", "pending"]),
        eq(lotteryDraws.status, "open"),
      ),
    )
    .orderBy(desc(lotteryReservations.createdAt));
  return results.map(({ reservation, game }) =>
    reservationView(reservation, game as LotteryGame, null),
  );
}

export async function getAdminState() {
  await ensureOpenDraws();
  await expireOverdueHolds();
  const [playersResult] = await db.select({ value: count() }).from(lotteryPlayers);
  const [activeResult] = await db
    .select({ value: count() })
    .from(lotteryReservations)
    .where(inArray(lotteryReservations.status, [...ACTIVE_STATUSES]));
  const [pendingResult] = await db
    .select({ value: count() })
    .from(lotteryReservations)
    .where(eq(lotteryReservations.status, "pending"));

  const draws = await getVisibleDraws();
  const pendingReservations = await db
    .select({
      reservation: lotteryReservations,
      firstName: lotteryPlayers.firstName,
      game: lotteryDraws.game,
    })
    .from(lotteryReservations)
    .innerJoin(lotteryPlayers, eq(lotteryReservations.playerId, lotteryPlayers.id))
    .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
    .where(eq(lotteryReservations.status, "pending"))
    .orderBy(lotteryReservations.createdAt);

  return {
    draws: draws.map((draw) => ({
      id: draw.id,
      roundNumber: draw.roundNumber,
      game: draw.game,
      status: draw.status,
      winningNumber: draw.winningNumber,
      announcedAt: draw.announcedAt?.toISOString() ?? null,
    })),
    pendingReservations: pendingReservations.map(({ reservation, firstName, game }) =>
      reservationView(reservation, game as LotteryGame, firstName),
    ),
    counts: {
      players: playersResult.value,
      activeReservations: activeResult.value,
      pendingReviews: pendingResult.value,
    },
  };
}

export async function reviewPayment(reservationId: number, approved: boolean) {
  const [initial] = await db
    .select({ drawId: lotteryReservations.drawId })
    .from(lotteryReservations)
    .where(eq(lotteryReservations.id, reservationId))
    .limit(1);
  if (!initial) throw new LotteryError("Reservation not found.", 404);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(42017, ${initial.drawId})`);
    const [existing] = await tx
      .select({
        reservation: lotteryReservations,
        firstName: lotteryPlayers.firstName,
        telegramId: lotteryPlayers.telegramId,
        game: lotteryDraws.game,
      })
      .from(lotteryReservations)
      .innerJoin(lotteryPlayers, eq(lotteryReservations.playerId, lotteryPlayers.id))
      .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
      .where(eq(lotteryReservations.id, reservationId))
      .limit(1);
    if (!existing) throw new LotteryError("Reservation not found.", 404);
    if (existing.reservation.status !== "pending") {
      throw new LotteryError("This reservation is no longer awaiting review.", 409);
    }
    const [updated] = await tx
      .update(lotteryReservations)
      .set({ status: approved ? "paid" : "rejected" })
      .where(
        and(
          eq(lotteryReservations.id, reservationId),
          eq(lotteryReservations.status, "pending"),
        ),
      )
      .returning();
    if (!updated) throw new LotteryError("This reservation was already reviewed.", 409);
    return {
      reservation: reservationView(
        updated,
        existing.game as LotteryGame,
        existing.firstName,
      ),
      telegramId: existing.telegramId,
      game: existing.game as LotteryGame,
    };
  });
}

export async function findReservationByPaymentReference(reference: string) {
  const [row] = await db
    .select({
      id: lotteryReservations.id,
      status: lotteryReservations.status,
    })
    .from(lotteryReservations)
    .where(eq(lotteryReservations.transactionReference, reference))
    .limit(1);
  return row ?? null;
}

export async function announceResult(game: LotteryGame, winningNumber: number) {
  if (!Number.isInteger(winningNumber) || winningNumber < 1 || winningNumber > 100) {
    throw new LotteryError("Winning number must be between 1 and 100.", 400);
  }
  const draw = await openDrawFor(game);

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(42017, ${draw.id})`);
    const [stillOpen] = await tx
      .select()
      .from(lotteryDraws)
      .where(and(eq(lotteryDraws.id, draw.id), eq(lotteryDraws.status, "open")))
      .limit(1);
    if (!stillOpen) throw new LotteryError("This draw is already closed.", 409);

    const [roundResult] = await tx
      .select({ value: count() })
      .from(lotteryDraws)
      .where(
        and(
          eq(lotteryDraws.game, game),
          lte(lotteryDraws.id, draw.id),
        ),
      );
    const roundNumber = roundResult.value;

    const [pending] = await tx
      .select({ value: count() })
      .from(lotteryReservations)
      .where(
        and(
          eq(lotteryReservations.drawId, draw.id),
          eq(lotteryReservations.status, "pending"),
        ),
      );
    if (pending.value > 0) {
      throw new LotteryError(
        "Review all submitted transaction references before announcing the result.",
        409,
      );
    }

    const held = await tx
      .update(lotteryReservations)
      .set({ status: "expired" })
      .where(
        and(
          eq(lotteryReservations.drawId, draw.id),
          eq(lotteryReservations.status, "held"),
        ),
      )
      .returning({ id: lotteryReservations.id });

    const paid = await tx
      .select({
        reservationId: lotteryReservations.id,
        choice: lotteryReservations.choice,
        telegramId: lotteryPlayers.telegramId,
        firstName: lotteryPlayers.firstName,
        username: lotteryPlayers.username,
      })
      .from(lotteryReservations)
      .innerJoin(lotteryPlayers, eq(lotteryReservations.playerId, lotteryPlayers.id))
      .where(
        and(
          eq(lotteryReservations.drawId, draw.id),
          eq(lotteryReservations.status, "paid"),
        ),
      );
    const winningChoice =
      game === "number" ? winningNumber : groupChoiceForNumber(winningNumber);
    const winners = paid.filter((entry) => entry.choice === winningChoice);
    const winnerIds = winners.map((entry) => entry.reservationId);
    const loserIds = paid
      .filter((entry) => entry.choice !== winningChoice)
      .map((entry) => entry.reservationId);

    if (winnerIds.length > 0) {
      await tx
        .update(lotteryReservations)
        .set({ status: "won" })
        .where(inArray(lotteryReservations.id, winnerIds));
    }
    if (loserIds.length > 0) {
      await tx
        .update(lotteryReservations)
        .set({ status: "lost" })
        .where(inArray(lotteryReservations.id, loserIds));
    }

    const announcedAt = new Date();
    const [announced] = await tx
      .update(lotteryDraws)
      .set({ status: "announced", winningNumber, announcedAt })
      .where(eq(lotteryDraws.id, draw.id))
      .returning();
    await tx.insert(lotteryDraws).values({ game, status: "open" }).onConflictDoNothing();

    return {
      draw: {
        id: announced.id,
        roundNumber,
        game: announced.game,
        status: announced.status,
        winningNumber: announced.winningNumber,
        announcedAt: announced.announcedAt?.toISOString() ?? null,
      },
      winningChoice,
      nextRoundNumber: roundNumber + 1,
      winnerNames: winners.map((winner) =>
        winner.username
          ? `${winner.firstName} (@${winner.username})`
          : winner.firstName,
      ),
      winnerTelegramIds: winners.map((winner) => winner.telegramId),
      participantTelegramIds: paid.map((participant) => participant.telegramId),
      displayChoice: displayChoice(game, winningChoice),
      expiredHoldCount: held.length,
    };
  });
}

export async function getPendingReservation(reservationId: number) {
  const [row] = await db
    .select({
      reservation: lotteryReservations,
      firstName: lotteryPlayers.firstName,
      game: lotteryDraws.game,
      telegramId: lotteryPlayers.telegramId,
    })
    .from(lotteryReservations)
    .innerJoin(lotteryPlayers, eq(lotteryReservations.playerId, lotteryPlayers.id))
    .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
    .where(
      and(
        eq(lotteryReservations.id, reservationId),
        eq(lotteryReservations.status, "pending"),
      ),
    )
    .limit(1);
  return row
    ? {
        reservation: reservationView(
          row.reservation,
          row.game as LotteryGame,
          row.firstName,
        ),
        telegramId: row.telegramId,
      }
    : null;
}

export function getPaymentSettings() {
  return readSettings();
}

export function formatChoice(game: LotteryGame, choice: number): string {
  return displayChoice(game, choice);
}

export async function reviewPaymentByTelegram(
  reservationId: number,
  approved: boolean,
) {
  return reviewPayment(reservationId, approved);
}

export async function listPendingReservations() {
  const rows = await db
    .select({
      reservation: lotteryReservations,
      firstName: lotteryPlayers.firstName,
      game: lotteryDraws.game,
    })
    .from(lotteryReservations)
    .innerJoin(lotteryPlayers, eq(lotteryReservations.playerId, lotteryPlayers.id))
    .innerJoin(lotteryDraws, eq(lotteryReservations.drawId, lotteryDraws.id))
    .where(eq(lotteryReservations.status, "pending"))
    .orderBy(lotteryReservations.createdAt);
  return rows.map(({ reservation, firstName, game }) =>
    reservationView(reservation, game as LotteryGame, firstName),
  );
}
