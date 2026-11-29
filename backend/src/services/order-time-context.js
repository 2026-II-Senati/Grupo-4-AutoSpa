const limaDateTime = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  hour: 'numeric',
  hourCycle: 'h23',
});

const limaDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Lima',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

export function getPeruTimeVariables(createdAt) {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) {
    throw new TypeError('La fecha de llegada no es válida.');
  }

  const hourPart = limaDateTime.formatToParts(date).find((part) => part.type === 'hour');
  const hourOfDay = Number(hourPart?.value);
  const dateParts = limaDate.formatToParts(date);
  const getDatePart = (type) => Number(dateParts.find((part) => part.type === type)?.value);
  const limaCalendarDate = new Date(Date.UTC(
    getDatePart('year'),
    getDatePart('month') - 1,
    getDatePart('day'),
  ));
  const javascriptSundayBasedDay = limaCalendarDate.getUTCDay();
  const dayOfWeek = (javascriptSundayBasedDay + 6) % 7;

  return {
    hourOfDay,
    dayOfWeek,
  };
}
