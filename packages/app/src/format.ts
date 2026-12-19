/** Display formatting for activity dates, in the activity's own timezone (A08). */

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const WEEKDAYS_EN = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
}

function fallbackParts(ms: number, timezone: string): DateParts | null {
  if (!Number.isFinite(ms)) return null;
  // Phase 1 serves Asia/Shanghai only; unknown zones fall back to UTC+8.
  const offsetMinutes = timezone === "UTC" ? 0 : 480;
  const shifted = new Date(ms + offsetMinutes * 60000);
  if (Number.isNaN(shifted.getTime())) return null;
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
  };
}

function partsIn(iso: string, timezone: string): DateParts | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const found: Record<string, string> = {};
    for (const part of formatter.formatToParts(new Date(ms))) {
      if (part.type !== "literal") found[part.type] = part.value;
    }
    const year = Number(found["year"]);
    const month = Number(found["month"]);
    const day = Number(found["day"]);
    const hour = Number(found["hour"]) % 24;
    const minute = Number(found["minute"]);
    if (![year, month, day, hour, minute].every(Number.isFinite)) {
      return fallbackParts(ms, timezone);
    }
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return { year, month, day, hour, minute, weekday };
  } catch {
    return fallbackParts(ms, timezone);
  }
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function hourMinute(parts: DateParts): string {
  return `${pad(parts.hour)}:${pad(parts.minute)}`;
}

/** "周六 16:30" — discover and place cards. */
export function activityListTime(iso: string, timezone: string): string {
  const parts = partsIn(iso, timezone);
  if (parts === null) return "";
  return `${WEEKDAYS_ZH[parts.weekday] ?? ""} ${hourMinute(parts)}`;
}

/** "SAT 12 / 12 · 深圳时间" — activity detail date line. */
export function activityDateLine(iso: string, timezone: string): string {
  const parts = partsIn(iso, timezone);
  if (parts === null) return "";
  return `${WEEKDAYS_EN[parts.weekday] ?? ""} ${pad(parts.month)} / ${pad(parts.day)} · ${timezoneLabel(timezone)}`;
}

/** "16:30 — 18:00" — activity detail time range. */
export function activityTimeRange(startsAt: string, endsAt: string, timezone: string): string {
  const start = partsIn(startsAt, timezone);
  const end = partsIn(endsAt, timezone);
  if (start === null || end === null) return "";
  return `${hourMinute(start)} — ${hourMinute(end)}`;
}

export function timezoneLabel(timezone: string): string {
  if (timezone === "Asia/Shanghai" || timezone.length === 0) return "深圳时间";
  return timezone;
}

/** "12 月 12 日 18:00 结束" — ended activity status line. */
export function activityEndedLine(iso: string, timezone: string): string {
  const parts = partsIn(iso, timezone);
  if (parts === null) return "";
  return `${parts.month} 月 ${parts.day} 日 ${hourMinute(parts)} 结束`;
}
