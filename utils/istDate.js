// Server-current-date-in-IST helper. Deliberately does NOT rely on the host
// process's local clock/TZ (new Date().getFullYear() etc. would read
// whatever timezone the OS/process happens to be in) — instead it asks
// Intl to render "now" in the fixed Asia/Kolkata zone, so the result is the
// same on production and local dev regardless of host OS timezone. IST has
// no DST, so this is safe indefinitely, not an environment-specific hack.
// Same recipe already used ad hoc in errorLogger.js's getISTDate(); kept
// here as a proper reusable export instead of duplicating it again.
const IST_TIMEZONE = "Asia/Kolkata";

function getCurrentISTDate() {
  // en-CA locale formats as YYYY-MM-DD (zero-padded).
  return new Date().toLocaleDateString("en-CA", { timeZone: IST_TIMEZONE });
}

// Formats a given instant (defaults to now) as an IST wall-clock string —
// "YYYY-MM-DD HH:mm:ss.SSS", deliberately with NO offset suffix. This is the
// format to hand to SQL Server as a smalldatetime/datetime literal: passing
// a raw JS Date through Sequelize's `replacements` instead goes through its
// DATE-type stringify (hardcoded to append a " Z"-style offset, see
// data-types.js's `_stringify`), which smalldatetime's implicit string
// conversion rejects outright — see attendanceFlushLogic.js for why this
// matters.
function formatISTDateTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23", // avoids the Intl "24:00:00" midnight quirk some ICU builds have with hour12:false
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type).value;
  const milliseconds = String(date.getMilliseconds()).padStart(3, "0");
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}.${milliseconds}`;
}

module.exports = { getCurrentISTDate, formatISTDateTime, IST_TIMEZONE };