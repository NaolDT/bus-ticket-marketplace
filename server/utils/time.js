const httpError = require('./httpError');

/**
 * Parses a YYYY-MM-DD date string and returns UTC start/end Date objects
 * corresponding to Africa/Addis_Ababa (UTC+3) day boundaries (RPT-04, I18N-04).
 */
function getAddisDayBounds(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
    throw httpError(400, 'Invalid date format. Expected YYYY-MM-DD');
  }

  const trimmed = dateStr.trim();
  const start = new Date(`${trimmed}T00:00:00.000+03:00`);
  const end = new Date(`${trimmed}T23:59:59.999+03:00`);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw httpError(400, 'Invalid calendar date');
  }

  return { start, end };
}

function getAddisHour(date) {
  const utcHour = new Date(date).getUTCHours();
  return (utcHour + 3) % 24;
}

function matchesDepartureWindow(date, windowName) {
  const hour = getAddisHour(date);
  switch (String(windowName).toUpperCase()) {
    case 'MORNING':
      return hour >= 4 && hour < 12;
    case 'AFTERNOON':
      return hour >= 12 && hour < 17;
    case 'EVENING':
      return hour >= 17 && hour < 21;
    case 'NIGHT':
      return hour >= 21 || hour < 4;
    default:
      return true;
  }
}

module.exports = {
  getAddisDayBounds,
  getAddisHour,
  matchesDepartureWindow,
};
