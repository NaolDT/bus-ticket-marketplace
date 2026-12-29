export function formatSantimToETB(santim) {
  const num = Number(santim || 0);
  const etb = num / 100;
  return `${etb.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ETB`;
}

export function isValidEthiopianPhone(phone) {
  return /^\+251[0-9]{9}$/.test(String(phone || '').trim());
}

/**
 * Formats a UTC date in Africa/Addis_Ababa (UTC+3).
 * When useEthiopianClock is true (I18N-04), shows Ethiopian calendar date
 * and Ethiopian local time (6-hour offset from standard clock).
 */
export function formatAddisDateTime(dateInput, { language = 'en', useEthiopian = false } = {}) {
  if (!dateInput) return '';
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '';

  const addisShifted = new Date(date.getTime() + 3 * 3600 * 1000);
  const stdHours = addisShifted.getUTCHours();
  const stdMins = String(addisShifted.getUTCMinutes()).padStart(2, '0');

  if (!useEthiopian) {
    const formattedDate = addisShifted.toISOString().slice(0, 10);
    const hh = String(stdHours).padStart(2, '0');
    return `${formattedDate} ${hh}:${stdMins} EAT`;
  }

  // Ethiopian clock: 6-hour offset from standard EAT clock (I18N-04)
  // Standard 06:00 -> 12:00 (dawn), Standard 07:00 -> 1:00 (day), Standard 19:00 -> 1:00 (night)
  const rawEthHour = (stdHours + 18) % 12;
  const ethHour = rawEthHour === 0 ? 12 : rawEthHour;
  const isDay = stdHours >= 6 && stdHours < 18;
  const periodLabel =
    language === 'am' ? (isDay ? 'ቀን' : 'ማታ') : isDay ? 'Day LT' : 'Night LT';

  let ethDateStr = addisShifted.toISOString().slice(0, 10);
  try {
    ethDateStr = new Intl.DateTimeFormat(language === 'am' ? 'am-ET-u-ca-ethiopic' : 'en-ET-u-ca-ethiopic', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    // Fallback if browser Intl lacks ethiopic calendar
  }

  return `${ethDateStr}, ${ethHour}:${stdMins} ${periodLabel}`;
}

export function formatDuration(minutes) {
  const m = Number(minutes || 0);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}m`;
  if (rem === 0) return `${h}h`;
  return `${h}h ${rem}m`;
}

export function todayAddisInputValue(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000 + 3 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}
