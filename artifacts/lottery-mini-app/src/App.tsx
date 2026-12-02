import { useEffect, useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useToast } from '@/hooks/use-toast';
import { Link, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import { ArrowRight, BadgeCheck, CalendarClock, Check, ChevronDown, CircleAlert, CircleHelp, Clock3, ExternalLink, LoaderCircle, LockKeyhole, RefreshCw, ShieldCheck, Ticket, Trophy, WalletCards, X } from 'lucide-react';
import {
  AnnounceDrawInputGame,
  useAnnounceLotteryResult,
  useCancelLotteryReservation,
  useGetAdminState,
  useGetLotteryState,
  useHealthCheck,
  useReserveLotteryChoice,
  useReviewReservation,
  useSubmitPaymentReference,
  useSetLotteryLanguage,
} from '@workspace/api-client-react';
import type { Draw, Reservation } from '@workspace/api-client-react';
import NotFound from '@/pages/not-found';
import { t, type AppLanguage } from '@/lib/i18n';

const queryClient = new QueryClient();

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        initDataUnsafe?: { user?: { first_name?: string; username?: string } };
        ready?: () => void;
        expand?: () => void;
        colorScheme?: string;
      };
    };
  }
}

const gameNames = { number: 'Lucky number', group: 'Number group' } as const;
type Game = keyof typeof gameNames;
type ChoiceStatus = 'held' | 'pending' | 'paid';

function money(value: number) {
  return new Intl.NumberFormat('en-US').format(value);
}

