import { timingSafeEqual } from "node:crypto";
import {
  AnnounceLotteryResultBody,
  AnnounceLotteryResultResponse,
  CancelLotteryReservationBody,
  CancelLotteryReservationParams,
  CancelLotteryReservationResponse,
  GetAdminStateBody,
  GetAdminStateResponse,
  GetLotteryStateBody,
  GetLotteryStateResponse,
  ReserveLotteryChoiceBody,
  ReserveLotteryChoiceResponse,
  ReviewReservationBody,
  ReviewReservationParams,
  ReviewReservationResponse,
  SetLotteryLanguageBody,
  SetLotteryLanguageResponse,
  SubmitPaymentReferenceBody,
  SubmitPaymentReferenceParams,
  SubmitPaymentReferenceResponse,
} from "@workspace/api-zod";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  announceResult,
  cancelReservation,
  findReservationByPaymentReference,
  getPaymentSettings,
  getAdminState,
  getPlayerLanguage,
  getLotteryState,
  reserveChoice,
  reviewPayment,
  setPlayerLanguage,
  submitPaymentReference,
  type LotteryGame,
} from "../lib/lottery";
import { sendTelegramMessage } from "../lib/telegram-api";
import { isTelegramAdmin, TelegramAuthError, verifyTelegramInitData } from "../lib/telegram-auth";
import { botText } from "../lib/bot-copy";
import { notifyDrawParticipants } from "../lib/telegram-notifications";

const router: IRouter = Router();

function sendError(req: Request, res: Response, error: unknown): void {
  if (error instanceof TelegramAuthError) {
    res.status(401).json({ error: error.message });
    return;
  }
  if (error instanceof Error && "statusCode" in error) {
    res.status(Number((error as { statusCode: number }).statusCode)).json({
      error: error.message,
    });
    return;
  }
  req.log.error({ err: error }, "Lottery API request failed.");
  res.status(500).json({ error: "Unable to complete the lottery request." });
}

function hasValidLedgerToken(req: Request, expectedToken: string): boolean {
  const authorization = req.header("authorization") ?? "";
  const providedToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!providedToken) return false;
  const provided = Buffer.from(providedToken, "utf8");
  const expected = Buffer.from(expectedToken, "utf8");
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

router.post("/webhooks/ai-sms-ledger", async (req, res): Promise<void> => {
  const expectedToken = process.env.AI_SMS_LEDGER_WEBHOOK_TOKEN;
  const allowedSenders = (process.env.AI_SMS_LEDGER_ALLOWED_SENDERS ?? "")
    .split(",")
    .map((sender) => sender.trim().toLowerCase())
    .filter(Boolean);

  if (!expectedToken || expectedToken.length < 32 || allowedSenders.length === 0) {
    res.status(503).json({ error: "SMS Ledger verification is not configured." });
    return;
  }
  if (!hasValidLedgerToken(req, expectedToken)) {
    res.status(401).json({ error: "Unauthorized." });
    return;
  }

  const payload = req.body as Record<string, unknown> | null;
  const reference =
    typeof payload?.transaction_number === "string"
      ? payload.transaction_number.trim()
      : "";
  const amount = payload?.amount;
  const currency =
    typeof payload?.currency === "string"
      ? payload.currency.trim().toUpperCase()
      : "";
  const transactionType =
    typeof payload?.transaction_type === "string"
      ? payload.transaction_type.trim().toLowerCase()
      : "";
  const sender =
    typeof payload?.sender_number === "string"
      ? payload.sender_number.trim().toLowerCase()
      : "";

  if (
    payload?.source !== "AI_SMS_LEDGER" ||
    payload.is_auto_triggered !== true ||
    reference.length < 3 ||
    reference.length > 150 ||
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !currency ||
    !transactionType ||
    !sender
  ) {
    res.status(400).json({ error: "Invalid SMS Ledger transaction payload." });
    return;
  }
  if (!allowedSenders.includes(sender)) {
    res.status(403).json({ error: "SMS sender is not approved for verification." });
    return;
  }
  if (currency !== "ETB" || transactionType !== "credit") {
    res.status(422).json({ error: "Transaction is not a matching Birr credit." });
    return;
  }

  const expectedAmount = getPaymentSettings().ticketPriceBirr;
  if (
    expectedAmount <= 0 ||
    Math.round(amount * 100) !== Math.round(expectedAmount * 100)
  ) {
    res.status(422).json({ error: "Transaction amount does not match the ticket price." });
    return;
  }

  try {
    const matched = await findReservationByPaymentReference(reference);
    if (!matched) {
      res.status(409).json({ error: "No reservation matches this transaction reference yet." });
      return;
    }
    if (matched.status === "paid") {
      res.json({ status: "already_paid", reservationId: matched.id });
      return;
    }
    if (matched.status !== "pending") {
      res.status(409).json({ error: "The matched reservation is not awaiting payment review." });
      return;
    }

    let result;
    try {
      result = await reviewPayment(matched.id, true);
    } catch (error) {
      if (error instanceof Error && "statusCode" in error) {
        const latest = await findReservationByPaymentReference(reference);
        if (latest?.status === "paid") {
          res.json({ status: "already_paid", reservationId: latest.id });
          return;
        }
      }
      throw error;
    }

    try {
      const language = await getPlayerLanguage(result.telegramId);
      const game =
        language === "am"
          ? result.game === "number"
            ? "የቁጥር ጨዋታ"
            : "የቡድን ጨዋታ"
          : result.game;
      await sendTelegramMessage(
        result.telegramId,
        botText(language, "paymentApproved", {
          game,
          choice: result.reservation.choice,
        }),
      );
    } catch {
      req.log.warn(
        { reservationId: matched.id },
        "Payment was confirmed but the player notification could not be sent.",
      );
    }

    res.json({ status: "paid", reservationId: matched.id });
  } catch (error) {
    sendError(req, res, error);
  }
});

