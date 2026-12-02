# Telegram Lottery

A Telegram lottery bot and Mini App where players reserve a number or number group, submit a Birr payment reference, and track the draw.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm --filter @workspace/lottery-mini-app run dev` — run the Telegram Mini App
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string
- Required secret: `TELEGRAM_BOT_TOKEN`
- Lottery settings: `TELEGRAM_ADMIN_IDS`, `LOTTERY_TICKET_PRICE_BIRR`, `LOTTERY_PAYMENT_INSTRUCTIONS`
- SMS Ledger webhook settings: `AI_SMS_LEDGER_WEBHOOK_TOKEN` (32+ characters) and `AI_SMS_LEDGER_ALLOWED_SENDERS` (comma-separated exact SMS sender IDs)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- Telegram bot polling and game logic live in `artifacts/api-server/src/lib/`.
- Lottery persistence schema lives in `lib/db/src/schema/lottery.ts`.
- API contracts live in `lib/api-spec/openapi.yaml`; regenerate client and validation types after edits.
- Telegram Mini App player and admin views live in `artifacts/lottery-mini-app/src/App.tsx`.

## Architecture decisions

- Mini App requests use Telegram's signed `initData`; the bot's private-chat flow uses the Telegram sender ID.
- Payment references are manually reviewed by administrators; a submitted reference alone is not verified payment.
- Receipt screenshots sent in private chat are forwarded to configured admins with reservation context using Telegram's file ID; the app does not save the image. If a player has multiple active reservations, they must put `#<reservation ID>` in the photo caption. A screenshot does not replace the transaction reference or verify payment.
- Choices are held for 15 minutes. Players may cancel an unpaid hold before expiry, but cannot cancel after submitting a payment reference. Pending references block draw announcements until reviewed.
- The bot and Mini App support English and Amharic, with each player's language saved to their Telegram account.
- The bot notifies players when holds expire and provides menu navigation. Telegram admins can review payments and announce draws from the bot's admin menu.
- Each game has its own sequential round number. Announcing a result opens the next round, and result messages include the announced round and East Africa date.
- The AI SMS Ledger can post to `/api/webhooks/ai-sms-ledger` using a Bearer token. Only allowlisted sender IDs, ETB credits, exact ticket amounts, and matching pending references are auto-approved; raw SMS text is not stored by the lottery API.
- Announced results are sent privately to every player with a paid entry in that draw, including the winner name(s). Winners can share their own Telegram contact to request withdrawal; the bot forwards the phone number only to configured admins and does not store it in the database.
- Group results map winning numbers to 1–10, 11–20, and subsequent ten-number ranges through 91–100.
- Winner prizes are 7,000 Birr for the number game and 700 Birr for the group game.
- Choice indicators are green when available, blue while held or awaiting review, and red after payment is confirmed. The number game choice list is paginated so its Back to main menu button stays visible. Admins can tap a draw type and reply with the winning number, or use `/draw number 42` / `/draw group 42`.

## Product

- Players can join from Telegram, choose a number or group, submit a payment reference, and check reservation status.
- Administrators can review payment references and announce winning numbers through the bot or signed Mini App.

## User preferences

No standing preferences recorded.

## Gotchas

- Long polling supports one running server process per bot token.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
