export type Language = "en" | "am";

export const LOTTERY_PRIZES_BIRR = {
  number: 7000,
  group: 700,
} as const;

const english = {
  welcome:
    "Welcome, {{name}}. Choose a number from 1–100 or a group from 1–10 through 91–100. Each choice costs {{price}} Birr. A choice is held for 15 minutes while you pay. After you send your transaction reference, an administrator reviews it before the draw.",
  chooseNumber: "Choose a number",
  chooseGroup: "Choose a group",
  adminMenu: "Admin panel",
  language: "Language / ቋንቋ",
  chooseLanguage: "Choose your language.",
  languageSaved: "Language updated.",
  mainMenu: "Main menu",
  backToMenu: "Back to main menu",
  currentRound: "Current round: #{{round}}.",
  roundNumber: "Round #{{round}}",
  numberPrompt: "Choose one available number from 1 to 100.",
  groupPrompt:
    "Choose one available group. Groups are 1–10, 11–20, and so on through 91–100.",
  choicesAvailable: "{{count}} choices available.",
  choiceLegend: "🟢 Available · 🔵 Held / waiting · 🔴 Paid",
  choiceTaken: "This choice is taken. Please choose another.",
  pageNotice: "Page {{page}} of {{pages}}.",
  previousPage: "Previous",
  nextPage: "Next",
  numberGamePromoCaption: "Number game prize: 7,000 Birr. Choose your number below.",
  prizeDetails: "Winner prizes: number game 7,000 Birr; group game 700 Birr.",
  held:
    "Your {{game}} choice {{choice}} is held until {{time}} East Africa Time.\n\nDeposit {{price}} Birr using:\n{{instructions}}\n\n{{prizes}}\n\nThen reply with your transaction reference. The administrator will review it. A reference alone does not confirm payment.",
  cancelHold: "Cancel this hold",
  cancelNotAllowed:
    "This reservation can only be cancelled before the 15-minute hold expires and before you submit a payment reference.",
  cancelNoActive:
    "You have no cancellable unpaid hold. After a payment reference is submitted, only an administrator can review or release the reservation.",
  cancelled:
    "Your {{game}} choice {{choice}} was cancelled. It is available for someone else now.",
  expired:
    "Your 15-minute hold for {{game}} {{choice}} expired. That choice has been released. Use the menu below to choose again.",
  referenceReceived:
    "Reference received for {{game}} {{choice}}. It is waiting for administrator review. Your choice stays reserved until the draw is announced.",
  receiptPhotoNoReservation:
    "I couldn't match this screenshot to an active reservation. Choose a number first, then send the screenshot while its reservation is active.",
  receiptPhotoNeedId:
    "You have more than one active reservation. Add the reservation ID as #ID in the photo caption so I can match it correctly:\n{{reservations}}",
  receiptPhotoForwarded:
    "Your screenshot was sent privately to the administrator for review. The bot does not save it in the lottery database. Please send the transaction reference as text too; a screenshot alone does not confirm payment.",
  receiptPhotoNoAdmins:
    "I couldn't forward the screenshot because no administrator chat is configured. Please contact the lottery administrator.",
  receiptPhotoForwardFailed:
    "I couldn't deliver the screenshot to an administrator. Please try again shortly.",
  receiptPhotoAdminCaption:
    "Payment screenshot from {{player}} ({{username}}).\nReservation #{{id}} · {{game}} {{choice}} · status: {{status}} · reference: {{reference}}.\n{{note}}",
  noHold:
    "I couldn't find an active hold for your account. Use the menu to choose an available number or group.",
  statusNone: "You have no current reservations.",
  statusEntry:
    "#{{id}} {{game}} {{choice}} — {{status}}{{timeSuffix}}",
  statusHeld: "held",
  statusPending: "awaiting review",
  statusPaid: "confirmed",
  statusRejected: "rejected",
  statusExpired: "expired",
  statusCancelled: "cancelled",
  statusWon: "won",
  statusLost: "not selected",
  paymentApproved:
    "Your payment reference was approved. Your {{game}} choice {{choice}} is confirmed.",
  paymentRejected:
    "Your payment reference was rejected and the choice was released. Use the menu to choose again.",
  adminRequired: "Administrator access is required.",
  adminStats:
    "Admin panel\nPlayers: {{players}}\nActive choices: {{active}}\nPayments to review: {{pending}}\n\nUse the buttons below or these commands:\n/pending\n/approve ID\n/reject ID\n/draw number 42\n/draw group 42",
  pendingNone: "There are no payment references waiting for review.",
  pendingEntry:
    "#{{id}} {{name}} — {{game}} {{choice}} — reference: {{reference}}",
  approve: "Approve",
  reject: "Reject",
  reviewDone: "Reservation #{{id}} reviewed.",
  reviewUsage: "Usage: /approve ID or /reject ID",
  drawUsage: "Usage: /draw number 42 or /draw group 42",
  drawPending:
    "Review all submitted transaction references before announcing the result.",
  drawResult:
    "Result announced. Winning number: {{number}}. Winning choice: {{choice}}. {{winners}}\n\n{{meta}}",
  drawAnnouncement:
    "The {{game}} draw result is in. Winning number: {{number}}. Winning choice: {{choice}}. {{winners}}\n\n{{meta}}",
  drawMeta:
    "Round #{{round}} · Date: {{date}} · Next round #{{nextRound}} is now open.",
  noWinners: "No confirmed players chose the winning option.",
  winnerNames: "Winners: {{names}}.",
  winnerNotice:
    "Congratulations—you won {{prize}} Birr. To request your withdrawal, share your own phone number using the button below. It will be sent privately to the lottery administrator.",
  nonWinnerNotice:
    "The {{game}} draw result is {{number}}. Your choice did not win this draw.",
  sharePhone: "Share phone number to request withdrawal",
  phoneNotOwn:
    "Please use the button to share your own phone number. Contacts belonging to someone else are not accepted.",
  winnerNotFound:
    "I couldn't find a winning reservation for your account. Only confirmed winners can request a withdrawal here.",
  withdrawalSubmitted:
    "Your withdrawal request was sent to the lottery administrator. They will contact you.",
  withdrawalSendFailed:
    "Your request could not reach the administrator. Please try sharing your number again shortly.",
  withdrawalAdminNotice:
    "Withdrawal request from winner {{name}} ({{username}}). Prize: {{prize}} Birr. Game: {{game}}. Winning number: {{number}}. Choice: {{choice}}. Phone: {{phone}}",
  unknownAdmin: "Unknown administrator command. Use /admin for help.",
  unknownCommand: "Use /start to choose a game or /status to check your reservation.",
  privateChat: "For privacy, please continue in a private chat with the lottery bot.",
  callbackUnavailable: "This action is no longer available.",
  callbackPrivate: "Please continue in a private chat.",
  callbackChat: "Open the bot chat to continue.",
  actionFailed: "That action could not be completed. Please try again.",
  holdCancelledNotice: "Hold cancelled.",
  adminPending: "Payment references",
  adminDrawNumber: "Announce number result",
  adminDrawGroup: "Announce group result",
  adminDrawPrompt:
    "Type the winning number (1–100) for the {{game}} draw. You can also use /draw {{gameCommand}} 42.",
  adminDrawInvalid: "Enter a whole number from 1 to 100, or cancel this draw prompt.",
  drawPromptCancelled: "Draw announcement cancelled.",
  drawPromptExpired: "The draw prompt expired. Open the admin menu and choose the draw again.",
  adminMenuTitle: "Admin controls",
  usageMyId: "Your Telegram user ID is {{id}}.",
  referenceDuplicate: "That transaction reference has already been submitted.",
} as const;