function remainingTime(until: string) {
  const ms = Math.max(0, new Date(until).getTime() - Date.now());
  return `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
}

function formatDrawDate(date: string, language: AppLanguage) {
  return new Intl.DateTimeFormat(language === 'am' ? 'am-ET' : 'en-ET', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(new Date(date));
}

function AppFrame() {
  const [location, navigate] = useLocation();
  const { toast } = useToast();
  const session = window.Telegram?.WebApp?.initData?.trim() ?? '';
  const telegramUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
  const lottery = useGetLotteryState();
  const admin = useGetAdminState();
  const reserve = useReserveLotteryChoice();
  const cancel = useCancelLotteryReservation();
  const payment = useSubmitPaymentReference();
  const saveLanguage = useSetLotteryLanguage();
  const review = useReviewReservation();
  const announce = useAnnounceLotteryResult();
  const health = useHealthCheck({ query: { refetchInterval: 60_000 } });
  const client = useQueryClient();
  const [mode, setMode] = useState<Game>('number');
  const [selected, setSelected] = useState<number | null>(null);
  const [referenceFor, setReferenceFor] = useState<number | null>(null);
  const [reference, setReference] = useState('');
  const [notice, setNotice] = useState('');
  const [adminGame, setAdminGame] = useState<Game>('number');
  const [winningNumber, setWinningNumber] = useState('');
  const [now, setNow] = useState(Date.now());
  const isAdminPath = location === '/admin';

  useEffect(() => {
    if (!session) return;
    window.Telegram?.WebApp?.ready?.();
    window.Telegram?.WebApp?.expand?.();
    lottery.mutate({ data: { initData: session } });
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const interval = window.setInterval(
      () => lottery.mutate({ data: { initData: session } }),
      15_000,
    );
    return () => window.clearInterval(interval);
  }, [session, lottery.mutate]);

  useEffect(() => {
    if (session && isAdminPath) admin.mutate({ data: { initData: session } });
  }, [session, isAdminPath]);

  useEffect(() => {
    if (!session || !isAdminPath) return;
    const interval = window.setInterval(
      () => admin.mutate({ data: { initData: session } }),
      15_000,
    );
    return () => window.clearInterval(interval);
  }, [session, isAdminPath, admin.mutate]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const state = lottery.data;
  const adminState = admin.data;
  const language: AppLanguage = state?.player.language === 'am' ? 'am' : 'en';
  const unavailable = state?.unavailable;
  const activeReservations = useMemo(
    () => state?.reservations.filter((item) => ['held', 'pending', 'paid'].includes(item.status)) ?? [],
    [state?.reservations],
  );
  const takenChoiceError =
    reserve.error instanceof Error && /already held|just taken/i.test(reserve.error.message);
  const noticeError = (takenChoiceError ? null : reserve.error) || cancel.error || payment.error || review.error || announce.error;
  const errorText = noticeError instanceof Error ? noticeError.message : noticeError ? 'That action could not be completed. Please try again.' : '';
  const refreshPlayer = () => {
    if (session) lottery.mutate({ data: { initData: session } });
  };
  const refreshAdmin = () => {
    if (session && isAdminPath) admin.mutate({ data: { initData: session } });
  };

  function updateLanguage(next: AppLanguage) {
    if (!session || next === language) return;
    saveLanguage.mutate(
      { data: { initData: session, language: next } },
      { onSuccess: () => refreshPlayer() },
    );
  }

  function cancelHold(id: number) {
    if (!session || !window.confirm(t(language, 'cancelConfirm'))) return;
    cancel.mutate(
      { reservationId: id, data: { initData: session } },
      {
        onSuccess: () => {
          setReferenceFor(null);
          setReference('');
          setNotice(t(language, 'cancelled'));
          refreshPlayer();
        },
        onError: () => setNotice(t(language, 'cancelNotAvailable')),
      },
    );
  }

  function reserveChoice() {
    if (!session || selected === null) return;
    setNotice('');
    reserve.mutate({ data: { initData: session, game: mode, choice: selected } }, {
      onSuccess: (reservation) => {
        setNotice('Your choice is held for 15 minutes. Complete payment and submit the reference before the timer ends.');
        setReferenceFor(reservation.id);
        setReference('');
        refreshPlayer();
      },
      onError: (error) => {
        if (error instanceof Error && /already held|just taken/i.test(error.message)) {
          toast({
            title: t(language, 'choiceTakenTitle'),
            description: t(language, 'choiceTaken'),
            variant: 'destructive',
          });
          refreshPlayer();
        }
      },
    });
  }

  function submitReference(id: number) {
    if (!session || !reference.trim()) return;
    payment.mutate({ reservationId: id, data: { initData: session, reference: reference.trim() } }, {
      onSuccess: () => {
        setReferenceFor(null);
        setReference('');
        setNotice('Reference received. It is now waiting for payment review.');
        refreshPlayer();
      },
    });
  }

  function reviewReservation(item: Reservation, approved: boolean) {
    if (!session) return;
    review.mutate({ reservationId: item.id, data: { initData: session, approved } }, {
      onSuccess: () => refreshAdmin(),
    });
  }

  function announceDraw() {
    const parsed = Number(winningNumber);
    if (!session || !Number.isInteger(parsed) || parsed < 1 || parsed > 100) return;
    announce.mutate({ data: { initData: session, game: adminGame === 'number' ? AnnounceDrawInputGame.number : AnnounceDrawInputGame.group, winningNumber: parsed } }, {
      onSuccess: () => {
        setWinningNumber('');
        setNotice('Winning number announced.');
        refreshAdmin();
      },
    });
  }

  const handleRefresh = () => {
    if (isAdminPath) refreshAdmin();
    else refreshPlayer();
    client.invalidateQueries();
  };

  if (!session) {
    return <MissingTelegram />;
  }

  return (
    <div className="lottery-shell grain min-h-[100dvh] text-foreground">
      <header className="relative z-10 border-b border-border/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <Link href="/" className="group flex items-center gap-3" data-testid="link-home">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
              <Ticket size={20} strokeWidth={1.8} />
            </span>
            <span>
              <span className="block font-extrabold tracking-[-.04em]">Telegram Lottery</span>
              <span className="mono-face text-[9px] uppercase tracking-[.2em] text-muted-foreground">Addis Ababa · Draw room</span>
            </span>
          </Link>
          <div className="flex items-center gap-3">
            {isAdminPath ? (
              <Link href="/" className="rounded-full border border-border px-4 py-2 text-xs font-bold hover:bg-secondary" data-testid="link-player-view">{t(language, 'playerView')}</Link>
            ) : (
              <Link href="/admin" className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-xs font-bold hover:bg-secondary" data-testid="link-admin-view"><LockKeyhole size={13} /> {t(language, 'admin')}</Link>
            )}
            <div className="flex rounded-full border border-border p-0.5" aria-label="Language">
              {(['en', 'am'] as AppLanguage[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  disabled={saveLanguage.isPending}
                  aria-pressed={language === option}
                  onClick={() => updateLanguage(option)}
                  className={`rounded-full px-2.5 py-1.5 text-[10px] font-extrabold ${language === option ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {option === 'en' ? 'EN' : 'አማ'}
                </button>
              ))}
            </div>
            <div className="hidden h-9 items-center gap-2 border-l border-border pl-4 sm:flex">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent/70 text-xs font-extrabold text-primary">{(telegramUser?.first_name || 'T').slice(0, 1).toUpperCase()}</span>
              <span className="max-w-28 truncate text-xs font-semibold" data-testid="text-telegram-user">{telegramUser?.first_name || t(language, 'telegramPlayer')}</span>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 pb-16 pt-7 sm:px-8 sm:pt-10">
        {isAdminPath ? (
          <AdminDashboard
            state={adminState}
            loading={admin.isPending}
            error={admin.error}
            refresh={refreshAdmin}
            game={adminGame}
            setGame={setAdminGame}
            winningNumber={winningNumber}
            setWinningNumber={setWinningNumber}
            announceDraw={announceDraw}
            announcePending={announce.isPending}
            reviewReservation={reviewReservation}
            reviewing={review.isPending}
            currentDraws={adminState?.draws}
            onRetry={handleRefresh}
          />
        ) : (
          <PlayerDashboard
            state={state}
            loading={lottery.isPending}
            error={lottery.error}
            mode={mode}
            setMode={(game) => { setMode(game); setSelected(null); }}
            selected={selected}
            setSelected={setSelected}
            unavailable={unavailable}
            availability={state?.availability}
            reserveChoice={reserveChoice}
            reservePending={reserve.isPending}
            activeReservations={activeReservations}
            referenceFor={referenceFor}
            setReferenceFor={setReferenceFor}
            reference={reference}
            setReference={setReference}
            submitReference={submitReference}
            paymentPending={payment.isPending}
            notice={notice}
            now={now}
            onRetry={handleRefresh}
            errorMessage={errorText}
            userName={telegramUser?.first_name || state?.player.firstName || 'Player'}
            health={health.data?.status}
            language={language}
            cancelHold={cancelHold}
            cancelPending={cancel.isPending}
          />
        )}
        {isAdminPath && errorText && <div role="alert" className="mx-auto mt-4 max-w-4xl rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{errorText}</div>}
      </main>

      <footer className="mx-auto flex max-w-6xl items-center justify-between border-t border-border/70 px-5 py-6 text-[10px] uppercase tracking-[.16em] text-muted-foreground sm:px-8">
        <span>Play with care · 18+</span>
        <span className="inline-flex items-center gap-2"><span className={`h-1.5 w-1.5 rounded-full ${health.data?.status === 'ok' ? 'bg-emerald-600' : 'bg-accent'}`} /> Secure Telegram session</span>
      </footer>
    </div>
  );
}