router.post("/lottery/state", async (req, res): Promise<void> => {
  const body = GetLotteryStateBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  try {
    const player = verifyTelegramInitData(body.data.initData);
    const state = await getLotteryState(player);
    res.json(GetLotteryStateResponse.parse(state));
  } catch (error) {
    sendError(req, res, error);
  }
});

router.post("/lottery/reservations", async (req, res): Promise<void> => {
  const body = ReserveLotteryChoiceBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  try {
    const player = verifyTelegramInitData(body.data.initData);
    const reservation = await reserveChoice(
      player,
      body.data.game as LotteryGame,
      body.data.choice,
    );
    res.status(201).json(ReserveLotteryChoiceResponse.parse(reservation));
  } catch (error) {
    sendError(req, res, error);
  }
});

router.post(
  "/lottery/reservations/:reservationId/reference",
  async (req, res): Promise<void> => {
    const params = SubmitPaymentReferenceParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = SubmitPaymentReferenceBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    try {
      const player = verifyTelegramInitData(body.data.initData);
      const reservation = await submitPaymentReference(
        player,
        params.data.reservationId,
        body.data.reference,
      );
      res.json(SubmitPaymentReferenceResponse.parse(reservation));
    } catch (error) {
      sendError(req, res, error);
    }
  },
);

router.post(
  "/lottery/reservations/:reservationId/cancel",
  async (req, res): Promise<void> => {
    const params = CancelLotteryReservationParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = CancelLotteryReservationBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    try {
      const player = verifyTelegramInitData(body.data.initData);
      const reservation = await cancelReservation(
        player,
        params.data.reservationId,
      );
      res.json(CancelLotteryReservationResponse.parse(reservation));
    } catch (error) {
      sendError(req, res, error);
    }
  },
);

router.post("/lottery/language", async (req, res): Promise<void> => {
  const body = SetLotteryLanguageBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  try {
    const player = verifyTelegramInitData(body.data.initData);
    const updated = await setPlayerLanguage(player, body.data.language);
    res.json(SetLotteryLanguageResponse.parse(updated));
  } catch (error) {
    sendError(req, res, error);
  }
});

router.post("/admin/state", async (req, res): Promise<void> => {
  const body = GetAdminStateBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  try {
    const player = verifyTelegramInitData(body.data.initData);
    if (!isTelegramAdmin(player.telegramId)) {
      res.status(403).json({ error: "Administrator access is required." });
      return;
    }
    const state = await getAdminState();
    res.json(GetAdminStateResponse.parse(state));
  } catch (error) {
    sendError(req, res, error);
  }
});

router.post(
  "/admin/reservations/:reservationId/review",
  async (req, res): Promise<void> => {
    const params = ReviewReservationParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = ReviewReservationBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    try {
      const player = verifyTelegramInitData(body.data.initData);
      if (!isTelegramAdmin(player.telegramId)) {
        res.status(403).json({ error: "Administrator access is required." });
        return;
      }
      const result = await reviewPayment(
        params.data.reservationId,
        body.data.approved,
      );
      try {
        const language = await getPlayerLanguage(result.telegramId);
        const game =
          language === "am"
            ? result.game === "number"
              ? "የቁጥር ጨዋታ"
              : "የቡድን ጨዋታ"
            : result.game;
        await sendTelegramMessage(
          result.telegramId,
          body.data.approved
            ? botText(language, "paymentApproved", {
                game,
                choice: result.reservation.choice,
              })
            : botText(language, "paymentRejected"),
        );
      } catch {
        req.log.warn({ reservationId: params.data.reservationId }, "Could not notify player about payment review.");
      }
      res.json(ReviewReservationResponse.parse(result.reservation));
    } catch (error) {
      sendError(req, res, error);
    }
  },
);

router.post("/admin/draws/announce", async (req, res): Promise<void> => {
  const body = AnnounceLotteryResultBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  try {
    const player = verifyTelegramInitData(body.data.initData);
    if (!isTelegramAdmin(player.telegramId)) {
      res.status(403).json({ error: "Administrator access is required." });
      return;
    }
    const result = await announceResult(
      body.data.game as LotteryGame,
      body.data.winningNumber,
    );
    const failures = await notifyDrawParticipants(
      result,
      body.data.winningNumber,
    );
    if (failures > 0) {
      req.log.warn({ failures }, "Some players could not be notified about the draw result.");
    }
    const response = {
      draw: result.draw,
      winningChoice: result.winningChoice,
      nextRoundNumber: result.nextRoundNumber,
      winnerNames: result.winnerNames,
    };
    res.json(AnnounceLotteryResultResponse.parse(response));
  } catch (error) {
    sendError(req, res, error);
  }
});

export default router;
