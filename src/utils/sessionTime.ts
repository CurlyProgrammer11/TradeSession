import { differenceInSeconds } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

/**
 * TradeSession session timing utilities.
 *
 * Notes:
 * - Schedules are approximate regional Forex watch windows (not official exchange hours
 *   and not universal broker trading hours).
 * - Session calculations use IANA time zones and real Date instants (UTC timestamps).
 * - Display formatting is converted to Asia/Manila for the Philippine dashboard.
 */

export type SessionName = 'Sydney' | 'Tokyo' | 'London' | 'New York';

export type SessionStatus = 'Active' | 'Upcoming' | 'Closed';

/** ISO weekday number: 1 = Monday ... 7 = Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type DateInput = Date | string | number;

export interface SessionSchedule {
  name: SessionName;
  /** IANA timezone identifier for the session's local market region. */
  timezone: string;
  /** Local opening hour (0-23) in the session timezone. */
  openHour: number;
  /** Local opening minute (0-59) in the session timezone. */
  openMinute: number;
  /** Local closing hour (0-23) in the session timezone. */
  closeHour: number;
  /** Local closing minute (0-59) in the session timezone. */
  closeMinute: number;
  /**
   * Local weekdays when the session can open (ISO: 1=Mon ... 7=Sun).
   * Default for this app: Monday-Friday.
   */
  tradingDays: readonly IsoWeekday[];
  /** Short human-readable schedule note. */
  note: string;
}

export interface SessionWindow {
  /** Actual UTC instant when this session window opens. */
  open: Date;
  /** Actual UTC instant when this session window closes. */
  close: Date;
  /** Local opening date in the session timezone (YYYY-MM-DD). */
  openLocalDate: string;
}

export interface ManilaSessionTimes {
  /** Opening time formatted in Asia/Manila for the relevant session window. */
  open: string;
  /** Closing time formatted in Asia/Manila for the relevant session window. */
  close: string;
  timeZone: 'Asia/Manila';
}

export interface SessionStatusSnapshot {
  session: SessionName;
  timezone: string;
  status: SessionStatus;
  /** True when the session is currently active. */
  isActive: boolean;
  /** The relevant window: current window if active, otherwise the next upcoming window. */
  window: SessionWindow;
  /** Next opening instant after the reference time (future open). */
  nextOpen: Date;
  /** Next closing instant after the reference time (current close if active, else next window close). */
  nextClose: Date;
  /** Seconds until the relevant event (close when active, next open when not active). */
  countdownSeconds: number;
  /** Relevant window open/close times displayed in Asia/Manila. */
  manilaTimes: ManilaSessionTimes;
}

export const DISPLAY_TIME_ZONE = 'Asia/Manila' as const;

const MANILA_TIME_FORMAT = 'h:mm a';

const WEEKDAYS_MON_FRI: readonly IsoWeekday[] = [1, 2, 3, 4, 5];

/**
 * Configurable session schedules.
 * Times are local to each session's IANA timezone (never Philippine local times).
 */
export const SESSION_SCHEDULES: Record<SessionName, SessionSchedule> = {
  Sydney: {
    name: 'Sydney',
    timezone: 'Australia/Sydney',
    openHour: 7,
    openMinute: 0,
    closeHour: 16,
    closeMinute: 0,
    tradingDays: WEEKDAYS_MON_FRI,
    note: 'Approximate Sydney Forex watch window (Mon-Fri, local time).',
  },
  Tokyo: {
    name: 'Tokyo',
    timezone: 'Asia/Tokyo',
    openHour: 9,
    openMinute: 0,
    closeHour: 18,
    closeMinute: 0,
    tradingDays: WEEKDAYS_MON_FRI,
    note: 'Approximate Tokyo Forex watch window (Mon-Fri, local time).',
  },
  London: {
    name: 'London',
    timezone: 'Europe/London',
    openHour: 8,
    openMinute: 0,
    closeHour: 17,
    closeMinute: 0,
    tradingDays: WEEKDAYS_MON_FRI,
    note: 'Approximate London Forex watch window (Mon-Fri, local time).',
  },
  'New York': {
    name: 'New York',
    timezone: 'America/New_York',
    openHour: 8,
    openMinute: 0,
    closeHour: 17,
    closeMinute: 0,
    tradingDays: WEEKDAYS_MON_FRI,
    note: 'Approximate New York Forex watch window (Mon-Fri, local time).',
  },
};

export const SESSION_NAMES: readonly SessionName[] = ['Sydney', 'Tokyo', 'London', 'New York'];

function toValidDate(input: DateInput): Date {
  const date = input instanceof Date ? new Date(input.getTime()) : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid date input provided to sessionTime utility.');
  }
  return date;
}

function isSessionName(value: string): value is SessionName {
  return Object.hasOwn(SESSION_SCHEDULES, value);
}