function MissingTelegram() {
  return (
    <div className="lottery-shell grain flex min-h-[100dvh] items-center justify-center px-5">
      <div className="rise-in w-full max-w-lg rounded-[2rem] border border-border bg-card p-7 shadow-[0_20px_70px_rgba(30,53,47,.08)] sm:p-10">
        <div className="mb-9 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground"><Ticket size={22} /></span>
          <div><div className="font-extrabold tracking-tight">Telegram Lottery</div><div className="mono-face text-[9px] uppercase tracking-[.2em] text-muted-foreground">Official Mini App</div></div>
        </div>
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-accent/25 text-primary"><ExternalLink size={23} /></div>
        <p className="mono-face mb-2 text-[10px] uppercase tracking-[.2em] text-muted-foreground">Telegram session required</p>
        <h1 className="display-face text-4xl leading-tight tracking-[-.04em] sm:text-5xl">Your ticket starts inside Telegram.</h1>
        <p className="mt-5 max-w-sm text-sm leading-6 text-muted-foreground">Open this page from the Telegram bot’s Mini App button. Your signed Telegram session is required to reserve a number, submit a payment reference, or access the admin desk.</p>
        <div className="mt-8 flex items-start gap-3 rounded-2xl border border-border bg-background/70 p-4">
          <CircleHelp size={17} className="mt-0.5 shrink-0 text-primary" />
          <p className="text-xs leading-5 text-muted-foreground">This browser preview has no Telegram Web App identity. No account or password sign-in is available here.</p>
        </div>
      </div>
    </div>
  );
}

type PlayerDashboardProps = {
  state?: ReturnType<typeof useGetLotteryState>['data'];
  loading: boolean;
  error: Error | null;
  mode: Game;
  setMode: (game: Game) => void;
  selected: number | null;
  setSelected: (number: number) => void;
  unavailable?: { number: number[]; group: number[] };
  availability?: {
    number: Array<{ choice: number; status: ChoiceStatus }>;
    group: Array<{ choice: number; status: ChoiceStatus }>;
  };
  reserveChoice: () => void;
  reservePending: boolean;
  activeReservations: Reservation[];
  referenceFor: number | null;
  setReferenceFor: (id: number | null) => void;
  reference: string;
  setReference: (value: string) => void;
  submitReference: (id: number) => void;
  paymentPending: boolean;
  notice: string;
  now: number;
  onRetry: () => void;
  errorMessage: string;
  userName: string;
  health?: string;
  language: AppLanguage;
  cancelHold: (id: number) => void;
  cancelPending: boolean;
};

