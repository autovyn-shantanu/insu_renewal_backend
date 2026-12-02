// Central builder for SMB upload folders (the customPath sent to /upload-photo
// and /upload-photo-compress).
//
// Standard layout for NEW uploads:
// {YYYY}/{DEALER}/{folder...}/ e.g. 2026/ARORA/AssetImage/
// {YYYY}/{DEALER}/{folder...}/{MM}/{DD}/ (dated: true) e.g. 2026/ARORA/punching/11/19/
// {YYYY}/{folder...}/ (dealer: null) e.g. 2026/meta_campaigns/
//
// - {YYYY}/{MM}/{DD} = upload time in Asia/Kolkata (not the host clock / TZ).
// - {DEALER} = comp code prefix (part before the first "-"), always UPPERCASE.
// - folder segments are used exactly as given (name and case are not changed).
// - Old files keep their old paths; only new uploads use this layout. /fetch reads
// whatever relative path is stored in the DB, so both layouts keep working.
//
// The returned string is the SAME relative folder that /upload-photo writes under
// SMB_PATH, so callers must build the DB value from it (folder + file name) and
// never rebuild the folder a second time.
const { IST_TIMEZONE } = require("./istDate");
function istDateParts(date = new Date()) {
const d = date instanceof Date ? date : new Date(date);
const parts = new Intl.DateTimeFormat("en-CA", {
timeZone: IST_TIMEZONE,
year: "numeric",
month: "2-digit",
day: "2-digit",
}).formatToParts(d);
const get = (type) => parts.find((p) => p.type === type).value;
return { YYYY: get("year"), MM: get("month"), DD: get("day") };
}
// "arora-25" / "arora" / "ARORA" -> "ARORA"
function uploadDealer(compCode) {
return String(compCode ?? "").split("-")[0].trim().toUpperCase();
}
function cleanSegment(seg) {
return String(seg ?? "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}
/**
@param {object} opts
@param {string|null} opts.dealer comp code (any case, "<dealer>-<year>" allowed); null = no dealer segment
@param {string|string[]} opts.folder type folder(s), kept as given, e.g. "AssetImage" or ["EMPLOYEE", empCode, "pan"]
@param {boolean} [opts.dated=false] append {MM}/{DD} after the folder
@param {Date} [opts.date=now] upload time
@param {boolean} [opts.trailingSlash=true]
@returns {string} relative folder with forward slashes, e.g. "2026/ARORA/AssetImage/"
*/
function buildUploadPath({ dealer, folder, dated = false, date = new Date(), trailingSlash = true } = {}) {
const { YYYY, MM, DD } = istDateParts(date);
const segments = [YYYY];
if (dealer !== null) {
const code = uploadDealer(dealer);
if (!code) console.warn("[buildUploadPath] empty dealer code for folder", folder);
segments.push(code);
}
const folders = Array.isArray(folder) ? folder : [folder];
for (const f of folders) segments.push(cleanSegment(f));
if (dated) segments.push(MM, DD);
const joined = segments.filter((s) => s !== "").join("/");
return trailingSlash ? `${joined}/` : joined;
}
module.exports = { buildUploadPath, uploadDealer, istDateParts };
