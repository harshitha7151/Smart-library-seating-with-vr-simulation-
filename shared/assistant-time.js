export function requestedClockRange(text) {
  const matches = [...text.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi)];
  const duration = text.match(/\b(?:for\s+)?(\d+)\s*(hours?|hrs?|minutes?|mins?)\b/i);
  const durationMinutes = duration ? Number(duration[1]) * (/^h/i.test(duration[2]) ? 60 : 1) : null;
  if (durationMinutes !== null && (durationMinutes < 1 || durationMinutes > 240)) return { invalid: true };
  if (!matches.length) {
    if (/\b(?:from|at|between)\s+\d{1,2}(?::\d{2})?\b/i.test(text)) return { invalid: true };
    return durationMinutes ? { durationMinutes } : null;
  }
  if (matches.length !== 2 && !(matches.length === 1 && durationMinutes)) return { invalid: true };
  const clocks = matches.map((m) => {
    const hour = Number(m[1]), minute = Number(m[2] || 0);
    if (hour < 1 || hour > 12 || minute > 59) return null;
    return { hour: hour % 12 + (m[3].toLowerCase() === "pm" ? 12 : 0), minute };
  });
  return clocks.some((clock) => !clock) ? { invalid: true }
    : { start: clocks[0], end: clocks[1], ...(durationMinutes ? { durationMinutes } : {}) };
}

export function matchesClock(date, clock, timeZone) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
      timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(date).map((p) => [p.type, p.value]));
    return Number(parts.hour) === clock.hour && Number(parts.minute) === clock.minute;
  } catch { return false; }
}

export function requestedDay(text) {
  return /\btomorrow\b/i.test(text) ? "tomorrow" : /\btoday\b/i.test(text) ? "today" : null;
}

export function matchesDay(date, day, timeZone, now = new Date()) {
  try {
    const dayNumber = value => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
        timeZone, year:"numeric", month:"2-digit", day:"2-digit",
      }).formatToParts(value).map(p=>[p.type,p.value]));
      return Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day))/86400000;
    };
    return dayNumber(date) === dayNumber(now)+(day==="tomorrow" ? 1 : 0);
  } catch { return false; }
}