function PlayerDashboard(props: PlayerDashboardProps) {
  const {
    state, loading, error, mode, setMode, selected, setSelected, unavailable, availability,
    reserveChoice, reservePending, activeReservations, referenceFor, setReferenceFor,
    reference, setReference, submitReference, paymentPending, notice, now, onRetry,
    errorMessage, userName, language, cancelHold, cancelPending,
  } = props;
  const { toast } = useToast();
  const blocked = mode === 'number' ? unavailable?.number ?? [] : unavailable?.group ?? [];
  const availabilityByChoice = new Map(
    (availability?.[mode] ?? []).map(({ choice, status }) => [choice, status]),
  );
  const statusFor = (choice: number): ChoiceStatus | 'available' =>
    availabilityByChoice.get(choice) ??
    (blocked.includes(choice) ? 'paid' : 'available');
  const isUnavailable = (choice: number) => statusFor(choice) !== 'available';
  const choices = mode === 'number' ? Array.from({ length: 100 }, (_, i) => i + 1) : Array.from({ length: 10 }, (_, i) => i * 10 + 1);
  const choose = (choice: number) => {
    if (isUnavailable(choice)) {
      toast({
        title: t(language, 'choiceTakenTitle'),
        description: t(language, 'choiceTaken'),
        variant: 'destructive',
      });
      return;
    }
    setSelected(choice);
  };

  if (loading && !state) return <PlayerSkeleton />;
  if (error && !state) return <ErrorPanel title={language === 'am' ? 'የሎተሪውን ሁኔታ ማግኘት አልተቻለም' : 'We couldn’t reach the draw room'} detail={error.message} onRetry={onRetry} />;

  const openDraw = state?.draws.find((d) => d.game === mode && d.status === 'open');
  const drawNumber = state?.draws.find((d) => d.game === 'number');
  const drawGroup = state?.draws.find((d) => d.game === 'group');

  return (
    <div className="rise-in">
      <div className="mb-8 grid gap-7 md:grid-cols-[1fr_265px] md:items-end">
        <div>
          <div className="mono-face mb-3 flex items-center gap-2 text-[10px] uppercase tracking-[.2em] text-muted-foreground"><span className="h-px w-7 bg-accent" /> {t(language, 'eyebrow')}</div>
          <h1 className="display-face max-w-2xl whitespace-pre-line text-[2.75rem] leading-[1.04] tracking-[-.045em] sm:text-6xl">{t(language, 'headline')}</h1>
          <p className="mt-4 max-w-xl text-sm leading-6 text-muted-foreground">{t(language, 'greeting', { name: userName })}</p>
        </div>
        <div className="relative overflow-hidden rounded-3xl bg-primary px-5 py-5 text-primary-foreground shadow-sm">
          <div className="absolute -right-4 -top-8 h-32 w-32 rounded-full border border-white/10" />
          <div className="absolute -right-1 -top-1 h-20 w-20 rounded-full border border-white/10" />
          <div className="relative mono-face text-[9px] uppercase tracking-[.2em] text-white/65">{t(language, 'ticket')}</div>
          <div className="relative mt-1 flex items-baseline gap-2"><span className="display-face text-4xl">{state ? money(state.ticketPriceBirr) : '—'}</span><span className="mono-face text-xs">ETB</span></div>
          <div className="relative mt-2 text-[11px] text-white/65">{t(language, 'priceSet')}</div>
        </div>
      </div>

      {notice && <div className="mb-5 flex items-start gap-2 rounded-xl border border-emerald-700/20 bg-emerald-700/[.07] px-4 py-3 text-sm text-emerald-900"><BadgeCheck size={17} className="mt-0.5 shrink-0" />{notice}</div>}
      {errorMessage && <div role="alert" className="mb-5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{errorMessage}</div>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,.8fr)]">
        <section className="overflow-hidden rounded-[1.7rem] border border-border bg-card shadow-[0_8px_32px_rgba(30,53,47,.035)]">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-5 py-5 sm:px-7">
            <div><div className="mono-face text-[9px] uppercase tracking-[.2em] text-muted-foreground">{t(language, 'choosePlay')}</div><h2 className="mt-1 text-lg font-extrabold tracking-[-.03em]">{t(language, 'pickNumber')}</h2></div>
            <div className="flex rounded-full bg-secondary p-1" role="tablist" aria-label={t(language, 'gameType')}>
              {(['number', 'group'] as Game[]).map((game) => <button key={game} role="tab" aria-selected={mode === game} onClick={() => setMode(game)} data-testid={`tab-game-${game}`} className={`rounded-full px-4 py-2 text-[11px] font-bold transition-colors ${mode === game ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{game === 'number' ? t(language, 'singleNumber') : t(language, 'group10')}</button>)}
            </div>
          </div>
          <div className="px-5 pb-5 pt-4 sm:px-7">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs text-muted-foreground">{mode === 'number' ? t(language, 'chooseNumberHelp') : t(language, 'chooseGroupHelp')}</p>
              <span className="mono-face hidden text-[9px] uppercase tracking-[.14em] text-muted-foreground sm:inline">{blocked.length} {t(language, 'unavailable')}</span>
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-semibold" aria-label={t(language, 'choiceLegend')}>
              <span className="inline-flex items-center gap-1.5 text-emerald-800"><Check size={12} /> {t(language, 'available')}</span>
              <span className="inline-flex items-center gap-1.5 text-blue-700"><Clock3 size={12} /> {t(language, 'choiceHeldPending')}</span>
              <span className="inline-flex items-center gap-1.5 text-red-700"><X size={12} /> {t(language, 'choicePaid')}</span>
            </div>
            {mode === 'number' ? (
              <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                {choices.map((num) => {
                  const status = statusFor(num);
                  const statusLabel =
                    status === 'paid'
                      ? t(language, 'choicePaid')
                      : status === 'available'
                        ? t(language, 'available')
                        : t(language, 'choiceHeldPending');
                  return (
                    <button
                      key={num}
                      onClick={() => choose(num)}
                      data-testid={`choice-number-${num}`}
                      aria-label={`${t(language, 'singleNumber')} ${num}, ${statusLabel}`}
                      aria-disabled={status !== 'available'}
                      aria-pressed={selected === num}
                      className={`inline-flex aspect-square flex-col items-center justify-center gap-0.5 rounded-xl border text-sm font-bold transition-all duration-150 ${selected === num ? 'border-primary bg-primary text-primary-foreground shadow-[0_5px_14px_rgba(28,65,56,.2)]' : status === 'paid' ? 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100' : status === 'available' ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:-translate-y-0.5 hover:bg-emerald-100' : 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100'}`}
                    >
                      {status === 'paid' ? <X size={11} strokeWidth={2.5} /> : status === 'available' ? <Check size={11} strokeWidth={2.5} /> : <Clock3 size={11} strokeWidth={2.5} />}
                      <span>{num}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {choices.map((start) => {
                  const status = statusFor(start);
                  const statusLabel =
                    status === 'paid'
                      ? t(language, 'choicePaid')
                      : status === 'available'
                        ? t(language, 'available')
                        : t(language, 'choiceHeldPending');
                  return (
                    <button
                      key={start}
                      onClick={() => choose(start)}
                      data-testid={`choice-group-${start}`}
                      aria-label={`${start}–${start + 9}, ${statusLabel}`}
                      aria-disabled={status !== 'available'}
                      aria-pressed={selected === start}
                      className={`flex min-h-[74px] flex-col items-start justify-center rounded-xl border px-3 transition-all ${selected === start ? 'border-primary bg-primary text-primary-foreground' : status === 'paid' ? 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100' : status === 'available' ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:border-emerald-500 hover:bg-emerald-100' : 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100'}`}
                    >
                      <span className="mono-face flex items-center gap-1 text-[9px] uppercase tracking-[.15em] opacity-75">
                        {status === 'paid' ? <X size={11} /> : status === 'available' ? <Check size={11} /> : <Clock3 size={11} />}
                        {t(language, 'group10')} {String((start - 1) / 10 + 1).padStart(2, '0')}
                      </span>
                      <span className="mt-1 text-base font-extrabold">{start}–{start + 9}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="mt-5 flex flex-col justify-between gap-4 border-t border-border pt-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 size={14} /><span>{t(language, 'holdTime')}</span></div>
              <button onClick={reserveChoice} disabled={selected === null || reservePending || !openDraw} data-testid="button-reserve-choice" className="inline-flex items-center justify-center gap-2 rounded-full bg-accent px-6 py-3 text-xs font-extrabold text-primary transition-transform hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50">
                {reservePending ? <LoaderCircle className="animate-spin" size={15} /> : <Ticket size={15} />}
                {reservePending ? t(language, 'holding') : selected === null ? t(language, 'selectChoice') : `${t(language, 'reserve')} ${mode === 'number' ? selected : `${selected}–${selected + 9}`}`}
                {!reservePending && selected !== null && <ArrowRight size={15} />}
              </button>
            </div>
            {!openDraw && state && <p className="mt-3 text-right text-[11px] text-muted-foreground">{t(language, 'drawClosed')}</p>}
          </div>
        </section>

        <aside className="space-y-5">
          <section className="rounded-[1.7rem] border border-border bg-card p-5 shadow-[0_8px_32px_rgba(30,53,47,.035)] sm:p-6">
            <div className="flex items-center justify-between">
              <div><div className="mono-face text-[9px] uppercase tracking-[.2em] text-muted-foreground">{t(language, 'latestDraw')}</div><h2 className="mt-1 text-lg font-extrabold tracking-[-.03em]">{t(language, 'drawStatus')}</h2></div>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/25 text-primary"><Trophy size={17} /></span>
            </div>
            <div className="mt-5 space-y-3">
              <DrawTile draw={drawNumber} label={t(language, 'singleLabel')} language={language} />
              <DrawTile draw={drawGroup} label={t(language, 'groupLabel')} language={language} />
            </div>
          </section>
          <PaymentGuide instructions={state?.paymentInstructions} price={state?.ticketPriceBirr} language={language} />
        </aside>
      </div>

      <section className="mt-8">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div><div className="mono-face text-[9px] uppercase tracking-[.2em] text-muted-foreground">{t(language, 'yourActivity')}</div><h2 className="mt-1 text-xl font-extrabold tracking-[-.03em]">{t(language, 'reservationsPayment')}</h2></div>
          <button onClick={onRetry} className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-[11px] font-bold text-muted-foreground hover:bg-secondary hover:text-foreground" data-testid="button-refresh-reservations"><RefreshCw size={13} /> {t(language, 'refresh')}</button>
        </div>
        {!activeReservations.length ? (
          <div className="flex flex-col items-center rounded-[1.7rem] border border-dashed border-border bg-card/55 px-5 py-10 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-primary"><Ticket size={20} /></span>
            <h3 className="mt-4 font-bold">{t(language, 'noReservations')}</h3><p className="mt-1 max-w-xs text-xs leading-5 text-muted-foreground">{t(language, 'noReservationsHelp')}</p>
          </div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {activeReservations.map((item) => (
              <article key={item.id} className="rounded-2xl border border-border bg-card p-4 sm:p-5" data-testid={`card-reservation-${item.id}`}>
                <div className="flex items-start justify-between gap-3">
                   <div><div className="mono-face text-[9px] uppercase tracking-[.17em] text-muted-foreground">{t(language, 'reservation')} #{item.id} · {item.game === 'number' ? t(language, 'singleLabel') : t(language, 'groupLabel')}</div><div className="mt-1 text-xl font-extrabold">{item.game === 'number' ? item.choice : `${item.choice}–${item.choice + 9}`}</div></div>
                   <StatusPill status={item.status} language={language} />
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                   <div className="flex items-center gap-2 text-xs text-muted-foreground"><CalendarClock size={14} /> {item.status === 'held' ? t(language, 'holdEnds') : item.status === 'pending' ? t(language, 'awaitingReview') : t(language, 'confirmed')}</div>
                  {item.status === 'held' && <span className="mono-face text-sm font-medium text-primary" data-testid={`text-countdown-${item.id}`}>{remainingTime(item.heldUntil)}</span>}
                </div>
                {item.status === 'held' && (
                  referenceFor === item.id ? (
                    <div className="mt-4 rounded-xl bg-secondary/65 p-3">
                       <label htmlFor={`reference-${item.id}`} className="mb-2 block text-[11px] font-bold">{t(language, 'transactionReference')}</label>
                      <div className="flex gap-2">
                         <input id={`reference-${item.id}`} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} placeholder={t(language, 'referencePlaceholder')} data-testid={`input-reference-${item.id}`} className="min-w-0 flex-1 rounded-lg border border-input bg-card px-3 py-2 text-xs outline-none focus:border-primary" />
                         <button onClick={() => submitReference(item.id)} disabled={!reference.trim() || paymentPending || new Date(item.heldUntil).getTime() <= now} data-testid={`button-submit-reference-${item.id}`} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50">{paymentPending ? t(language, 'sending') : t(language, 'submit')}</button>
                      </div>
                       <button onClick={() => setReferenceFor(null)} className="mt-2 text-[10px] font-semibold text-muted-foreground underline">{t(language, 'closeForm')}</button>
                    </div>
                  ) : (
                     <button onClick={() => setReferenceFor(item.id)} disabled={new Date(item.heldUntil).getTime() <= now} data-testid={`button-payment-${item.id}`} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/[.05] py-3 text-xs font-bold text-primary hover:bg-primary/[.09] disabled:opacity-50"><WalletCards size={15} /> {t(language, 'payAndSubmit', { price: state?.ticketPriceBirr ? money(state.ticketPriceBirr) : '' })} <ArrowRight size={14} /></button>
                  )
                )}
                {item.status === 'held' && new Date(item.heldUntil).getTime() > now && <button onClick={() => cancelHold(item.id)} disabled={cancelPending} data-testid={`button-cancel-hold-${item.id}`} className="mt-3 w-full rounded-xl border border-destructive/30 px-4 py-2.5 text-xs font-bold text-destructive hover:bg-destructive/5 disabled:opacity-50">{cancelPending ? t(language, 'cancelling') : t(language, 'cancelHold')}</button>}
                {item.transactionReference && <p className="mt-3 rounded-lg bg-secondary/70 px-3 py-2 text-[11px] text-muted-foreground">{t(language, 'referenceReceived')} <span className="mono-face font-medium text-foreground">{item.transactionReference}</span></p>}
                {item.status === 'held' && new Date(item.heldUntil).getTime() <= now && <p className="mt-3 text-xs text-destructive">{t(language, 'holdExpired')}</p>}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function DrawTile({ draw, label, language }: { draw?: Draw; label: string; language: AppLanguage }) {
  return (
    <div className="flex items-center justify-between rounded-xl bg-secondary/65 px-4 py-3" data-testid={draw ? `draw-status-${draw.game}` : undefined}>
      <div>
        <div className="text-xs font-bold">{label}</div>
        {draw && <div className="mt-1 text-[10px] font-semibold text-primary">{t(language, 'roundNumber', { round: draw.roundNumber })}</div>}
        <div className="mt-1 text-[10px] text-muted-foreground">{draw?.status === 'announced' && draw.announcedAt ? formatDrawDate(draw.announcedAt, language) : t(language, 'resultsNotAnnounced')}</div>
      </div>
      {draw?.status === 'announced' ? <span className="mono-face flex h-9 min-w-9 items-center justify-center rounded-full bg-accent text-sm font-medium text-primary">{draw.winningNumber ?? '—'}</span> : <span className="rounded-full border border-border bg-card px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.1em] text-muted-foreground">{draw?.status === 'open' ? t(language, 'open') : t(language, 'pending')}</span>}
    </div>
  );
}

function PaymentGuide({ instructions, price, language }: { instructions?: string; price?: number; language: AppLanguage }) {
  return (
    <section className="rounded-[1.7rem] bg-[#e9e1d0] p-5 text-[#253e36] sm:p-6">
      <div className="flex items-start justify-between">
        <div><div className="mono-face text-[9px] uppercase tracking-[.2em] text-[#61766d]">{t(language, 'beforeCountdown')}</div><h2 className="mt-1 text-lg font-extrabold tracking-[-.03em]">{t(language, 'howToPay')}</h2></div>
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#d7c8a9]"><WalletCards size={17} /></span>
      </div>
      <div className="mt-4 rounded-xl border border-[#cfc4ac] bg-[#f2ecdf] p-4">
        <div className="mb-2 flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.13em]"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[9px] text-primary-foreground">1</span> {price ? t(language, 'ticketPrice', { price: money(price) }) : t(language, 'ticketPriceFallback')}</div>
        <p className="whitespace-pre-line text-xs leading-5 text-[#526960]">{instructions || t(language, 'instructionsFallback')}</p>
      </div>
      <div className="mt-3 rounded-xl border border-[#cfc4ac] bg-[#f2ecdf] px-4 py-3 text-[11px] font-semibold leading-5 text-[#253e36]">
        <div>{t(language, 'numberPrize')}</div>
        <div>{t(language, 'groupPrize')}</div>
      </div>
      <div className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-[#61766d]"><CircleAlert size={14} className="mt-0.5 shrink-0" /> {t(language, 'sendReference')}</div>
      <div className="mt-4 flex gap-3 border-t border-[#cfc4ac] pt-4 text-[10px] text-[#61766d]"><ShieldCheck size={15} className="shrink-0" /> {t(language, 'verifyPayment')}</div>
    </section>
  );
}

function StatusPill({ status, language = 'en' }: { status: Reservation['status']; language?: AppLanguage }) {
  const style = status === 'held' ? 'bg-accent/30 text-primary' : status === 'pending' ? 'bg-[#dce8e2] text-[#315f4d]' : status === 'paid' || status === 'won' ? 'bg-emerald-100 text-emerald-800' : status === 'rejected' || status === 'expired' ? 'bg-red-100 text-red-800' : 'bg-secondary text-muted-foreground';
  const label = {
    held: t(language, 'statusHeld'),
    pending: t(language, 'statusPending'),
    paid: t(language, 'statusPaid'),
    rejected: t(language, 'statusRejected'),
    expired: t(language, 'statusExpired'),
    cancelled: t(language, 'statusCancelled'),
    won: t(language, 'statusWon'),
    lost: t(language, 'statusLost'),
  }[status];
  return <span className={`rounded-full px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[.12em] ${style}`}>{label}</span>;
}

function PlayerSkeleton() {
  return <div className="animate-pulse space-y-6"><div className="h-44 rounded-3xl bg-secondary" /><div className="grid gap-6 lg:grid-cols-[1.5fr_.8fr]"><div className="h-[470px] rounded-3xl bg-card" /><div className="space-y-5"><div className="h-48 rounded-3xl bg-card" /><div className="h-52 rounded-3xl bg-accent/30" /></div></div></div>;
}

function ErrorPanel({ title, detail, onRetry }: { title: string; detail: string; onRetry: () => void }) {
  return <div className="mx-auto max-w-xl rounded-[1.7rem] border border-destructive/20 bg-card p-8 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive"><CircleAlert size={22} /></span><h2 className="mt-4 text-xl font-extrabold">{title}</h2><p className="mt-2 text-sm text-muted-foreground">{detail}</p><button onClick={onRetry} className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-xs font-bold text-primary-foreground"><RefreshCw size={14} /> Try again</button></div>;
}

type AdminDashboardProps = {
  state?: ReturnType<typeof useGetAdminState>['data'];
  loading: boolean;
  error: Error | null;
  refresh: () => void;
  game: Game;
  setGame: (game: Game) => void;
  winningNumber: string;
  setWinningNumber: (value: string) => void;
  announceDraw: () => void;
  announcePending: boolean;
  reviewReservation: (item: Reservation, approved: boolean) => void;
  reviewing: boolean;
  currentDraws?: Draw[];
  onRetry: () => void;
};

function AdminDashboard(props: AdminDashboardProps) {
  const { state, loading, error, refresh, game, setGame, winningNumber, setWinningNumber, announceDraw, announcePending, reviewReservation, reviewing, onRetry } = props;
  if (loading && !state) return <div className="animate-pulse space-y-6"><div className="h-44 rounded-3xl bg-secondary" /><div className="grid gap-4 md:grid-cols-3"><div className="h-28 rounded-2xl bg-card" /><div className="h-28 rounded-2xl bg-card" /><div className="h-28 rounded-2xl bg-card" /></div><div className="h-80 rounded-3xl bg-card" /></div>;
  if (error && !state) {
    const denied = /401|403|unauthor|forbidden/i.test(error.message);
    return <div className="mx-auto max-w-xl rounded-[1.7rem] border border-border bg-card p-8 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-primary"><LockKeyhole size={22} /></span><p className="mono-face mt-5 text-[9px] uppercase tracking-[.2em] text-muted-foreground">Administrator access</p><h1 className="display-face mt-2 text-3xl">{denied ? 'This desk is for administrators.' : 'The admin desk is unavailable.'}</h1><p className="mt-3 text-sm leading-6 text-muted-foreground">{denied ? 'The server did not authorize this signed Telegram identity as an administrator. Access is controlled by the API.' : error.message}</p><button onClick={onRetry} className="mt-6 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-xs font-bold text-primary-foreground"><RefreshCw size={14} /> Check access again</button><Link href="/" className="ml-3 inline-flex items-center rounded-full border border-border px-5 py-3 text-xs font-bold">Player view</Link></div>;
  }
  const pending = state?.pendingReservations ?? [];
  const openDraws = state?.draws.filter((draw) => draw.status === 'open') ?? [];
  const announced = state?.draws.filter((draw) => draw.status === 'announced') ?? [];
  const currentGameRound = openDraws.find((draw) => draw.game === game);
  const hasOpen = Boolean(currentGameRound);
  const announceDisabled = !hasOpen || !winningNumber || Number(winningNumber) < 1 || Number(winningNumber) > 100 || announcePending;
  return (
    <div className="rise-in">
      <div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div><div className="mono-face mb-3 flex items-center gap-2 text-[10px] uppercase tracking-[.2em] text-muted-foreground"><span className="h-px w-7 bg-accent" /> Draw operations</div><h1 className="display-face text-5xl tracking-[-.05em] sm:text-6xl">Admin desk<span className="text-accent">.</span></h1><p className="mt-3 text-sm text-muted-foreground">Review payment references and close the draw with a winning number.</p></div>
        <button onClick={refresh} data-testid="button-admin-refresh" className="inline-flex items-center gap-2 self-start rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold hover:bg-secondary sm:self-auto"><RefreshCw size={14} /> Refresh data</button>
      </div>

      <div className="mb-7 grid gap-3 sm:grid-cols-3">
        <Metric label="Players" value={state?.counts.players ?? 0} suffix="registered" />
        <Metric label="Active reservations" value={state?.counts.activeReservations ?? 0} suffix="current holds" />
        <Metric label="Payment review" value={state?.counts.pendingReviews ?? 0} suffix="awaiting decision" highlight />
      </div>

      <section className="mb-7 rounded-[1.7rem] border border-border bg-card p-5 shadow-[0_8px_32px_rgba(30,53,47,.035)] sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><div className="mono-face text-[9px] uppercase tracking-[.2em] text-muted-foreground">Close a draw</div><h2 className="mt-1 text-xl font-extrabold tracking-[-.03em]">Announce winning number</h2><p className="mt-1 text-xs text-muted-foreground">{currentGameRound ? `Current round #${currentGameRound.roundNumber}. It opens automatically after the previous result.` : 'Only an open draw can receive a result.'}</p></div>
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-accent/25 text-primary"><Trophy size={18} /></span>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_1.25fr_auto] sm:items-end">
          <label className="block text-[10px] font-bold uppercase tracking-[.12em] text-muted-foreground">Game
            <div className="relative mt-2"><select value={game} onChange={(e) => setGame(e.target.value as Game)} data-testid="select-announcement-game" className="w-full appearance-none rounded-xl border border-input bg-background px-4 py-3 text-sm font-bold text-foreground outline-none focus:border-primary"><option value="number">Single number</option><option value="group">10-number group</option></select><ChevronDown size={15} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground" /></div>
          </label>
          <label className="block text-[10px] font-bold uppercase tracking-[.12em] text-muted-foreground">Winning number
            <input type="number" min="1" max="100" value={winningNumber} onChange={(e) => setWinningNumber(e.target.value)} placeholder="1 to 100" data-testid="input-winning-number" className="mt-2 w-full rounded-xl border border-input bg-background px-4 py-3 text-sm font-bold outline-none focus:border-primary" />
          </label>
          <button onClick={announceDraw} disabled={announceDisabled} data-testid="button-announce-result" className="inline-flex h-[46px] items-center justify-center gap-2 rounded-xl bg-primary px-5 text-xs font-extrabold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40">{announcePending ? <LoaderCircle size={15} className="animate-spin" /> : <Trophy size={15} />} Announce result</button>
        </div>
        {!hasOpen && <p className="mt-3 text-[11px] text-muted-foreground">No open {gameNames[game].toLowerCase()} draw is currently available to announce.</p>}
        {!!announced.length && <div className="mt-5 flex flex-wrap gap-2">{announced.slice(0, 4).map((draw) => <span key={draw.id} className="rounded-full bg-secondary px-3 py-1.5 text-[10px] font-semibold text-muted-foreground">{gameNames[draw.game]} · Round #{draw.roundNumber} · {draw.announcedAt ? formatDrawDate(draw.announcedAt, 'en') : ''} · <strong className="mono-face text-foreground">{draw.winningNumber}</strong></span>)}</div>}
      </section>

      <section className="rounded-[1.7rem] border border-border bg-card shadow-[0_8px_32px_rgba(30,53,47,.035)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-5 sm:px-7">
          <div><div className="mono-face text-[9px] uppercase tracking-[.2em] text-muted-foreground">Action required</div><h2 className="mt-1 text-xl font-extrabold tracking-[-.03em]">Payment references</h2></div>
          <span className="rounded-full bg-accent/30 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.1em] text-primary">{pending.length} pending</span>
        </div>
        {!pending.length ? (
          <div className="flex flex-col items-center px-5 py-12 text-center"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-primary"><Check size={21} /></span><h3 className="mt-4 font-bold">All caught up</h3><p className="mt-1 text-xs text-muted-foreground">New submitted payment references will appear here for review.</p></div>
        ) : (
          <div className="divide-y divide-border">
            {pending.map((item) => <article key={item.id} className="grid gap-4 px-5 py-5 sm:grid-cols-[1fr_auto] sm:items-center sm:px-7" data-testid={`row-review-${item.id}`}>
              <div>
                <div className="flex flex-wrap items-center gap-2"><span className="mono-face text-[10px] text-muted-foreground">#{item.id}</span><span className="text-sm font-extrabold">{item.playerName || 'Telegram player'}</span><StatusPill status={item.status} /></div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground"><span>{gameNames[item.game]} · <strong className="text-foreground">{item.game === 'number' ? item.choice : `${item.choice}–${item.choice + 9}`}</strong></span><span>Created {new Date(item.createdAt).toLocaleString()}</span></div>
                <div className="mono-face mt-3 inline-flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-xs text-foreground"><span className="text-[9px] uppercase tracking-[.12em] text-muted-foreground">Reference</span>{item.transactionReference || 'Not provided'}</div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => reviewReservation(item, false)} disabled={reviewing} data-testid={`button-reject-${item.id}`} className="inline-flex items-center gap-2 rounded-xl border border-destructive/30 px-4 py-2.5 text-xs font-bold text-destructive hover:bg-destructive/5 disabled:opacity-50"><X size={14} /> Reject</button>
                <button onClick={() => reviewReservation(item, true)} disabled={reviewing} data-testid={`button-approve-${item.id}`} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50"><Check size={14} /> Approve</button>
              </div>
            </article>)}
          </div>
        )}
      </section>
      <div className="mt-5 flex items-center gap-2 text-[10px] text-muted-foreground"><ShieldCheck size={13} /> Admin actions are verified by the API using your signed Telegram identity.</div>
    </div>
  );
}

function Metric({ label, value, suffix, highlight }: { label: string; value: number; suffix: string; highlight?: boolean }) {
  return <div className={`rounded-2xl border border-border p-5 ${highlight ? 'bg-primary text-primary-foreground' : 'bg-card'}`}><div className={`mono-face text-[9px] uppercase tracking-[.18em] ${highlight ? 'text-white/65' : 'text-muted-foreground'}`}>{label}</div><div className="mt-2 flex items-end justify-between"><span className="display-face text-4xl leading-none">{value}</span><span className={`text-[10px] ${highlight ? 'text-white/65' : 'text-muted-foreground'}`}>{suffix}</span></div></div>;
}

function Router() {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}><Switch><Route path="/" component={AppFrame} /><Route path="/admin" component={AppFrame} /><Route component={NotFound} /></Switch></ErrorBoundary>;
}

function App() {
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><Router /></WouterRouter><Toaster /></TooltipProvider></QueryClientProvider>;
}

export default App;
