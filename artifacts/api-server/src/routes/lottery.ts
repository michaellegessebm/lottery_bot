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
  getPlayerLanguage,
  getAdminState,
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
    const participants = [...new Set(result.participantTelegramIds)];
    const winners = new Set(result.winnerTelegramIds);
    const notifications = await Promise.allSettled(
        participants.map(async (telegramId) => {
          const language = await getPlayerLanguage(telegramId);
          const game =
            language === "am"
              ? result.draw.game === "number"
                ? "የቁጥር ጨዋታ"
                : "የቡድን ጨዋታ"
              : result.draw.game;
          return sendTelegramMessage(
            telegramId,
            botText(
              language,
              winners.has(telegramId) ? "winnerNotice" : "nonWinnerNotice",
              { game, number: body.data.winningNumber },
            ),
          );
        }),
    );
    const failures = notifications.filter((entry) => entry.status === "rejected").length;
    if (failures > 0) {
      req.log.warn({ failures }, "Some players could not be notified about the draw result.");
    }
    const response = {
      draw: result.draw,
      winningChoice: result.winningChoice,
      winnerNames: result.winnerNames,
    };
    res.json(AnnounceLotteryResultResponse.parse(response));
  } catch (error) {
    sendError(req, res, error);
  }
});

export default router;
