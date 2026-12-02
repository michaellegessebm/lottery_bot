import { getPlayerLanguage } from "./lottery";
import {
  botText,
  formatDrawDate,
  LOTTERY_PRIZES_BIRR,
  type Language,
} from "./bot-copy";
import { sendTelegramMessage, type TelegramReplyMarkup } from "./telegram-api";
import type { announceResult } from "./lottery";

type AnnouncedDraw = Awaited<ReturnType<typeof announceResult>>;

function gameLabel(language: Language, game: AnnouncedDraw["draw"]["game"]): string {
  if (language === "en") return game === "number" ? "number game" : "group game";
  return game === "number" ? "የቁጥር ጨዋታ" : "የቡድን ጨዋታ";
}

export async function notifyDrawParticipants(
  result: AnnouncedDraw,
  winningNumber: number,
): Promise<number> {
  const participantIds = [...new Set(result.participantTelegramIds)];
  const winnerIds = new Set(result.winnerTelegramIds);
  const notifications = await Promise.allSettled(
    participantIds.map(async (telegramId) => {
      const language = await getPlayerLanguage(telegramId);
      const game = gameLabel(language, result.draw.game);
      const winners =
        result.winnerNames.length > 0
          ? botText(language, "winnerNames", {
              names: result.winnerNames.join(", "),
            })
          : botText(language, "noWinners");
      const publicResult = botText(language, "drawAnnouncement", {
        game,
        number: winningNumber,
        choice: result.displayChoice,
        winners,
        meta: botText(language, "drawMeta", {
          round: result.draw.roundNumber,
          date: formatDrawDate(result.draw.announcedAt, language),
          nextRound: result.nextRoundNumber,
        }),
      });
      const isWinner = winnerIds.has(telegramId);
      const personalResult = isWinner
        ? botText(language, "winnerNotice", {
            prize: LOTTERY_PRIZES_BIRR[result.draw.game as "number" | "group"],
          })
        : botText(language, "nonWinnerNotice", {
            game,
            number: winningNumber,
          });
      const markup: TelegramReplyMarkup | undefined = isWinner
        ? {
            keyboard: [
              [
                {
                  text: botText(language, "sharePhone"),
                  request_contact: true,
                },
              ],
            ],
            resize_keyboard: true,
            one_time_keyboard: true,
            input_field_placeholder: botText(language, "sharePhone"),
          }
        : undefined;
      await sendTelegramMessage(
        telegramId,
        `${publicResult}\n\n${personalResult}`,
        markup,
      );
    }),
  );
  return notifications.filter((entry) => entry.status === "rejected").length;
}
