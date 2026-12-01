import {
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const lotteryPlayers = pgTable(
  "lottery_players",
  {
    id: serial("id").primaryKey(),
    telegramId: text("telegram_id").notNull(),
    firstName: text("first_name").notNull(),
    username: text("username"),
    language: text("language").notNull().default("en"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("lottery_players_telegram_id_idx").on(table.telegramId)],
);

export const lotteryDraws = pgTable(
  "lottery_draws",
  {
    id: serial("id").primaryKey(),
    game: text("game").notNull(),
    status: text("status").notNull().default("open"),
    winningNumber: integer("winning_number"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    announcedAt: timestamp("announced_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("lottery_draws_one_open_per_game_idx")
      .on(table.game)
      .where(sql`${table.status} = 'open'`),
  ],
);

export const lotteryReservations = pgTable(
  "lottery_reservations",
  {
    id: serial("id").primaryKey(),
    playerId: integer("player_id")
      .notNull()
      .references(() => lotteryPlayers.id),
    drawId: integer("draw_id")
      .notNull()
      .references(() => lotteryDraws.id),
    game: text("game").notNull(),
    choice: integer("choice").notNull(),
    status: text("status").notNull().default("held"),
    heldUntil: timestamp("held_until", { withTimezone: true }).notNull(),
    transactionReference: text("transaction_reference"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("lottery_reservations_one_active_choice_idx")
      .on(table.drawId, table.choice)
      .where(sql`${table.status} IN ('held', 'pending', 'paid')`),
    uniqueIndex("lottery_reservations_transaction_reference_idx")
      .on(table.transactionReference)
      .where(sql`${table.transactionReference} IS NOT NULL`),
  ],
);

export const telegramBotState = pgTable("telegram_bot_state", {
  id: integer("id").primaryKey().default(1),
  lastUpdateId: integer("last_update_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
