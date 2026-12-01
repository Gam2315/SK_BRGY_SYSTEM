export function getManilaCalendarDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(date)
    .reduce<Record<string, string>>((result, part) => {
      result[part.type] = part.value;
      return result;
    }, {});

  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isBorrowingItemOverdue(
  expectedReturnOn: string,
  returnVerifiedAt: string | null,
  today = getManilaCalendarDate(),
) {
  return expectedReturnOn < today && returnVerifiedAt === null;
}
