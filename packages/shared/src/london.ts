export interface LondonParts {
  weekday: string;
  day: string;
  month: string;
  hour: string;
  minute: string;
  dayPeriod: string;
  zone: string;
  dateKey: string;
}

const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h12",
  timeZoneName: "short",
});

export function londonParts(instant: Date): LondonParts {
  const bag = new Map<string, string>();
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== "literal") bag.set(part.type, part.value);
  }
  const weekday = bag.get("weekday") ?? "";
  const day = bag.get("day") ?? "";
  const month = bag.get("month") ?? "";
  const year = bag.get("year") ?? "";
  return {
    weekday,
    day,
    month,
    hour: bag.get("hour") ?? "",
    minute: bag.get("minute") ?? "00",
    dayPeriod: (bag.get("dayPeriod") ?? "").toLowerCase(),
    zone: bag.get("timeZoneName") ?? "",
    dateKey: `${year}-${month}-${day}`,
  };
}

function clock(parts: LondonParts, withPeriod: boolean): string {
  const hm = `${parts.hour}:${parts.minute}`;
  return withPeriod ? `${hm}${parts.dayPeriod}` : hm;
}

export function formatLondonInstant(instant: Date): string {
  const parts = londonParts(instant);
  return `${parts.weekday} ${parts.day} ${parts.month}, ${clock(parts, true)} ${parts.zone}`;
}

export function formatLondonWindow(earliest: Date, latest: Date): { label: string; zone: string } {
  const start = londonParts(earliest);
  const end = londonParts(latest);
  if (start.dateKey !== end.dateKey || start.zone !== end.zone) {
    return {
      label: `${formatLondonInstant(earliest)} – ${formatLondonInstant(latest)}`,
      zone: start.zone,
    };
  }
  const sameClock = start.hour === end.hour && start.minute === end.minute && start.dayPeriod === end.dayPeriod;
  const range = sameClock
    ? clock(start, true)
    : start.dayPeriod === end.dayPeriod
      ? `${clock(start, false)}–${clock(end, true)}`
      : `${clock(start, true)}–${clock(end, true)}`;
  return {
    label: `${start.weekday} ${start.day} ${start.month}, ${range} ${start.zone}`,
    zone: start.zone,
  };
}