export function getSessionSchedule(sessionName: string): SessionSchedule {
  if (!isSessionName(sessionName)) {
    throw new Error(
      `Invalid session name "${sessionName}". Expected one of: ${SESSION_NAMES.join(', ')}.`,
    );
  }
  return SESSION_SCHEDULES[sessionName];
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function isTradingDay(isoWeekday: number, tradingDays: readonly IsoWeekday[]): boolean {
  return tradingDays.includes(isoWeekday as IsoWeekday);
}

function closesNextLocalDay(schedule: SessionSchedule): boolean {
  // Supports midnight-crossing schedules if changed later (e.g. 22:00 -> 06:00).
  if (schedule.closeHour < schedule.openHour) return true;
  if (schedule.closeHour > schedule.openHour) return false;
  return schedule.closeMinute <= schedule.openMinute;
}

function addUtcCalendarDays(localDateStr: string, days: number): string {
  // Calendar-day math in UTC to avoid system-local DST surprises.
  const [year, month, day] = localDateStr.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function isoWeekdayFromLocalDateStr(localDateStr: string): IsoWeekday {
  const [year, month, day] = localDateStr.split('-').map(Number);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun ... 6=Sat
  return (utcDay === 0 ? 7 : utcDay) as IsoWeekday;
}

function getLocalDateStr(date: Date, timeZone: string): string {
  // Read the calendar date in the target timezone (not the system timezone).
  return formatInTimeZone(date, timeZone, 'yyyy-MM-dd');
}

function getLocalIsoWeekday(date: Date, timeZone: string): IsoWeekday {
  return Number(formatInTimeZone(date, timeZone, 'i')) as IsoWeekday;
}

function zonedWallClockToDate(
  localDateStr: string,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  /**
   * Timezone-sensitive conversion:
   * Build a wall-clock datetime in the session's own timezone, then convert that
   * local wall-clock time to a real UTC instant with fromZonedTime().
   * This lets date-fns-tz resolve DST offsets for that timezone/date automatically.
   */
  const localDateTime = `${localDateStr}T${pad2(hour)}:${pad2(minute)}:00`;
  return fromZonedTime(localDateTime, timeZone);
}

function getWindowForOpeningDay(schedule: SessionSchedule, openLocalDate: string): SessionWindow {
  const open = zonedWallClockToDate(openLocalDate, schedule.openHour, schedule.openMinute, schedule.timezone);
  const closeLocalDate = closesNextLocalDay(schedule)
    ? addUtcCalendarDays(openLocalDate, 1)
    : openLocalDate;
  const close = zonedWallClockToDate(closeLocalDate, schedule.closeHour, schedule.closeMinute, schedule.timezone);

  return { open, close, openLocalDate };
}

function getActiveWindow(schedule: SessionSchedule, now: Date): SessionWindow | null {
  const localToday = getLocalDateStr(now, schedule.timezone);
  // Check today and yesterday so midnight-crossing windows are detected.
  const candidateOpenDates = [localToday, addUtcCalendarDays(localToday, -1)];

  for (const openLocalDate of candidateOpenDates) {
    const openingDayWeekday = isoWeekdayFromLocalDateStr(openLocalDate);
    if (!isTradingDay(openingDayWeekday, schedule.tradingDays)) continue;

    const window = getWindowForOpeningDay(schedule, openLocalDate);
    const isWithinWindow = now >= window.open && now < window.close;
    if (!isWithinWindow) continue;

    // Extra safety: never mark active on local Saturday/Sunday.
    const localWeekdayNow = getLocalIsoWeekday(now, schedule.timezone);
    if (!isTradingDay(localWeekdayNow, schedule.tradingDays)) return null;

    return window;
  }

  return null;
}

function getNextOpenWindow(schedule: SessionSchedule, now: Date): SessionWindow {
  const localToday = getLocalDateStr(now, schedule.timezone);

  // Search forward across calendar days (including weekends) until the next valid weekday opening.
  for (let dayOffset = 0; dayOffset < 14; dayOffset += 1) {
    const openLocalDate = addUtcCalendarDays(localToday, dayOffset);
    const openingDayWeekday = isoWeekdayFromLocalDateStr(openLocalDate);
    if (!isTradingDay(openingDayWeekday, schedule.tradingDays)) continue;

    const window = getWindowForOpeningDay(schedule, openLocalDate);
    if (window.open > now) {
      return window;
    }
  }

  throw new Error(`Unable to determine next opening window for session "${schedule.name}".`);
}

function getNextOpenAfterWindow(schedule: SessionSchedule, window: SessionWindow): SessionWindow {
  // Start searching from the day after the current window's opening day.
  for (let dayOffset = 1; dayOffset < 14; dayOffset += 1) {
    const openLocalDate = addUtcCalendarDays(window.openLocalDate, dayOffset);
    const openingDayWeekday = isoWeekdayFromLocalDateStr(openLocalDate);
    if (!isTradingDay(openingDayWeekday, schedule.tradingDays)) continue;

    return getWindowForOpeningDay(schedule, openLocalDate);
  }

  throw new Error(`Unable to determine following opening window for session "${schedule.name}".`);
}

function getStatusForSchedule(schedule: SessionSchedule, now: Date): SessionStatus {
  if (getActiveWindow(schedule, now)) return 'Active';

  const localToday = getLocalDateStr(now, schedule.timezone);
  const localWeekdayToday = isoWeekdayFromLocalDateStr(localToday);

  // "Upcoming" means the session will open later on the same local trading day.
  if (isTradingDay(localWeekdayToday, schedule.tradingDays)) {
    const todaysWindow = getWindowForOpeningDay(schedule, localToday);
    if (now < todaysWindow.open) {
      return 'Upcoming';
    }
  }

  return 'Closed';
}

export function formatManilaTime(date: Date | number): string {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) {
    throw new Error('Invalid date input provided to formatManilaTime.');
  }
  return formatInTimeZone(value, DISPLAY_TIME_ZONE, MANILA_TIME_FORMAT);
}

export function formatSessionTimesInManila(
  sessionName: SessionName,
  referenceDate: DateInput = new Date(),
): ManilaSessionTimes {
  const schedule = getSessionSchedule(sessionName);
  const now = toValidDate(referenceDate);
  const relevantWindow = getActiveWindow(schedule, now) ?? getNextOpenWindow(schedule, now);

  return {
    open: formatManilaTime(relevantWindow.open),
    close: formatManilaTime(relevantWindow.close),
    timeZone: DISPLAY_TIME_ZONE,
  };
}

export function getNextSessionOpen(sessionName: SessionName, referenceDate: DateInput = new Date()): Date {
  const schedule = getSessionSchedule(sessionName);
  const now = toValidDate(referenceDate);
  const activeWindow = getActiveWindow(schedule, now);

  // If active, "next opening" is the next session window after the current one.
  if (activeWindow) {
    return getNextOpenAfterWindow(schedule, activeWindow).open;
  }

  return getNextOpenWindow(schedule, now).open;
}

export function getNextSessionClose(sessionName: SessionName, referenceDate: DateInput = new Date()): Date {
  const schedule = getSessionSchedule(sessionName);
  const now = toValidDate(referenceDate);
  const activeWindow = getActiveWindow(schedule, now);

  // If active, the next close is the current window's close; otherwise the upcoming window's close.
  return (activeWindow ?? getNextOpenWindow(schedule, now)).close;
}

export function getSessionCountdownSeconds(
  sessionName: SessionName,
  referenceDate: DateInput = new Date(),
): number {
  const schedule = getSessionSchedule(sessionName);
  const now = toValidDate(referenceDate);
  const activeWindow = getActiveWindow(schedule, now);
  const target = activeWindow ? activeWindow.close : getNextOpenWindow(schedule, now).open;

  // Countdown is whole seconds until the relevant event (close when active, open otherwise).
  return Math.max(0, differenceInSeconds(target, now));
}

export function getSessionStatusSnapshot(
  sessionName: SessionName,
  referenceDate: DateInput = new Date(),
): SessionStatusSnapshot {
  const schedule = getSessionSchedule(sessionName);
  const now = toValidDate(referenceDate);
  const activeWindow = getActiveWindow(schedule, now);
  const relevantWindow = activeWindow ?? getNextOpenWindow(schedule, now);
  const nextOpenWindow = activeWindow ? getNextOpenAfterWindow(schedule, activeWindow) : relevantWindow;
  const status = getStatusForSchedule(schedule, now);
  const nextClose = activeWindow ? activeWindow.close : relevantWindow.close;
  const countdownTarget = activeWindow ? activeWindow.close : relevantWindow.open;

  return {
    session: schedule.name,
    timezone: schedule.timezone,
    status,
    isActive: status === 'Active',
    window: relevantWindow,
    nextOpen: nextOpenWindow.open,
    nextClose,
    countdownSeconds: Math.max(0, differenceInSeconds(countdownTarget, now)),
    manilaTimes: {
      open: formatManilaTime(relevantWindow.open),
      close: formatManilaTime(relevantWindow.close),
      timeZone: DISPLAY_TIME_ZONE,
    },
  };
}

export function getAllSessionStatuses(referenceDate: DateInput = new Date()): SessionStatusSnapshot[] {
  const now = toValidDate(referenceDate);
  return SESSION_NAMES.map((sessionName) => getSessionStatusSnapshot(sessionName, now));
}

export function areLondonAndNewYorkActive(referenceDate: DateInput = new Date()): boolean {
  const now = toValidDate(referenceDate);
  const londonActive = getActiveWindow(SESSION_SCHEDULES.London, now) !== null;
  const newYorkActive = getActiveWindow(SESSION_SCHEDULES['New York'], now) !== null;
  return londonActive && newYorkActive;
}

export function getSessionStatus(
  sessionName: SessionName,
  referenceDate: DateInput = new Date(),
): SessionStatus {
  return getSessionStatusSnapshot(sessionName, referenceDate).status;
}