type BotMessageKey = keyof typeof english;

const amharic: Record<BotMessageKey, string> = {
  welcome:
    "እንኳን ደህና መጡ፣ {{name}}። ከ1–100 ውስጥ ቁጥር ወይም ከ1–10 እስከ 91–100 ያለ ቡድን ይምረጡ። እያንዳንዱ ምርጫ {{price}} ብር ነው። ክፍያውን ለመፈጸም ምርጫዎ ለ15 ደቂቃ ይያዛል። የግብይት ማጣቀሻ ቁጥር ከላኩ በኋላ አስተዳዳሪው ያረጋግጠዋል።",
  chooseNumber: "ቁጥር ይምረጡ",
  chooseGroup: "ቡድን ይምረጡ",
  adminMenu: "የአስተዳዳሪ ምናሌ",
  language: "Language / ቋንቋ",
  chooseLanguage: "የሚመርጡትን ቋንቋ ይምረጡ።",
  languageSaved: "ቋንቋው ተቀይሯል።",
  mainMenu: "ዋና ምናሌ",
  backToMenu: "ወደ ዋና ምናሌ",
  currentRound: "የአሁኑ ዙር፦ #{{round}}።",
  roundNumber: "ዙር #{{round}}",
  numberPrompt: "ከ1 እስከ 100 ያለ ክፍት ቁጥር ይምረጡ።",
  groupPrompt:
    "ክፍት ቡድን ይምረጡ። ቡድኖቹ 1–10፣ 11–20 እና በዚሁ መልኩ እስከ 91–100 ናቸው።",
  choicesAvailable: "{{count}} ምርጫዎች ክፍት ናቸው።",
  choiceLegend: "🟢 ክፍት · 🔵 ተይዟል/ማረጋገጫ ይጠብቃል · 🔴 ተከፍሏል",
  choiceTaken: "ይህ ምርጫ ተይዟል። እባክዎ ሌላ ይምረጡ።",
  pageNotice: "ገጽ {{page}} ከ {{pages}}።",
  previousPage: "ቀዳሚ",
  nextPage: "ቀጣይ",
  numberGamePromoCaption: "የቁጥር ጨዋታ ሽልማት፦ 7,000 ብር። ከታች ቁጥርዎን ይምረጡ።",
  prizeDetails: "የአሸናፊ ሽልማት፦ የቁጥር ጨዋታ 7,000 ብር፤ የቡድን ጨዋታ 700 ብር።",
  held:
    "የ{{game}} ምርጫዎ {{choice}} እስከ {{time}} የምስራቅ አፍሪካ ሰዓት ድረስ ተይዟል።\n\n{{price}} ብር በዚህ መረጃ ይክፈሉ፦\n{{instructions}}\n\n{{prizes}}\n\nከዚያ የግብይት ማጣቀሻ ቁጥሩን ይላኩ። አስተዳዳሪው ያረጋግጠዋል። ማጣቀሻ ቁጥር ብቻውን ክፍያ መፈጸሙን አያረጋግጥም።",
  cancelHold: "ይህን ይዞታ ሰርዝ",
  cancelNotAllowed:
    "ይህ ይዞታ የ15 ደቂቃው ጊዜ ከማለቁ እና የክፍያ ማጣቀሻ ቁጥር ከመላኩ በፊት ብቻ ሊሰረዝ ይችላል።",
  cancelNoActive:
    "ሊሰረዝ የሚችል ያልተከፈለ ይዞታ የለዎትም። የክፍያ ማጣቀሻ ከተላከ በኋላ አስተዳዳሪ ብቻ ምርጫውን ሊያረጋግጥ ወይም ሊለቅ ይችላል።",
  cancelled:
    "የ{{game}} ምርጫዎ {{choice}} ተሰርዟል። ሌሎች ተጠቃሚዎች አሁን ሊመርጡት ይችላሉ።",
  expired:
    "የ{{game}} {{choice}} ይዞታዎ የ15 ደቂቃ ጊዜ አልቋል። ምርጫው ተለቋል። እንደገና ለመምረጥ ከታች ያለውን ምናሌ ይጠቀሙ።",
  referenceReceived:
    "ለ{{game}} {{choice}} የሰጡት ማጣቀሻ ደርሷል። አስተዳዳሪው እስኪያረጋግጥ ይጠብቁ። የሎተሪው ውጤት እስኪገለጽ ምርጫዎ ይጠበቃል።",
  receiptPhotoNoReservation:
    "ይህን ስክሪንሾት ከንቁ ምርጫ ጋር ማዛመድ አልቻልኩም። መጀመሪያ ቁጥር ይምረጡ፣ ከዚያ ይዞታው ንቁ ሳለ ስክሪንሾቱን ይላኩ።",
  receiptPhotoNeedId:
    "ከአንድ በላይ ንቁ ምርጫ አለዎት። ከስክሪንሾቱ መግለጫ ውስጥ የምርጫውን መለያ እንደ #ID ያክሉ፦\n{{reservations}}",
  receiptPhotoForwarded:
    "ስክሪንሾትዎ ለግምገማ በግል ለአስተዳዳሪው ተልኳል። ቦቱ በሎተሪው ዳታቤዝ ውስጥ አያስቀምጠውም። የግብይት ማጣቀሻውን ቁጥር በጽሑፍ ይላኩ፤ ስክሪንሾት ብቻውን ክፍያን አያረጋግጥም።",
  receiptPhotoNoAdmins:
    "ስክሪንሾቱን ለመላክ የተዋቀረ የአስተዳዳሪ ውይይት የለም። እባክዎ የሎተሪውን አስተዳዳሪ ያነጋግሩ።",
  receiptPhotoForwardFailed:
    "ስክሪንሾቱን ለአስተዳዳሪ መላክ አልተቻለም። እባክዎ በቅርቡ እንደገና ይሞክሩ።",
  receiptPhotoAdminCaption:
    "የክፍያ ስክሪንሾት ከ{{player}} ({{username}})።\nምርጫ #{{id}} · {{game}} {{choice}} · ሁኔታ፦ {{status}} · ማጣቀሻ፦ {{reference}}።\n{{note}}",
  noHold:
    "ንቁ የቁጥር ይዞታ አላገኘሁም። ክፍት ቁጥር ወይም ቡድን ለመምረጥ ምናሌውን ይጠቀሙ።",
  statusNone: "አሁን ምንም የተያዘ ምርጫ የለዎትም።",
  statusEntry:
    "#{{id}} {{game}} {{choice}} — {{status}}{{timeSuffix}}",
  statusHeld: "ተይዟል",
  statusPending: "ማረጋገጫ በመጠባበቅ ላይ",
  statusPaid: "ተረጋግጧል",
  statusRejected: "አልተቀበለም",
  statusExpired: "ጊዜው አልቋል",
  statusCancelled: "ተሰርዟል",
  statusWon: "አሸንፈዋል",
  statusLost: "አልተመረጠም",
  paymentApproved:
    "የክፍያ ማጣቀሻዎ ተረጋግጧል። የ{{game}} ምርጫዎ {{choice}} ተረጋግጧል።",
  paymentRejected:
    "የክፍያ ማጣቀሻዎ አልተቀበለም፤ ምርጫው ተለቋል። እንደገና ለመምረጥ ምናሌውን ይጠቀሙ።",
  adminRequired: "የአስተዳዳሪ ፈቃድ ያስፈልጋል።",
  adminStats:
    "የአስተዳዳሪ ምናሌ\nተጠቃሚዎች፦ {{players}}\nንቁ ምርጫዎች፦ {{active}}\nየሚጠብቁ ክፍያዎች፦ {{pending}}\n\nከታች ያሉትን ቁልፎች ወይም ትእዛዞች ይጠቀሙ፦\n/pending\n/approve ID\n/reject ID\n/draw number 42\n/draw group 42",
  pendingNone: "ለማረጋገጥ የሚጠብቅ የክፍያ ማጣቀሻ የለም።",
  pendingEntry:
    "#{{id}} {{name}} — {{game}} {{choice}} — ማጣቀሻ፦ {{reference}}",
  approve: "አጽድቅ",
  reject: "ውድቅ አድርግ",
  reviewDone: "ቁጥር #{{id}} ተመርምሯል።",
  reviewUsage: "አጠቃቀም፦ /approve ID ወይም /reject ID",
  drawUsage: "አጠቃቀም፦ /draw number 42 ወይም /draw group 42",
  drawPending:
    "ውጤቱን ከማወጅዎ በፊት የተላኩ ሁሉንም የክፍያ ማጣቀሻዎች ያረጋግጡ።",
  drawResult:
    "ውጤቱ ታውጇል። አሸናፊ ቁጥር፦ {{number}}። አሸናፊ ምርጫ፦ {{choice}}። {{winners}}\n\n{{meta}}",
  drawAnnouncement:
    "የ{{game}} ጨዋታ ውጤት ታውጇል። አሸናፊ ቁጥር፦ {{number}}። አሸናፊ ምርጫ፦ {{choice}}። {{winners}}\n\n{{meta}}",
  drawMeta:
    "ዙር #{{round}} · ቀን፦ {{date}} · ቀጣይ ዙር #{{nextRound}} ተከፍቷል።",
  noWinners: "ከተረጋገጡ ተጫዋቾች መካከል አሸናፊውን ምርጫ የያዘ የለም።",
  winnerNames: "አሸናፊዎች፦ {{names}}።",
  winnerNotice:
    "እንኳን ደስ አለዎት፤ {{prize}} ብር አሸንፈዋል። የወጪ ጥያቄ ለማቅረብ ከታች ያለውን ቁልፍ በመጠቀም የራስዎን ስልክ ቁጥር ያጋሩ። ቁጥሩ በግል ለሎተሪ አስተዳዳሪው ይላካል።",
  nonWinnerNotice:
    "የ{{game}} ውጤት {{number}} ነው። በዚህ ዙር ምርጫዎ አላሸነፈም።",
  sharePhone: "የወጪ ጥያቄ ለማቅረብ ስልክ ቁጥር ያጋሩ",
  phoneNotOwn:
    "እባክዎ የራስዎን ስልክ ቁጥር ለማጋራት ቁልፉን ይጠቀሙ። የሌላ ሰው ኮንታክት አይቀበልም።",
  winnerNotFound:
    "ለመለያዎ የአሸናፊ ምርጫ አላገኘሁም። የወጪ ጥያቄ ማቅረብ የሚችሉት የተረጋገጡ አሸናፊዎች ብቻ ናቸው።",
  withdrawalSubmitted:
    "የወጪ ጥያቄዎ ለሎተሪ አስተዳዳሪው ተልኳል። እርስዎን ያነጋግርዎታል።",
  withdrawalSendFailed:
    "ጥያቄዎን ለአስተዳዳሪው መላክ አልተቻለም። እባክዎ ቁጥርዎን በኋላ እንደገና ያጋሩ።",
  withdrawalAdminNotice:
    "የወጪ ጥያቄ ከአሸናፊ {{name}} ({{username}})። ሽልማት፦ {{prize}} ብር። ጨዋታ፦ {{game}}። አሸናፊ ቁጥር፦ {{number}}። ምርጫ፦ {{choice}}። ስልክ፦ {{phone}}",
  unknownAdmin: "ያልታወቀ የአስተዳዳሪ ትእዛዝ። እገዛ ለማግኘት /admin ይጠቀሙ።",
  unknownCommand: "ጨዋታ ለመምረጥ /start፣ የምርጫዎን ሁኔታ ለማየት /status ይጠቀሙ።",
  privateChat: "ለደህንነት ከሎተሪ ቦቱ ጋር በግል ውይይት ይቀጥሉ።",
  callbackUnavailable: "ይህ እርምጃ ከእንግዲህ አይገኝም።",
  callbackPrivate: "እባክዎ በግል ውይይት ይቀጥሉ።",
  callbackChat: "ለመቀጠል የቦቱን ውይይት ይክፈቱ።",
  actionFailed: "ይህን እርምጃ ማጠናቀቅ አልተቻለም። እንደገና ይሞክሩ።",
  holdCancelledNotice: "ይዞታው ተሰርዟል።",
  adminPending: "የክፍያ ማጣቀሻዎች",
  adminDrawNumber: "የቁጥር ውጤት አውጅ",
  adminDrawGroup: "የቡድን ውጤት አውጅ",
  adminDrawPrompt:
    "ለ{{game}} ዙር ከ1 እስከ 100 ያለውን አሸናፊ ቁጥር ይጻፉ። በትእዛዝ ለማወጅ /draw {{gameCommand}} 42 ይጠቀሙ።",
  adminDrawInvalid: "ከ1 እስከ 100 ያለ ሙሉ ቁጥር ያስገቡ ወይም ይህን የውጤት ማወጃ ይሰርዙ።",
  drawPromptCancelled: "የውጤት ማወጃው ተሰርዟል።",
  drawPromptExpired: "የውጤት ማወጃ ጊዜው አልቋል። ከአስተዳዳሪ ምናሌው ጨዋታውን እንደገና ይምረጡ።",
  adminMenuTitle: "የአስተዳዳሪ ቁጥጥሮች",
  usageMyId: "የTelegram ተጠቃሚ መለያዎ {{id}} ነው።",
  referenceDuplicate: "ይህ የግብይት ማጣቀሻ አስቀድሞ ተልኳል።",
};

export function botText(
  language: Language,
  key: BotMessageKey,
  values: Record<string, string | number> = {},
): string {
  const template = (language === "am" ? amharic : english)[key];
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(values[name] ?? ""),
  );
}

export function formatDrawDate(date: string | null, language: Language): string {
  if (!date || Number.isNaN(new Date(date).getTime())) {
    return language === "am" ? "ቀን አልተገኘም" : "Date unavailable";
  }
  return new Intl.DateTimeFormat(language === "am" ? "am-ET" : "en-ET", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(new Date(date));
}
