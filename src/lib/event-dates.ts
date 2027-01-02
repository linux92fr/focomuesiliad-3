export interface LegacyEventSchedule {
  start_date: string;
  end_date: string | null;
  event_date: string;
  start_time: string | null;
  end_time: string | null;
}

const parisDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const parisTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function formatParisDate(date: Date): string {
  return parisDateFormatter.format(date);
}

export function formatParisTime(date: Date): string {
  return parisTimeFormatter.format(date);
}

export function buildLegacyEventSchedule(
  startDateInput: string,
  endDateInput: string | null | undefined,
  allDay: boolean,
): LegacyEventSchedule {
  const startDate = new Date(startDateInput);
  if (!startDateInput || Number.isNaN(startDate.getTime())) {
    throw new Error("Date de début invalide.");
  }

  let endDate: Date | null = null;
  if (typeof endDateInput === "string" && endDateInput.trim().length > 0) {
    const parsedEnd = new Date(endDateInput);
    if (Number.isNaN(parsedEnd.getTime())) {
      throw new Error("Date de fin invalide.");
    }
    endDate = parsedEnd;
  }

  return {
    start_date: startDate.toISOString(),
    end_date: endDate ? endDate.toISOString() : null,
    event_date: formatParisDate(startDate),
    start_time: allDay ? null : formatParisTime(startDate),
    end_time: allDay || !endDate ? null : formatParisTime(endDate),
  };
}
