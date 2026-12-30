const { dbname } = require("../utils/dbconfig");
const FormData = require("form-data");
const axios = require("axios");
const { v4: uuidv4 } = require("uuid");
const path = require("path");
const nodemailer = require("nodemailer");
const crypto = require("crypto");
const { SendWhatsAppMessgae } = require("./user");
const { BASE_URL, FILE_UPLOAD_BASE_URL } = require("../config/envConfig");
const { buildUploadPath } = require("../utils/uploadPath");

/* =====================================================================
 *  MAIL  (credentials from .env: MAILER_USER, MAILER_PASS)
 * ===================================================================== */
async function sendEmail1(to, subject, html) {
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: "AUTOVYN.MAILER@gmail.com",
      pass: "lamdgvthpjetawtr"
    },
    tls: { rejectUnauthorized: false }
  });

  const info = await transporter.sendMail({
    from: "AUTOVYN.MAILER@gmail.com",
    to,
    subject,
    html
  });

  console.log("Mail sent:", info.response);
  return true;
}

/* =====================================================================
 *  FILE UPLOAD
 * ===================================================================== */
async function uploadImages(files, finalFolderPath, Emp_Code, Created_by, SRNO) {
  const dataArray = [];
  const fileKey = "VendorDocument";
  if (!files[fileKey] || !files[fileKey].length) return dataArray;
  const file = files[fileKey][0];
  const filename = `${uuidv4()}${path.extname(file.originalname).toLowerCase()}`;
  try {
    const customPath = `${String(finalFolderPath).replace(/\\/g, "/").replace(/\/+$/, "")}/`;
    const formData = new FormData();
    formData.append("photo", file.buffer, filename);
    formData.append("customPath", customPath);
    await axios.post(`${FILE_UPLOAD_BASE_URL}/upload-photo`, formData, { headers: formData.getHeaders() });
    dataArray.push({
      SRNO, EMP_CODE: Emp_Code, Created_by,
      DOC_NAME: file.originalname, columndoc_type: "VendorDocument",
      DOC_PATH: `${customPath}${filename}`,
    });
    return dataArray;
  } catch (error) {
    console.error("Vendor document upload failed:", error.response?.data || error.message);
    throw error;
  }
}

/* ===================== CONFIG ===================== */
const APP_BASE_URL = process.env.ERP_BASE_URL || "https://erp.autovyn.com";
const PUBLIC_API_BASE = `${BASE_URL}/vendor`;
const PUBLIC_FORM_URL = `${PUBLIC_API_BASE}/VendorRegistrationForm`;
const VENDOR_PAGE_URL = `${APP_BASE_URL}/autovyn/Purchase/Masters/Vendor_Message`;
const WA_INVITE = "vendor_message1";      // [vendor name, link, company]
const WA_FILLED = "vendor_form_filled";   // [approver name, vendor name, link]
const WA_TURN = "vendor_approval_turn";   // [approver name, vendor name, link]
const TOKEN_DAYS = 15;
const EMP_MOBILE_COL = "EMPMOBILE";
// TERMS_MST mein vendor ke standard terms ka Tran_Type (apna naya Tran_Type yahan daalo)
const VENDOR_TERMS_TRAN_TYPE = "VR";
// TERMS_MST ka text wala column auto-detect hota hai. Na mile to apna column naam is list mein daal do
const TERMS_TEXT_COLS = ["Terms", "Term", "Terms_Desc", "Term_Desc", "Terms_Name", "Description", "Remarks"];

// Verification APIs (server -> server, same routes the employee page already uses)
const BANK_API_PRIMARY = "/panandadharapi/ValidateIdtoAi";
const BANK_API_SECONDARY = "/panandadharapi/validate";
const BANK_API_SHOW = "/panandadharapi/ShowAccountVerifyData";
// !!! put your GetGstDetails route here (the router where GetGstDetails is mounted)
const GST_API_PATH = "/GstApi/GetGstDetails";

// Item master = Asset_Product (UTD = item code). If the table has HSN / GST / lead columns, use them instead of NULL.
// Jo column NULL aata hai (uom / hsn / gst / lead), uski value user screen pe khud likhta hai.
const ITEM_SQL = `SELECT CAST(p.UTD AS VARCHAR(50)) AS value,
                         p.Name AS label,
                         (SELECT TOP 1 m.Misc_Name FROM Misc_Mst m WHERE m.Misc_Type = 72 AND CAST(m.Misc_Code AS VARCHAR(50)) = CAST(p.UOM1 AS VARCHAR(50))) AS uom,
                         COALESCE(NULLIF(LTRIM(RTRIM(p.Asset_Nature)), ''), (SELECT TOP 1 s.HSN FROM Assets_Group_Subcategory s WHERE s.Id = p.Subcategory)) AS hsn,
                         TRY_CAST(p.Unit_Rate AS DECIMAL(18,2)) AS rate,
                         CAST(NULL AS DECIMAL(9,2)) AS gst,
                         TRY_CAST(p.Lead_Days AS INT) AS lead
                    FROM Asset_Product p
                   WHERE ISNULL(p.Name,'') <> ''
                   ORDER BY p.Name`;
/* ================================================== */

const fileUrl = (p) => {
  if (!p) return "";
  if (/^https?:\/\//i.test(p)) return p;
  const filePath = String(p).trim().replace(/\\/g, "/");
  return `${FILE_UPLOAD_BASE_URL}/fetch?filePath=${encodeURIComponent(filePath)}`;
};

/* =====================================================================
 *  VALIDATION RULES  (single source – used by the server, the public
 *  vendor form and the ERP React pages; sent to them as JSON strings)
 *  skipIf = rule is ignored when that other field has that value
 * ===================================================================== */
const EMAIL_RE = "^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$";
const MOBILE_RE = "^[6-9]\\d{9}$";
const RULES = {
  vendor_name: { re: "^.{3,100}$", msg: "must be 3 to 100 characters" },
  contact_person: { re: "^[A-Za-z][A-Za-z .'-]{1,59}$", msg: "must contain letters only (2 to 60 characters)" },
  designation: { re: "^[A-Za-z][A-Za-z .,&/'-]{1,49}$", msg: "must contain letters only (2 to 50 characters)" },
  email: { re: EMAIL_RE, msg: "must be a valid email address" },
  acc_email: { re: EMAIL_RE, msg: "must be a valid email address" },
  mobile: { re: MOBILE_RE, msg: "must be a valid 10-digit mobile number starting with 6, 7, 8 or 9" },
  landline: { re: "^[0-9+\\-\\s()]{6,15}$", msg: "must be a valid phone number (6 to 15 digits)" },
  pin: { re: "^[1-9]\\d{5}$", msg: "must be a valid 6-digit PIN code", skipIf: { col: "country", val: "Other" } },
  year_est: { re: "^(19|20)\\d{2}$", msg: "must be a valid 4-digit year" },
  gstin: { re: "^\\d{2}[A-Z]{5}\\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$", msg: "is not valid (15 characters, e.g. 27ABCDE1234F1Z5)" },
  pan: { re: "^[A-Z]{5}\\d{4}[A-Z]$", msg: "is not valid (e.g. ABCDE1234F)" },
  tan: { re: "^[A-Z]{4}\\d{5}[A-Z]$", msg: "is not valid (e.g. ABCD12345E)" },
  cin: { re: "^([LU]\\d{5}[A-Z]{2}\\d{4}[A-Z]{3}\\d{6}|[A-Z]{3}-\\d{4})$", msg: "is not valid (CIN has 21 characters, LLPIN looks like AAA-1234)" },
  udyam_no: { re: "^UDYAM-[A-Z]{2}-\\d{2}-\\d{7}$", msg: "is not valid (e.g. UDYAM-RJ-17-0012345)" },
  ltds_rate: { re: "^(100(\\.0+)?|\\d{1,2}(\\.\\d+)?)$", msg: "must be between 0 and 100" },
  bank_acc: { re: "^\\d{9,18}$", msg: "must be 9 to 18 digits", skipIf: { col: "country", val: "Other" } },
  bank_ifsc: { re: "^[A-Z]{4}0[A-Z0-9]{6}$", msg: "is not valid (e.g. HDFC0001234)" },
  bank_micr: { re: "^\\d{9}$", msg: "must be 9 digits" },
};

/* ---------- small helpers ---------- */
const bad = (m) => Object.assign(new Error(m), { user: true });
const sendErr = (res, e) => { console.log(e); res.status(200).send({ Status: false, Message: e.user ? e.message : "Something went wrong" }); };
const done = (res, extra = {}) => res.status(200).send({ Status: true, Message: "Success", ...extra });
const locList = (v) => String(v ?? "").split(",").map((x) => parseInt(x, 10)).filter((n) => !isNaN(n));
const digits = (s) => String(s || "").replace(/\D/g, "");
const isEmail = (s) => new RegExp(EMAIL_RE).test(String(s || "").trim());
// returns a clean 10-digit mobile (strips +91 / 91 / 0 prefix) or null when invalid
const toMobile = (s) => {
  let d = digits(s);
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return new RegExp(MOBILE_RE).test(d) ? d : null;
};
const checkName = (name) => {
  if (!name) throw bad("Vendor / Company name is required");
  if (name.length < 3 || name.length > 100) throw bad("Vendor / Company name must be 3 to 100 characters");
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dstr = (v) => (v ? (typeof v.toISOString === "function" ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : "");

/* =====================================================================
 *  FIELD LIST
 *  Mand_Mst (misc 901-905):
 *   IsMandtory = required for the approver (for the vendor only when the field is not disabled for the vendor)
 *   IsDisabled = closed ONLY on the vendor link. An approver can always edit every field of his own section.
 *  num = digits only, up = upper case, max = max length
 *
 *  WHO EDITS WHAT (approver side):
 *   L1 -> Basic Info + Statutory & Compliance (L1 completes Basic Info if the vendor left it blank)
 *   L2 -> Bank Details
 *   L3 -> Rate Contract + Documents
 *   L4 -> read only (approve / reject)
 * ===================================================================== */
const VENDOR_SECTIONS = [
  { key: "basic", label: "Basic Info", owner: 0, misc: 901, ownerLabel: "Vendor / Creator (Approver L1 can complete it)" },
  { key: "statutory", label: "Statutory & Compliance", owner: 1, misc: 902, ownerLabel: "Approver L1" },
  { key: "bank", label: "Bank Details", owner: 2, misc: 903, ownerLabel: "Approver L2" },
  { key: "rates", label: "Item Rate Contract", owner: 3, misc: 904, ownerLabel: "Approver L3" },
  { key: "docs", label: "Documents", owner: 3, misc: 905, ownerLabel: "Approver L3" },
];
const SECTION_OWNER = { basic: 0, statutory: 1, bank: 2, rates: 3, docs: 3 };
const ALL_SECTIONS = Object.keys(SECTION_OWNER);
// sections an approver of this level can fill / edit (L1 also gets Basic Info)
const approverSections = (lvl) => {
  const own = ALL_SECTIONS.filter((s) => SECTION_OWNER[s] === lvl);
  return lvl === 1 ? ["basic", ...own] : own;
};
const LEVEL_NAME = { 1: "Basic Info & Statutory & Compliance", 2: "Bank Details", 3: "Rate Contract & Documents", 4: "Final Review (CFO)" };
const GST_TYPE_CODE = { Regular: 3, Composition: 1, Unregistered: 4, SEZ: 3, Overseas: 0 };
const PARTY_TYPE_CODE = { "Regular": 0, "Sez Supplies with Payment": 1, "Sez Supplies without Payment": 2, "Deemed Exp": 3, "Intra-State supplies attracting IG": 4 };

const fld = (col, label, section, type = "text", o = {}) => ({ col, key: col.toUpperCase(), label, section, type, m: 0, d: 0, ...o });
const grp = (g, list) => list.map((f) => ({ ...f, g }));

const VENDOR_FIELDS = [
  ...grp("Company Information", [
    fld("vendor_name", "Vendor Legal Name", "basic", "text", { span: 2, m: 1, max: 100 }),
    fld("trade_name", "Trade Name", "basic", "text", { span: 2, max: 100 }),
    fld("vendor_type", "Vendor Type", "basic", "select", { opts: ["Manufacturer", "Trader / Distributor", "Service Provider", "Contractor", "Importer"], m: 1 }),
    fld("vendor_category", "Vendor Category", "basic", "select", { opts: ["Raw Material", "Packaging Material", "Consumables / MRO", "Capital Goods", "Services", "Logistics"], m: 1 }),
    fld("constitution", "Constitution of Business", "basic", "select", { opts: ["Proprietorship", "Partnership", "LLP", "Private Limited", "Public Limited", "Trust / Society"] }),
    fld("year_est", "Year of Establishment", "basic", "number"),
    fld("payment_terms", "Payment Terms", "basic", "select", { opts: ["Advance", "Against delivery", "Weekly cash", "Daily cash", "Net 15 days", "Net 30 days", "Net 45 days", "Net 60 days"], m: 1 }),
    fld("currency", "Currency", "basic", "select", { opts: ["INR – Indian Rupee", "USD – US Dollar", "EUR – Euro"] }),
  ]),
  ...grp("Primary Contact", [
    fld("contact_person", "Contact Person", "basic", "text", { m: 1, max: 60 }),
    fld("designation", "Designation", "basic", "text", { max: 50 }),
    fld("email", "Email", "basic", "email", { span: 2, m: 1, max: 100 }),
    fld("mobile", "Mobile (WhatsApp)", "basic", "tel", { m: 1, num: 1, max: 10 }),
    fld("acc_email", "Accounts Contact Email", "basic", "email", { max: 100 }),
    fld("landline", "Landline", "basic", "tel", { max: 15 }),
  ]),
  ...grp("Registered Address", [
    fld("address1", "Address Line 1", "basic", "text", { span: 2, m: 1, max: 100 }),
    fld("address2", "Address Line 2", "basic", "text", { span: 2, max: 100 }),
    fld("city", "City", "basic", "select", { src: "districts", m: 1 }),
    fld("state", "State", "basic", "select", { src: "states", m: 1 }),
    fld("pin", "PIN Code", "basic", "text", { max: 6, m: 1 }),
    fld("country", "Country", "basic", "select", { opts: ["India", "Other"] }),
  ]),
  ...grp("Tax Registration", [
    fld("gst_type", "GST Registration Type", "statutory", "select", { opts: ["Regular", "Composition", "Unregistered", "SEZ", "Overseas"], m: 1 }),
    fld("gstin", "GSTIN", "statutory", "text", { up: 1, max: 15, show: { col: "gst_type", op: "ne", val: "Unregistered" } }),
    fld("pan", "PAN", "statutory", "text", { up: 1, max: 10, m: 1 }),
    fld("tan", "TAN", "statutory", "text", { up: 1, max: 10 }),
    fld("cin", "CIN / LLPIN", "statutory", "text", { up: 1, max: 21 }),
    fld("tds_section", "TDS Section", "statutory", "select", { opts: ["194C – Contractors", "194J – Professional / Technical", "194Q – Purchase of Goods", "194I – Rent", "Not applicable"] }),
    fld("ltds_no", "Lower TDS Certificate No.", "statutory", "text", { max: 30 }),
    fld("ltds_rate", "Lower TDS Rate (%)", "statutory", "number"),
    fld("ltds_till", "Lower TDS Valid Till", "statutory", "date"),
  ]),
  ...grp("MSME & Certifications", [
    fld("msme", "MSME Registered", "statutory", "select", { opts: ["Yes", "No"] }),
    fld("udyam_no", "Udyam Registration No.", "statutory", "text", { up: 1, max: 19, show: { col: "msme", op: "eq", val: "Yes" } }),
    fld("msme_cat", "MSME Category", "statutory", "select", { opts: ["Micro", "Small", "Medium"], show: { col: "msme", op: "eq", val: "Yes" } }),
    fld("qcert", "Quality Certification", "statutory", "select", { opts: ["None", "ISO 9001", "ISO 14001", "ISO 45001", "IATF 16949", "FSSAI", "Other"] }),
    fld("qcert_no", "Certificate Number", "statutory", "text", { max: 30 }),
    fld("qcert_till", "Certificate Valid Till", "statutory", "date"),
  ]),
  ...grp("Accounts Setup (filled by our team)", [
    fld("ledger_group", "Ledger Group", "statutory", "select", { src: "groups", d: 1, m: 1 }),    
    fld("ledger_abbr", "Abbr Name", "statutory", "text", { d: 1, max: 30 }),
    fld("print_name", "Print Name", "statutory", "text", { d: 1, max: 100 }),
    fld("party_type", "Party Type", "statutory", "select", { opts: ["Regular", "Sez Supplies with Payment", "Sez Supplies without Payment", "Deemed Exp", "Intra-State supplies attracting IG"], span: 2, d: 1 }),
  ]),
  ...grp("Bank Account Details", [
    fld("bank_holder", "Account Holder Name", "bank", "text", { m: 1, max: 100 }),
    fld("bank_name", "Bank Name", "bank", "text", { m: 1, max: 60 }),
    fld("bank_branch", "Branch", "bank", "text", { m: 1, max: 60 }),
    fld("bank_acc", "Account Number", "bank", "text", { m: 1, max: 34 }),
    fld("bank_acc2", "Confirm Account Number", "bank", "text", { virtual: 1, m: 1, max: 34 }),
    fld("bank_type", "Account Type", "bank", "select", { opts: ["Current", "Savings", "Cash Credit", "Overdraft"], m: 1 }),
    fld("bank_ifsc", "IFSC Code", "bank", "text", { up: 1, max: 11, m: 1 }),
    fld("bank_micr", "MICR Code", "bank", "text", { max: 9, num: 1 }),
    fld("bank_swift", "SWIFT / IBAN (foreign vendors)", "bank", "text", { up: 1, max: 34 }),
  ]),
  ...grp("Bank Proof Upload", [
    fld("bank_proof1", "Cancelled Cheque", "bank", "file", { m: 1 }),
    fld("bank_proof2", "Bank Confirmation Letter", "bank", "file"),
  ]),
  ...grp("Rate Contract Header", [
    fld("rc_type", "Contract Type", "rates", "select", { opts: ["Fixed Rate", "Rate with Escalation", "Annual Rate Contract", "Spot / One-time"], d: 1 }),
    fld("rc_from", "Valid From", "rates", "date", { d: 1 }),
    fld("rc_to", "Valid To", "rates", "date", { d: 1 }),
    fld("rc_basis", "Price Basis", "rates", "select", { opts: ["Ex-Works", "FOR Destination", "Delivered at Site"], d: 1 }),
    fld("rc_freight", "Freight", "rates", "select", { opts: ["Included in rate", "Extra at actuals", "Buyer's account"], d: 1 }),
    fld("rc_ceiling", "Contract Value Ceiling (₹)", "rates", "number", { d: 1 }),
    fld("rc_escalation", "Escalation Index", "rates", "select", { opts: ["None", "WPI linked", "Metal index linked", "Fuel linked"], d: 1 }),
    fld("rc_remarks", "Special Terms / Remarks", "rates", "textarea", { span: 4, d: 1, max: 500 }),
  ]),
  ...grp("Item Rates", [
    fld("rc_items", "Item rates (at least one item)", "rates", "items", { span: 4, virtual: 1, d: 1 }),
    fld("rc_file", "Signed Rate Contract / Quotation", "rates", "file", { d: 1 }),
  ]),
  ...grp("Terms & Conditions", [
    fld("terms_mode", "Terms & Conditions", "rates", "select", { opts: ["standard", "custom"], d: 1 }),
    fld("terms", "Custom Terms", "rates", "textarea", { span: 4, show: { col: "terms_mode", op: "eq", val: "custom" }, d: 1, max: 2000 }),
  ]),
  ...grp("Document Checklist", [
    fld("doc_gst_cert", "GST Registration Certificate", "docs", "file", { m: 1 }),
    fld("doc_pan", "PAN Card", "docs", "file", { m: 1 }),
    fld("doc_cheque", "Cancelled Cheque / Bank Letter", "docs", "file", { m: 1 }),
    fld("doc_incorp", "Certificate of Incorporation", "docs", "file"),
    fld("doc_msme", "MSME / Udyam Certificate", "docs", "file"),
    fld("doc_ltds", "Lower TDS Certificate", "docs", "file"),
    fld("doc_iso", "Quality / ISO Certificate", "docs", "file"),
    fld("doc_coc", "Signed Supplier Code of Conduct / NDA", "docs", "file", { m: 1 }),
  ]),
  ...grp("Declaration", [
    fld("coc_accepted", "Vendor has accepted the Supplier Code of Conduct and the information is true & correct", "docs", "checkbox", { span: 4, m: 1 }),
  ]),
];

const isVisible = (f, data) => {
  if (!f.show) return true;
  const v = (data && data[f.show.col]) || "";
  return f.show.op === "eq" ? v === f.show.val : v !== f.show.val;
};
const fieldByCol = (c) => VENDOR_FIELDS.find((f) => f.col === c);
const SAVEABLE = VENDOR_FIELDS.filter((f) => !f.virtual && f.type !== "file");

function normalize(f, v) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  if (f.type === "number") { const n = Number(v); return isNaN(n) ? null : n; }
  if (f.type === "checkbox") return v === true || v === 1 || v === "1" || v === "true" ? 1 : 0;
  if (f.src === "districts") return String(v).trim().slice(0, 50) || null;
  if (f.src) { const n = parseInt(v, 10); return isNaN(n) ? null : n; }
  let s = String(v).trim();
  if (f.num) {
    // digits only; never cut silently – the rule check below rejects wrong lengths
    s = s.replace(/\D/g, "");
    if (f.col === "mobile") {
      if (s.length === 12 && s.startsWith("91")) s = s.slice(2);
      else if (s.length === 11 && s.startsWith("0")) s = s.slice(1);
    }
    return s || null;
  }
  if (f.up) s = s.toUpperCase();
  if (f.max) s = s.slice(0, f.max);
  return s;
}
function cleanRow(r) {
  VENDOR_FIELDS.filter((f) => f.type === "date").forEach((f) => {
    const v = r[f.col];
    r[f.col] = v ? (typeof v.toISOString === "function" ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : "";
  });
  return r;
}

/* ---------- validation of the values being saved ---------- */
function validateData(vals, merged) {
  const errs = [];
  Object.keys(vals).forEach((col) => {
    const f = fieldByCol(col), v = vals[col];
    if (!f || v === null || v === undefined || v === "") return;
    if (!isVisible(f, merged)) return;                              // hidden field (e.g. GSTIN when Unregistered)
    const rl = RULES[col];
    if (!rl) return;
    if (rl.skipIf && merged[rl.skipIf.col] === rl.skipIf.val) return;
    if (!new RegExp(rl.re).test(String(v))) errs.push(`${f.label} ${rl.msg}`);
  });
  if (vals.year_est != null && Number(vals.year_est) > new Date().getFullYear()) errs.push("Year of Establishment cannot be in the future");
  if (vals.rc_ceiling != null && Number(vals.rc_ceiling) < 0) errs.push("Contract Value Ceiling cannot be negative");

  if (("gstin" in vals || "pan" in vals) && merged.gst_type !== "Unregistered" && merged.gstin && merged.pan) {
    const g = String(merged.gstin).toUpperCase(), p = String(merged.pan).toUpperCase();
    if (new RegExp(RULES.gstin.re).test(g) && new RegExp(RULES.pan.re).test(p) && g.slice(2, 12) !== p)
      errs.push("PAN does not match the GSTIN (characters 3 to 12 of GSTIN)");
  }
  if (("rc_from" in vals || "rc_to" in vals)) {
    const a = dstr(merged.rc_from), b = dstr(merged.rc_to);
    if (a && b && b < a) errs.push("Contract Valid To cannot be before Valid From");
  }
  if (("terms_mode" in vals || "terms" in vals) && merged.terms_mode === "custom" && !String(merged.terms || "").trim())
    errs.push("Custom Terms are empty – write the terms or choose Standard");
  return errs;
}

// item rate rows -> clean numbers, pushes errors into errs
function cleanRates(rates, errs) {
  const out = [], seen = new Set();
  rates.filter((q) => q && q.item_code).forEach((x, i) => {
    const code = String(x.item_code), tag = `Item rate row ${i + 1}`;
    const num = (k, d) => (x[k] === "" || x[k] === undefined || x[k] === null ? d : Number(x[k]));
    const row = {
      item_code: code,
      uom: String(x.uom || "").trim().slice(0, 30) || null,
      hsn: String(x.hsn || "").trim().toUpperCase().slice(0, 20) || null,
      rate: num("rate", 0), gst: num("gst", 0), moq: num("moq", 1), lead_days: num("lead_days", 0), disc: num("disc", 0),
    };
    if ([row.rate, row.gst, row.moq, row.lead_days, row.disc].some((n) => !Number.isFinite(n))) { errs.push(`${tag}: enter valid numbers`); return; }
    if (row.hsn && !/^\d{4,8}$/.test(row.hsn)) errs.push(`${tag}: HSN / SAC must be 4 to 8 digits`);
    if (!(row.rate > 0)) errs.push(`${tag}: rate must be greater than 0`);
    if (row.gst < 0 || row.gst > 100) errs.push(`${tag}: GST % must be between 0 and 100`);
    if (row.disc < 0 || row.disc > 100) errs.push(`${tag}: Disc % must be between 0 and 100`);
    if (row.moq < 0) errs.push(`${tag}: MOQ cannot be negative`);
    if (row.lead_days < 0) errs.push(`${tag}: lead days cannot be negative`);
    if (seen.has(code)) errs.push(`Item ${code} is added twice in rates`);
    seen.add(code);
    row.moq = row.moq || 1;
    out.push(row);
  });
  return out;
}

/* ---------- DB helpers ---------- */
async function getRights(sequelize) {
  const [rows] = await sequelize.query(
    `SELECT field_name, IsMandtory, IsDisabled FROM Mand_Mst WHERE misc_code BETWEEN 901 AND 905 AND ISNULL(EXPORT_TYPE,0) < 3`
  );
  const rights = { mandatory: {}, disabled: {} };
  rows.forEach((r) => {
    if (Number(r.IsMandtory) === 1) rights.mandatory[r.field_name] = true;
    if (Number(r.IsDisabled) === 1) rights.disabled[r.field_name] = true;
  });
  return rights;
}
async function addLog(sequelize, id, action, note, byName, byEmp, level) {
  await sequelize.query(
    `INSERT INTO Vendor_Request_Log (request_id, action, note, by_name, by_empcode, level) VALUES (:id, :action, :note, :byName, :byEmp, :level)`,
    { replacements: { id, action, note: note || null, byName: byName || null, byEmp: byEmp ? String(byEmp) : null, level: level || null } }
  );
}
async function getRequest(sequelize, id) {
  const [[r]] = await sequelize.query(`SELECT * FROM Vendor_Request WHERE id = :id AND ISNULL(Export_Type,0) < 3`, { replacements: { id } });
  if (!r) throw bad("Vendor request not found");
  return r;
}
async function getApprovals(sequelize, id) {
  const [rows] = await sequelize.query(
    `SELECT a.level, a.empcode, a.status, a.remark, a.action_date,
            (SELECT TOP 1 CONCAT(e.EMPFIRSTNAME,' ',e.EMPLASTNAME) FROM employeemaster e
              WHERE e.empcode COLLATE DATABASE_DEFAULT = a.empcode COLLATE DATABASE_DEFAULT) AS name
       FROM Vendor_Request_Appr a WHERE a.request_id = :id ORDER BY a.level`, { replacements: { id } });
  return rows;
}
async function getRates(sequelize, id) {
  const [rows] = await sequelize.query(`SELECT item_code, uom, hsn, rate, gst, moq, lead_days, disc FROM Vendor_Request_Rate WHERE request_id = :id ORDER BY id`, { replacements: { id } });
  return rows;
}
async function getReorders(sequelize, id) {
  const [rows] = await sequelize.query(
    `SELECT item_code, qty, freq_days, loc_code, CONVERT(VARCHAR(10), next_date, 23) AS next_date, active
       FROM Vendor_Request_Reorder WHERE request_id = :id`, { replacements: { id } });
  return rows.map((x) => ({ ...x, qty: Number(x.qty), active: !!x.active }));
}
async function getDocs(sequelize, id) {
  const [rows] = await sequelize.query(`SELECT doc_key, path, file_name, CONVERT(VARCHAR(10), expiry, 23) AS expiry FROM Vendor_Request_Doc WHERE request_id = :id`, { replacements: { id } });
  return rows;
}
async function getMatrix(sequelize, loc) {
  const [[m]] = await sequelize.query(`SELECT * FROM Vendor_Appr_Matrix WHERE Loc_Code = :loc AND ISNULL(Export_Type,0) < 3`, { replacements: { loc } });
  return m;
}
// standard terms of vendor registration = TERMS_MST rows with Tran_Type = VENDOR_TERMS_TRAN_TYPE
// standard terms of vendor registration = TERMS_MST row with Tran_Type = VENDOR_TERMS_TRAN_TYPE
// ek row mein TERMS1 .. TERMS10 columns hote hain, har column ek term
async function getStandardTerms(sequelize) {
  try {
    const [rows] = await sequelize.query(
      `SELECT TOP 1 TERMS1, TERMS2, TERMS3, TERMS4, TERMS5, TERMS6, TERMS7, TERMS8, TERMS9, TERMS10
         FROM TERMS_MST WHERE Tran_Type = :t ORDER BY Loc_Code`,
      { replacements: { t: VENDOR_TERMS_TRAN_TYPE } });
    if (!rows.length) return [];
    const r = rows[0];
    const out = [];
    for (let i = 1; i <= 10; i++) {
      const t = String(r["TERMS" + i] ?? "").trim();
      if (t) out.push(t);
    }
    return out;
  } catch (e) { console.error("TERMS_MST failed:", e.message); return []; }
}
async function getMasters(sequelize) {
  const [states] = await sequelize.query(`SELECT CAST(Misc_Code AS VARCHAR) AS value, Misc_Name AS label FROM Misc_Mst WHERE Misc_Type = 3`);
  const [districts] = await sequelize.query(`SELECT Misc_Name AS value, Misc_Name AS label FROM Misc_Mst WHERE Misc_Type = 2 ORDER BY Misc_Name`);
  const [groups] = await sequelize.query(`SELECT Group_Code AS value, Group_Name AS label FROM Grup_Mst WHERE Export_Type < 3`);
  let items = [];
  try { [items] = await sequelize.query(ITEM_SQL); }
  catch (e) { console.error("ITEM_SQL failed – fix ITEM_SQL:", e.message); }
  return { states, districts, groups, items, standardTerms: await getStandardTerms(sequelize) };
}

/* ---------- WhatsApp / mail / links ---------- */
async function getEmp(sequelize, empcode) {
  try {
    const [[e]] = await sequelize.query(
      `SELECT TOP 1 CONCAT(EMPFIRSTNAME,' ',EMPLASTNAME) AS name, ${EMP_MOBILE_COL} AS mobile FROM employeemaster WHERE empcode = :e`,
      { replacements: { e: String(empcode) } });
    return e || {};
  } catch (err) { console.log("getEmp:", err.message); return {}; }
}
async function companyName(sequelize) {
  try { const [[c]] = await sequelize.query(`SELECT TOP 1 comp_name FROM comp_mst`); return c?.comp_name || "AUTOVYN Team"; }
  catch (e) { return "AUTOVYN Team"; }
}
const vendorLink = (comp, token) => `${PUBLIC_FORM_URL}?token=${token}&compcode=${encodeURIComponent(Buffer.from(String(comp)).toString("base64"))}`;
const detailLink = (id) => `${VENDOR_PAGE_URL}?id=${id}`;

async function wa(comp, mobile, template, params) {
  try {
    if (!mobile) return false;
    await SendWhatsAppMessgae(comp, mobile, template, params.map((text) => ({ type: "text", text: String(text) })));
    return true;
  } catch (e) { console.log("WA failed:", template, e.message); return false; }
}
async function mailLink(to, name, company, link) {
  try {
    await sendEmail1(String(to).trim(), "Vendor Registration Invitation",
      `<html><body>
        <p>Dear ${esc(name)},</p>
        <p>You have been invited to register as a vendor with <b>${esc(company)}</b>.</p>
        <p>Please complete your registration:</p>
        <p><a href="${link}">${link}</a></p><br/>
        <p>Regards,<br/>${esc(company)}</p>
      </body></html>`);
    return true;
  } catch (e) { console.log("email failed", e.message); return false; }
}
// the same person can be on several levels -> only one message goes out
async function notifyLevels(sequelize, comp, r, levels, template, excludeEmp) {
  const appr = await getApprovals(sequelize, r.id);
  const seen = new Set(excludeEmp ? [String(excludeEmp)] : []);
  for (const a of appr.filter((x) => levels.includes(x.level))) {
    const code = String(a.empcode);
    if (seen.has(code)) continue;
    seen.add(code);
    const e = await getEmp(sequelize, a.empcode);
    await wa(comp, e.mobile, template, [e.name || "Sir/Madam", r.vendor_name || r.vendor_code, detailLink(r.id)]);
  }
}

/* ---------- who can do what ---------- */
function permsFor(r, appr, empcode) {
  const emp = String(empcode || "");
  const isCreator = String(r.created_by) === emp;
  const cur = appr.find((a) => a.level === r.current_level && a.status === "PENDING");
  const inReview = ["FILLED_BY_VENDOR", "PENDING_APPROVAL"].includes(r.status);
  const isApprover = inReview && !!cur && String(cur.empcode) === emp;
  const isL4 = appr.some((a) => a.level === 4 && String(a.empcode) === emp);   // last approver sees the full audit trail
  let edit = [];
  if (r.kind === "REGISTERED") {
    if (isCreator && ["DRAFT", "SENT_BACK"].includes(r.status)) edit = [...ALL_SECTIONS];
    else if (isCreator && r.status === "INVITED") edit = ["basic"];
    else if (isApprover) edit = approverSections(r.current_level);   // L1 => basic + statutory, L4 => [] (read only)
  }
  // reorder plan: L3 / creator while rates are editable, and creator / L4 for active vendors (local suppliers too)
  const canReorder =
    (r.kind === "REGISTERED" && edit.includes("rates")) ||
    (r.status === "ACTIVE" && (isCreator || isL4));
  return {
    isCreator, isApprover, isL4, level: isApprover ? cur.level : 0, edit, canReorder,
    canSubmit: isCreator && r.kind === "REGISTERED" && ["DRAFT", "SENT_BACK"].includes(r.status),
    canResendLink: isCreator && r.source === "LINK" && r.status === "INVITED",
  };
}

/* ---------- mandatory check ---------- */
function missingFor({ data, rates, docs, rights, sections, skipDisabled }) {
  const miss = [];
  VENDOR_FIELDS.filter((f) => sections.includes(f.section) && rights.mandatory[f.key]).forEach((f) => {
    if (skipDisabled && rights.disabled[f.key]) return;      // vendor link: a field disabled for the vendor is not mandatory for the vendor
    if (!isVisible(f, data)) return;
    if (f.type === "items") { if (!rates.length) miss.push(f.label); return; }
    if (f.type === "file") { if (!docs.find((d) => d.doc_key === f.col && d.path)) miss.push(f.label); return; }
    if (f.type === "checkbox") { if (!(data[f.col] === 1 || data[f.col] === true || data[f.col] === "1")) miss.push("Declaration"); return; }
    if (f.col === "bank_acc2") { if (String(data.bank_acc2 ?? data.bank_acc ?? "") !== String(data.bank_acc ?? "")) miss.push("Confirm Account Number (does not match)"); return; }
    if (data[f.col] === undefined || data[f.col] === null || String(data[f.col]).trim() === "") miss.push(f.label);
  });
  return miss;
}

/* ---------- save sections ---------- */
async function writeSections(sequelize, r, { data = {}, rates, sections, blocked = {}, by, confirmDuplicateBank = false }) {
  const sets = [], rep = { id: r.id, by: String(by || "vendor") }, vals = {};
  SAVEABLE.forEach((f) => {
    if (!sections.includes(f.section) || blocked[f.key]) return;
    if (!Object.prototype.hasOwnProperty.call(data, f.col)) return;
    let v = normalize(f, data[f.col]);
    if (f.col === "bank_acc" && v !== null) v = String(v).replace(/\s/g, "");
    vals[f.col] = v;
    sets.push(`${f.col} = :${f.col}`); rep[f.col] = v;
  });
  // standard terms chune to purani custom terms hata do
  if (vals.terms_mode === "standard") {
    vals.terms = null; rep.terms = null;
    if (!sets.includes("terms = :terms")) sets.push("terms = :terms");
  }

  // ---- validate everything first (nothing is written if something is wrong) ----
  const errs = validateData(vals, { ...r, ...vals });
  const rateList = Array.isArray(rates) && sections.includes("rates") && !blocked.RC_ITEMS ? cleanRates(rates, errs) : null;
  if (errs.length) throw bad(errs.slice(0, 4).join("; "));

  if (vals.gstin) {
    const [[dupGst]] = await sequelize.query(
      `SELECT TOP 1 id, vendor_name FROM Vendor_Request
        WHERE UPPER(LTRIM(RTRIM(ISNULL(gstin,'')))) = :gstin
          AND id <> :id
          AND ISNULL(Export_Type, 0) < 3
          AND ISNULL(status, '') <> 'REJECTED'`,
      { replacements: { gstin: String(vals.gstin).trim().toUpperCase(), id: r.id } }
    );
    if (dupGst) throw bad(`GSTIN ${vals.gstin} is already registered with ${dupGst.vendor_name}`);
  }

  if (vals.bank_acc && !confirmDuplicateBank) {
    const [[dupBank]] = await sequelize.query(
      `SELECT TOP 1 id, vendor_name FROM Vendor_Request
        WHERE REPLACE(LTRIM(RTRIM(ISNULL(bank_acc,''))), ' ', '') = :acc
          AND id <> :id
          AND ISNULL(Export_Type, 0) < 3
          AND ISNULL(status, '') <> 'REJECTED'`,
      { replacements: { acc: String(vals.bank_acc).replace(/\s/g, ""), id: r.id } }
    );
    if (dupBank) throw bad(`DUP_BANK:${dupBank.vendor_name}`);
  }

  if (sets.length) {
    if (["gstin", "gst_type", "pan"].some((c) => c in rep && String(rep[c] ?? "") !== String(r[c] ?? ""))) sets.push("gst_verified = 0");
    if (["bank_acc", "bank_ifsc", "bank_holder"].some((c) => c in rep && String(rep[c] ?? "") !== String(r[c] ?? ""))) sets.push("bank_verified = 0");
    await sequelize.query(`UPDATE Vendor_Request SET ${sets.join(", ")}, modified_by = :by, modified_date = GETDATE() WHERE id = :id`, { replacements: rep });
  }
  if (rateList) {
    await sequelize.query(`DELETE FROM Vendor_Request_Rate WHERE request_id = :id`, { replacements: { id: r.id } });
    for (const x of rateList) {
      await sequelize.query(
        `INSERT INTO Vendor_Request_Rate (request_id,item_code,uom,hsn,rate,gst,moq,lead_days,disc) VALUES (:id,:item,:uom,:hsn,:rate,:gst,:moq,:lead,:disc)`,
        { replacements: { id: r.id, item: x.item_code, uom: x.uom, hsn: x.hsn, rate: x.rate, gst: x.gst, moq: x.moq, lead: x.lead_days, disc: x.disc } });
    }
    // jo item contract se hata diya, uska reorder plan bhi hata do
    await sequelize.query(
      `DELETE FROM Vendor_Request_Reorder WHERE request_id = :id ${rateList.length ? "AND item_code NOT IN (:codes)" : ""}`,
      { replacements: { id: r.id, codes: rateList.length ? rateList.map((x) => x.item_code) : [""] } });
  }
}

/* ---------- document upload ---------- */
async function storeDoc(sequelize, req, r, docKey, expiry, byName) {
  const f = VENDOR_FIELDS.find((x) => x.col === docKey && x.type === "file");
  if (!f) throw bad("Unknown document");
  let filePath = null, fileName = null;
  const file = req.files && (req.files.file || Object.values(req.files)[0]);
  if (file) {
    const folder = buildUploadPath({
      dealer: req.headers.compcode.split("-")[0].toUpperCase(),
      folder: "Vendor", dated: true, trailingSlash: true,
    });
    const up = await uploadImages({ VendorDocument: [file] }, folder, r.id, r.id, r.id);
    filePath = up?.[0]?.DOC_PATH || null;
    fileName = file.originalname || null;
    if (!filePath) throw bad("File upload failed");
  }
  const exp = expiry && /^\d{4}-\d{2}-\d{2}$/.test(expiry) ? expiry : null;
  const [[ex]] = await sequelize.query(`SELECT id FROM Vendor_Request_Doc WHERE request_id=:id AND doc_key=:k`, { replacements: { id: r.id, k: docKey } });
  if (!ex && !filePath) throw bad("Choose a file to upload");
  if (!ex) {
    await sequelize.query(`INSERT INTO Vendor_Request_Doc (request_id,doc_key,path,file_name,expiry,uploaded_by) VALUES (:id,:k,:p,:n,:e,:by)`,
      { replacements: { id: r.id, k: docKey, p: filePath, n: fileName, e: exp, by: byName || "vendor" } });
  } else {
    await sequelize.query(
      `UPDATE Vendor_Request_Doc SET ${filePath ? "path=:p, file_name=:n, uploaded_by=:by, uploaded_on=GETDATE()," : ""} expiry=:e WHERE id=:rid`,
      { replacements: { rid: ex.id, p: filePath, n: fileName, e: exp, by: byName || "vendor" } });
  }
  return f;
}
const docsWithUrls = (docs) => docs.map((d) => ({ ...d, path: fileUrl(d.path) }));

/* ---------- approvers ---------- */
async function startApproval(sequelize, r, status, byName, byEmp, note) {
  const m = await getMatrix(sequelize, r.Loc_Code);
  if (!m) throw bad("Vendor approval matrix is not set for this branch");
  await sequelize.query(`DELETE FROM Vendor_Request_Appr WHERE request_id = :id`, { replacements: { id: r.id } });
  for (let lvl = 1; lvl <= 4; lvl++) {
    await sequelize.query(`INSERT INTO Vendor_Request_Appr (request_id, level, empcode, status) VALUES (:id, :lvl, :emp, :st)`,
      { replacements: { id: r.id, lvl, emp: String(m[`approver${lvl}`]), st: lvl === 1 ? "PENDING" : "WAITING" } });
  }
  await sequelize.query(`UPDATE Vendor_Request SET status = :status, current_level = 1, fin_appr = NULL, submitted_on = GETDATE() WHERE id = :id`, { replacements: { id: r.id, status } });
  await addLog(sequelize, r.id, "Submitted for approval", note || "L1 → L2 → L3 → L4", byName, byEmp);
}

/* ---------- ledger on final approval ---------- */
async function createLedger(sequelize, r, docs, userName) {
  const [[tran]] = await sequelize.query(`SELECT ISNULL(MAX(Ledg_Code),0)+1 AS newCode FROM Ledg_Mst`);
  const code = tran.newCode;
  await sequelize.query(
    `INSERT INTO Ledg_Mst (Ledg_Code, Group_Code, Ledg_Name, Ledg_Abbr, Ledg_Add6, Loc_Code, Ledg_Add1, Ledg_Add2, State_Code,
        Ledg_Pan, GSTTYPE, GST_No, PARTYTYPE, Ledg_Email, Ledg_Pin, Ledg_Ph1, ServerId, Export_Type, MSME, ECC_No, Ledg_Class)
     VALUES (:code, :grp, :name, :abbr, :print, :loc, :a1, :a2, :state, :pan, :gstType, :gstin, :party, :email, :pin, :ph, 1, 1, :msme, :udyam, '21')`,
    {
      replacements: {
        code, grp: r.ledger_group || null, name: r.vendor_name, abbr: r.ledger_abbr || null, print: r.print_name || r.vendor_name,
        loc: r.Loc_Code, a1: r.address1 || null, a2: r.address2 || null, state: r.state || null, pan: r.pan || null,
        gstType: GST_TYPE_CODE[r.gst_type] ?? 0, gstin: r.gstin || null, party: PARTY_TYPE_CODE[r.party_type] ?? 0,
        email: r.email || null, pin: r.pin || null, ph: r.mobile || null, msme: r.msme === "Yes" ? 1 : 0, udyam: r.udyam_no || null
      }
    }
  );
  let sr = 1;
  for (const d of docs.filter((x) => x.path)) {
    await sequelize.query(`INSERT INTO DOC_UPLOAD (Doc_Type, TRAN_ID, SRNO, path, User_Name, Upload_Date, Export_Type) VALUES ('LEDG', :code, :sr, :path, :user, GETDATE(), '1')`,
      { replacements: { code: String(code), sr: String(sr++), path: d.path, user: userName || "" } });
  }
  return code;
}

/* =====================================================================
 *  VERIFICATION  (GST + Bank) – calls the existing APIs from the server
 * ===================================================================== */
// ---- GST : GetGstDetails (sandbox or GSP, whichever is configured) ----
async function callGstApi(comp, gstin, refresh) {
  let resp;
  try {
    const r = await axios.post(`${BASE_URL}${GST_API_PATH}`, { Gst_No: gstin, refresh: !!refresh }, { headers: { compcode: comp } });
    resp = r.data || {};
  } catch (e) {
    console.log("GST api failed:", e?.response?.data || e.message);
    throw bad("GST service is not responding right now. Please try again in a few minutes.");
  }
  const d = resp?.data?.data || resp;                 // sandbox => resp.data.data , GSP => resp
  if (!d || !d.gstin) throw bad("GST details not found for this GSTIN");
  return {
    active: String(d.sts || "").trim().toLowerCase() === "active",
    status: d.sts || "",
    legalName: d.lgnm || "",
    tradeName: d.tradeNam || "",
    gstin: String(d.gstin || "").toUpperCase(),
  };
}

// ---- Bank : ValidateIdtoAi first, falls back to validate(option 13) – same as the employee page ----
async function callBankApi(comp, acc, ifsc) {
  const headers = { compcode: comp };
  let out = null;
  try {
    const res = await axios.post(`${BASE_URL}${BANK_API_PRIMARY}`,
      { api_name: "bank_verification", payload: { account_number: acc, ifsc_code: ifsc }, refresh: false }, { headers });
    const result = res?.data?.data?.result;
    if (result?.account_status === "INVALID") {
      return { success: false, message: `Account is INVALID${result.account_status_code ? " (" + result.account_status_code + ")" : ""}` };
    }
    if (res.status !== 200 || res?.data?.data?.status !== "success") throw new Error("Primary API returned invalid response");
    out = { success: result?.account_status === "VALID", name: result?.name_at_bank || "", ifsc: result?.ifsc_details || {}, message: res?.data?.message };
  } catch (primaryErr) {
    console.log("Bank primary failed → secondary:", primaryErr?.response?.data || primaryErr.message);
    try {
      const res = await axios.post(`${BASE_URL}${BANK_API_SECONDARY}`, { option: 13, Ifsc: ifsc, account_number: acc }, { headers });
      const d = res?.data?.data || {};
      const exists = d.account_exists === true || d.account_exists === 1 || d.account_exists === "true";
      out = { success: exists, name: d.name_at_bank || "", ifsc: {}, message: d.message };
    } catch (secErr) {
      console.log("Bank secondary failed:", secErr?.response?.data || secErr.message);
      const msg = secErr?.response?.data?.error;
      throw bad(typeof msg === "string" ? msg : "Both bank verification services failed. Please try again later.");
    }
  }
  if (out.success && !out.name) {          // name missing -> read it from the DB (ShowAccountVerifyData)
    try {
      const s = await axios.post(`${BASE_URL}${BANK_API_SHOW}`, { Ifsc: ifsc, account_number: acc }, { headers });
      if (s?.data?.Status === "true" && s?.data?.Result?.[0]) out.name = s.data.Result[0].name_at_bank || "";
    } catch (e) { /* name optional */ }
  }
  return out;
}

const nameMatches = (a, b) => {
  const SKIP = ["PVT", "LTD", "LIMITED", "PRIVATE", "THE", "AND", "LLP", "COMPANY"];
  const tok = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !SKIP.includes(w));
  const A = tok(a), B = tok(b);
  if (!A.length || !B.length) return true;
  return A.some((w) => B.includes(w));
};

/* =====================================================================
 *  1. LIST + MASTERS
 * ===================================================================== */
exports.getVendorList = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const { DateFrom, DateTo, loc_code } = req.body;
    const locs = locList(loc_code);
    const emp = String(req.headers.empcode || "");
    const [rows] = await sequelize.query(
      `SELECT r.id, r.vendor_code, r.vendor_name, r.kind, r.source, r.status, r.vendor_type, r.vendor_category,
              r.city, r.msme, r.contact_person, r.mobile, r.email, r.gst_type, r.gst_verified, r.bank_verified,
              CASE WHEN ISNULL(r.bank_acc,'') <> '' THEN 1 ELSE 0 END AS has_bank,
              CONVERT(VARCHAR(10), r.rc_to, 23) AS rc_to, r.current_level, r.created_date, r.created_by,
              (SELECT COUNT(*) FROM Vendor_Request_Rate x WHERE x.request_id = r.id) AS items_count,
              a.empcode AS waiting_emp,
              (SELECT TOP 1 CONCAT(e.EMPFIRSTNAME,' ',e.EMPLASTNAME) FROM employeemaster e
                WHERE e.empcode COLLATE DATABASE_DEFAULT = a.empcode COLLATE DATABASE_DEFAULT) AS waiting_name
         FROM Vendor_Request r
         LEFT JOIN Vendor_Request_Appr a ON a.request_id = r.id AND a.level = r.current_level AND a.status = 'PENDING'
        WHERE ISNULL(r.Export_Type,0) < 3
          AND CAST(r.created_date AS DATE) BETWEEN :from AND :to
          ${locs.length ? "AND r.Loc_Code IN (:locs)" : ""}
        ORDER BY r.created_date DESC`,
      { replacements: { from: DateFrom || "1900-01-01", to: DateTo || "2999-12-31", locs: locs.length ? locs : [0] } }
    );
    rows.forEach((r) => { r.waiting_for_me = !!r.waiting_emp && String(r.waiting_emp) === emp; });
    done(res, { Status: true, Result: rows });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.getVendorMasters = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const m = await getMasters(sequelize);
    const [branches] = await sequelize.query(`SELECT Godw_Code AS value, Godw_Name AS label FROM Godown_mst WHERE ISNULL(Export_Type,0) < 3`);
    const rights = await getRights(sequelize);
    done(res, { ...m, branches, rights, fields: VENDOR_FIELDS, sections: VENDOR_SECTIONS, rules: RULES });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

/* =====================================================================
 *  2. ADD VENDOR – link / manual / local
 * ===================================================================== */
async function logVendorRawData(sequelize, id) {
  try {
    if (!id) return;
    await sequelize.query(
      `INSERT INTO Vendor_Raw_Data (
          id, kind, source, status, Loc_Code, token, token_expiry, invite_remarks,
          vendor_name, vendor_code, contact_person, mobile, email, payment_terms,
          address1, gst_type, created_by, created_by_name,
          request_id, item_code, uom, hsn, rate, gst, moq, lead_days, disc,
          reorder_item_code, qty, freq_days, reorder_loc_code, next_date, active,
          doc_key, path, file_name, expiry, uploaded_by,
          level, empcode, appr_status,
          action, note, by_name, by_empcode, log_level
       )
       SELECT
          VR.id, VR.kind, VR.source, VR.status, VR.Loc_Code, VR.token, VR.token_expiry, VR.invite_remarks,
          VR.vendor_name, VR.vendor_code, VR.contact_person, VR.mobile, VR.email, VR.payment_terms,
          VR.address1, VR.gst_type, VR.created_by, VR.created_by_name,
          VRR.request_id, VRR.item_code, VRR.uom, VRR.hsn, VRR.rate, VRR.gst, VRR.moq, VRR.lead_days, VRR.disc,
          VRO.item_code, VRO.qty, VRO.freq_days, VRO.loc_code, VRO.next_date, VRO.active,
          VRD.doc_key, VRD.path, VRD.file_name, VRD.expiry, VRD.uploaded_by,
          VRA.level, VRA.empcode, VRA.status,
          VRL.action, VRL.note, VRL.by_name, VRL.by_empcode, VRL.level
       FROM Vendor_Request VR
       LEFT JOIN Vendor_Request_Rate VRR ON VRR.request_id = VR.id
       LEFT JOIN Vendor_Request_Reorder VRO ON VRO.request_id = VR.id AND (VRR.item_code IS NULL OR VRO.item_code = VRR.item_code)
       OUTER APPLY (
           SELECT TOP 1 doc_key, path, file_name, expiry, uploaded_by
           FROM Vendor_Request_Doc
           WHERE request_id = VR.id
           ORDER BY id DESC
       ) VRD
       OUTER APPLY (
           SELECT TOP 1 level, empcode, status
           FROM Vendor_Request_Appr
           WHERE request_id = VR.id
           ORDER BY level DESC
       ) VRA
       OUTER APPLY (
           SELECT TOP 1 action, note, by_name, by_empcode, level
           FROM Vendor_Request_Log
           WHERE request_id = VR.id
           ORDER BY id DESC
       ) VRL
       WHERE VR.id = :id`,
      { replacements: { id } }
    );
  } catch (e) {
    console.error("logVendorRawData error:", e.message);
  }
}

async function insertBase(sequelize, p) {
  const [[row]] = await sequelize.query(
    `INSERT INTO Vendor_Request
       (kind, source, status, Loc_Code, token, token_expiry, invite_remarks, vendor_name, contact_person, mobile, email,
        payment_terms, address1, gst_type, created_by, created_by_name)
     OUTPUT INSERTED.id AS id
     VALUES (:kind, :source, :status, :loc, :token, DATEADD(DAY, :tokenDays, GETDATE()), :remarks, :name, :contact, :mobile, :email,
             :pay, :addr, :gst, :by, :byName)`,
    {
      replacements: {
        kind: p.kind, source: p.source, status: p.status, loc: p.loc, token: p.token || null, tokenDays: TOKEN_DAYS,
        remarks: p.remarks || null, name: p.name, contact: p.contact || null, mobile: p.mobile || null, email: p.email || null,
        pay: p.pay || null, addr: p.addr || null, gst: p.gst || null, by: p.by, byName: p.byName || null
      }
    }
  );
  return row.id;
}

// A. Send form link  (WhatsApp OR Email – not both together)
exports.createVendorLink = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const b = req.body;
    const name = String(b.vendor_name || "").trim();
    const loc = parseInt(b.loc_code, 10);
    const channel = b.channel || (b.send_whatsapp && !b.send_email ? "whatsapp" : b.send_email && !b.send_whatsapp ? "email" : "");
    const contact = String(b.contact_person || "").trim();
    const remarks = String(b.remarks || "").trim();
    const mobile = toMobile(b.mobile);
    const email = String(b.email || "").trim();

    checkName(name);
    if (!loc) throw bad("Please select a branch");
    if (contact && !new RegExp(RULES.contact_person.re).test(contact)) throw bad("Contact person " + RULES.contact_person.msg);
    if (remarks.length > 200) throw bad("Remarks can be at most 200 characters");
    if (!["whatsapp", "email"].includes(channel)) throw bad("Select how to send the link – WhatsApp or Email");
    if (channel === "whatsapp" && !mobile) throw bad("Enter a valid 10-digit mobile number (starting with 6, 7, 8 or 9)");
    if (channel === "email" && !isEmail(email)) throw bad("Enter a valid email address");
    if (!(await getMatrix(sequelize, loc))) throw bad("Vendor approval matrix is not set for this branch. Please set it first.");

    const token = crypto.randomBytes(32).toString("hex");
    const id = await insertBase(sequelize, {
      kind: "REGISTERED", source: "LINK", status: "INVITED", loc, token, remarks,
      name, contact, mobile: mobile || null, email: isEmail(email) ? email : null,
      by: req.headers.empcode, byName: req.headers.name,
    });
    await addLog(sequelize, id, "Vendor created – registration link generated", remarks, req.headers.name, req.headers.empcode);

    const link = vendorLink(req.headers.compcode, token);
    const company = await companyName(sequelize);
    const sent = { whatsapp: false, email: false };
    if (channel === "whatsapp") sent.whatsapp = await wa(req.headers.compcode, mobile, WA_INVITE, [name, link, company]);
    else sent.email = await mailLink(email, name, company, link);

    await addLog(sequelize, id, "Registration link sent",
      `${channel === "whatsapp" ? "WhatsApp" : "Email"}: ${sent[channel] ? "sent" : "FAILED"}`, req.headers.name, req.headers.empcode);
    await logVendorRawData(sequelize, id);
    done(res, { id, link, sent, channel, Message: "Vendor created and link sent" });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.resendVendorLink = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const { id } = req.body;
    const r = await getRequest(sequelize, id);
    const channel = req.body.channel || (req.body.send_whatsapp && !req.body.send_email ? "whatsapp" : "email");
    if (!["whatsapp", "email"].includes(channel)) throw bad("Select WhatsApp or Email");
    if (r.source !== "LINK" || r.status !== "INVITED") throw bad("Link can be resent only while the vendor has not submitted");
    const mobile = toMobile(r.mobile);
    if (channel === "whatsapp" && !mobile) throw bad("No valid mobile number saved for this vendor");
    if (channel === "email" && !isEmail(r.email)) throw bad("No valid email saved for this vendor");

    const token = r.token || crypto.randomBytes(32).toString("hex");
    await sequelize.query(`UPDATE Vendor_Request SET token=:token, token_expiry=DATEADD(DAY,:d,GETDATE()) WHERE id=:id`, { replacements: { token, d: TOKEN_DAYS, id } });
    const link = vendorLink(req.headers.compcode, token), company = await companyName(sequelize);
    const sent = { whatsapp: false, email: false };
    if (channel === "whatsapp") sent.whatsapp = await wa(req.headers.compcode, mobile, WA_INVITE, [r.vendor_name, link, company]);
    else sent.email = await mailLink(r.email, r.vendor_name, company, link);
    await addLog(sequelize, id, "Registration link resent", `${channel === "whatsapp" ? "WhatsApp" : "Email"}: ${sent[channel] ? "sent" : "FAILED"}`, req.headers.name, req.headers.empcode);
    done(res, { link, sent, channel });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

// B. Fill details myself
exports.createVendorManual = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const name = String(req.body.vendor_name || "").trim(), loc = parseInt(req.body.loc_code, 10);
    checkName(name);
    if (!loc) throw bad("Please select a branch");
    if (!(await getMatrix(sequelize, loc))) throw bad("Vendor approval matrix is not set for this branch. Please set it first.");
    const id = await insertBase(sequelize, { kind: "REGISTERED", source: "MANUAL", status: "DRAFT", loc, name, by: req.headers.empcode, byName: req.headers.name });
    await addLog(sequelize, id, "Vendor created (fill details myself)", null, req.headers.name, req.headers.empcode);
    await logVendorRawData(sequelize, id);
    done(res, { id });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

// C. Quick local supplier
exports.createLocalSupplier = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const b = req.body;
    const name = String(b.vendor_name || "").trim(), loc = parseInt(b.loc_code, 10);
    const mobile = toMobile(b.mobile);
    const address = String(b.address1 || "").trim();
    checkName(name);
    if (!mobile) throw bad("Enter a valid 10-digit mobile number (starting with 6, 7, 8 or 9)");
    if (!loc) throw bad("Please select a branch");
    if (address.length > 150) throw bad("Area / Address can be at most 150 characters");

    // item rows: item + rate must come together, no duplicates, rate > 0
    const errs = [], seen = new Set(), rates = [];
    (b.rates || []).forEach((r, i) => {
      const hasItem = !!r.item_code, hasRate = r.rate !== "" && r.rate !== undefined && r.rate !== null;
      if (!hasItem && !hasRate) return;
      if (!hasItem) { errs.push(`Row ${i + 1}: select an item`); return; }
      if (!hasRate || !(Number(r.rate) > 0)) { errs.push(`Row ${i + 1}: enter a rate greater than 0`); return; }
      if (seen.has(String(r.item_code))) { errs.push(`Row ${i + 1}: item is added twice`); return; }
      seen.add(String(r.item_code)); rates.push(r);
    });
    if (errs.length) throw bad(errs.slice(0, 3).join("; "));

    const id = await insertBase(sequelize, {
      kind: "LOCAL", source: "QUICK", status: "ACTIVE", loc, name, contact: name, mobile,
      pay: b.payment_terms || "Weekly cash", addr: address || null, gst: "Unregistered", by: req.headers.empcode, byName: req.headers.name,
    });
    await sequelize.query(`UPDATE Vendor_Request SET vendor_type='Service Provider', fin_appr=1, tds_section='Not applicable' WHERE id=:id`, { replacements: { id } });
    for (const r of rates) {
      await sequelize.query(`INSERT INTO Vendor_Request_Rate (request_id,item_code,rate,gst,moq,lead_days,disc) VALUES (:id,:item,:rate,0,1,1,0)`,
        { replacements: { id, item: String(r.item_code), rate: Number(r.rate) } });
    }
    await addLog(sequelize, id, "Added as local supplier (quick entry)", `${rates.length} item rate(s)`, req.headers.name, req.headers.empcode);
    await logVendorRawData(sequelize, id);
    done(res, { id });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

/* =====================================================================
 *  3. DETAIL + SAVE
 * ===================================================================== */
exports.getVendorById = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const emp = String(req.headers.empcode || "");
    const r = cleanRow(await getRequest(sequelize, req.body.id));
    const token = r.token, tokenExpiry = r.token_expiry;
    delete r.token;
    const approvalsAll = await getApprovals(sequelize, r.id);
    const perms = permsFor(r, approvalsAll, emp);
    // L4 sees everything; others only their own remarks / audit entries
    const approvals = approvalsAll.map((a) => (perms.isL4 || String(a.empcode) === emp ? a : { ...a, remark: null }));
    const rates = await getRates(sequelize, r.id);
    const docs = (await getDocs(sequelize, r.id)).map((d) => ({ ...d, path: fileUrl(d.path) }));
    const rights = await getRights(sequelize);
    const reorders = await getReorders(sequelize, r.id);
    const [logAll] = await sequelize.query(
      `SELECT action, note, by_name, by_empcode, level, at FROM Vendor_Request_Log WHERE request_id = :id ORDER BY at DESC, id DESC`, { replacements: { id: r.id } });
    const log = (perms.isL4 ? logAll : logAll.filter((l) => String(l.by_empcode || "") === emp)).map(({ by_empcode, ...rest }) => rest);
    r.bank_acc2 = r.bank_acc;
    // vendor ka form link (sirf jab tak vendor ne submit nahi kiya). Screen pe kise dikhana hai wo user-rights se decide hota hai
    const formLink = r.source === "LINK" && r.status === "INVITED" && token ? vendorLink(req.headers.compcode, token) : null;
    const formExpired = !!formLink && !!tokenExpiry && new Date(tokenExpiry) < new Date();
    done(res, { Result: r, rates, docs, approvals, log, perms, rights, reorders, formLink, formExpired });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.saveVendorSections = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const r = await getRequest(sequelize, req.body.id);
    const p = permsFor(r, await getApprovals(sequelize, r.id), req.headers.empcode);
    const sections = r.status === "ACTIVE" && req.body.editMode ? ALL_SECTIONS : p.edit;
    if (!sections.length) throw bad("You cannot edit this vendor right now");
    // approver / creator: IsDisabled is ignored (it is only for the vendor link) => blocked = {}
    await writeSections(sequelize, r, { data: req.body.data, rates: req.body.rates, sections, by: req.headers.empcode, confirmDuplicateBank: !!req.body.confirmDuplicateBank });
    if (p.isApprover && r.status === "FILLED_BY_VENDOR")
      await sequelize.query(`UPDATE Vendor_Request SET status='PENDING_APPROVAL' WHERE id=:id`, { replacements: { id: r.id } });
    await addLog(sequelize, r.id, r.status === "ACTIVE" && req.body.editMode ? "Vendor details edited" : "Details saved", sections.join(", "), req.headers.name, req.headers.empcode, p.level);
    await logVendorRawData(sequelize, r.id);
    done(res, { Message: "Saved" });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

/* ---------- item reorder plan (set once, PO banate waqt use hota hai) ---------- */
exports.saveVendorReorder = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const b = req.body;
    const r = await getRequest(sequelize, b.id);
    const p = permsFor(r, await getApprovals(sequelize, r.id), req.headers.empcode);
    if (!p.canReorder) throw bad("You cannot set reorder for this vendor right now");
    const item = String(b.item_code || "").trim(), qty = Number(b.qty), days = parseInt(b.freq_days, 10);
    const loc = parseInt(b.loc_code, 10) || r.Loc_Code, next = String(b.next_date || ""), active = b.active === false || b.active === 0 ? 0 : 1;
    if (!item) throw bad("Select an item");
    const [[has]] = await sequelize.query(`SELECT TOP 1 1 AS x FROM Vendor_Request_Rate WHERE request_id=:id AND item_code=:i`, { replacements: { id: r.id, i: item } });
    if (!has) throw bad("Save this item in Item Rates first");
    if (!(qty > 0)) throw bad("Quantity must be greater than 0");
    if (!(days >= 1 && days <= 365)) throw bad("Frequency must be between 1 and 365 days");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) throw bad("Select the first order date");
    const [[ex]] = await sequelize.query(`SELECT id FROM Vendor_Request_Reorder WHERE request_id=:id AND item_code=:i`, { replacements: { id: r.id, i: item } });
    const rep = { id: r.id, i: item, q: qty, d: days, l: loc, n: next, a: active, by: String(req.headers.empcode || "") };
    if (ex) await sequelize.query(`UPDATE Vendor_Request_Reorder SET qty=:q, freq_days=:d, loc_code=:l, next_date=:n, active=:a, modified_by=:by, modified_date=GETDATE() WHERE id=${Number(ex.id)}`, { replacements: rep });
    else await sequelize.query(`INSERT INTO Vendor_Request_Reorder (request_id,item_code,qty,freq_days,loc_code,next_date,active,created_by) VALUES (:id,:i,:q,:d,:l,:n,:a,:by)`, { replacements: rep });
    await addLog(sequelize, r.id, "Reorder plan saved", `Item ${item} · ${qty} every ${days} day(s)`, req.headers.name, req.headers.empcode, p.level);
    await logVendorRawData(sequelize, r.id);
    done(res, { reorders: await getReorders(sequelize, r.id) });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.deleteVendorReorder = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const r = await getRequest(sequelize, req.body.id);
    const p = permsFor(r, await getApprovals(sequelize, r.id), req.headers.empcode);
    if (!p.canReorder) throw bad("You cannot change reorder for this vendor right now");
    const item = String(req.body.item_code || "").trim();
    await sequelize.query(`DELETE FROM Vendor_Request_Reorder WHERE request_id=:id AND item_code=:i`, { replacements: { id: r.id, i: item } });
    await addLog(sequelize, r.id, "Reorder plan removed", `Item ${item}`, req.headers.name, req.headers.empcode, p.level);
    await logVendorRawData(sequelize, r.id);
    done(res, { reorders: await getReorders(sequelize, r.id) });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.verifyGst = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const r = await getRequest(sequelize, req.body.id);
    const p = permsFor(r, await getApprovals(sequelize, r.id), req.headers.empcode);
    if (!p.edit.includes("statutory")) throw bad("Only the Statutory approver can verify GST");
    const g = String(r.gstin || "").trim().toUpperCase();
    if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) throw bad("GSTIN format is not valid (15 characters, e.g. 27ABCDE1234F1Z5). Save the GSTIN first.");
    if (r.pan && g.slice(2, 12) !== String(r.pan).toUpperCase()) throw bad("PAN does not match the GSTIN (characters 3–12)");

    const api = await callGstApi(req.headers.compcode, g, !!r.gst_verified);
    if (!api.active) throw bad(`GSTIN is not active on the GST portal${api.status ? " (status: " + api.status + ")" : ""}`);

    await sequelize.query(
      `UPDATE Vendor_Request SET gst_verified=1, gst_verified_on=GETDATE(), gst_verified_by=:by,
              pan = ISNULL(NULLIF(pan,''), :pan), trade_name = ISNULL(NULLIF(trade_name,''), :trade) WHERE id=:id`,
      { replacements: { id: r.id, by: String(req.headers.empcode), pan: g.slice(2, 12), trade: api.tradeName || null } });
    await sequelize.query(`UPDATE Vendor_Request SET status='PENDING_APPROVAL' WHERE id=:id AND status='FILLED_BY_VENDOR'`, { replacements: { id: r.id } });
    await addLog(sequelize, r.id, "GST verified", `GSTIN ${g} · ${api.legalName || "-"} · ${api.status}`, req.headers.name, req.headers.empcode, p.level);
    done(res, { Message: `GST verified – ${api.legalName || g}` });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.verifyBank = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const r = await getRequest(sequelize, req.body.id);
    const p = permsFor(r, await getApprovals(sequelize, r.id), req.headers.empcode);
    if (!p.edit.includes("bank")) throw bad("Only the Bank approver can verify the account");
    if (!r.bank_holder || !r.bank_acc || !r.bank_ifsc) throw bad("Save account holder, account number and IFSC first");
    const ifsc = String(r.bank_ifsc).trim().toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw bad("IFSC format is not valid (e.g. HDFC0001234)");

    const api = await callBankApi(req.headers.compcode, String(r.bank_acc).trim(), ifsc);
    if (!api.success) throw bad(api.message || "Bank account verification failed");
    if (api.name && !nameMatches(r.bank_holder, api.name))
      throw bad(`Name at bank (${api.name}) does not match Account Holder Name (${r.bank_holder}). Please correct and verify again.`);

    const i = api.ifsc || {};
    await sequelize.query(
      `UPDATE Vendor_Request SET bank_verified=1, bank_verified_on=GETDATE(), bank_verified_by=:by,
              bank_name = ISNULL(NULLIF(bank_name,''), :bn), bank_branch = ISNULL(NULLIF(bank_branch,''), :br), bank_micr = ISNULL(NULLIF(bank_micr,''), :mi)
        WHERE id=:id`,
      { replacements: { id: r.id, by: String(req.headers.empcode), bn: i.bank || null, br: i.branch || null, mi: i.micr ? String(i.micr).slice(0, 9) : null } });
    await sequelize.query(`UPDATE Vendor_Request SET status='PENDING_APPROVAL' WHERE id=:id AND status='FILLED_BY_VENDOR'`, { replacements: { id: r.id } });
    await addLog(sequelize, r.id, "Bank account verified", `Name at bank: ${api.name || "not returned"}`, req.headers.name, req.headers.empcode, p.level);
    done(res, { Message: `Account verified${api.name ? " – " + api.name : ""}` });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.uploadVendorDoc = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const r = await getRequest(sequelize, req.body.id);
    const p = permsFor(r, await getApprovals(sequelize, r.id), req.headers.empcode);
    const f = fieldByCol(req.body.doc_key);
    if (!f || !p.edit.includes(f.section)) throw bad("You cannot upload this document right now");
    await storeDoc(sequelize, req, r, req.body.doc_key, req.body.expiry, req.headers.name);
    await addLog(sequelize, r.id, `Document updated – ${f.label}`, null, req.headers.name, req.headers.empcode, p.level);
    await logVendorRawData(sequelize, r.id);
    done(res, { docs: docsWithUrls(await getDocs(sequelize, r.id)) });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.deleteVendorDoc = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const r = await getRequest(sequelize, req.body.id);
    const p = permsFor(r, await getApprovals(sequelize, r.id), req.headers.empcode);
    const f = fieldByCol(req.body.doc_key);
    if (!f || !p.edit.includes(f.section)) throw bad("You cannot remove this document right now");
    await sequelize.query(`DELETE FROM Vendor_Request_Doc WHERE request_id=:id AND doc_key=:k`, { replacements: { id: r.id, k: f.col } });
    await addLog(sequelize, r.id, `Document removed – ${f.label}`, null, req.headers.name, req.headers.empcode, p.level);
    await logVendorRawData(sequelize, r.id);
    done(res, { docs: docsWithUrls(await getDocs(sequelize, r.id)) });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

/* =====================================================================
 *  4. SUBMIT + APPROVE / REJECT / SEND BACK
 * ===================================================================== */
exports.submitVendor = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const r = await getRequest(sequelize, req.body.id);
    const p = permsFor(r, await getApprovals(sequelize, r.id), req.headers.empcode);
    if (!p.canSubmit) throw bad("This vendor cannot be submitted now");
    const miss = missingFor({
      data: { ...r, bank_acc2: r.bank_acc }, rates: await getRates(sequelize, r.id), docs: await getDocs(sequelize, r.id),
      rights: await getRights(sequelize), sections: ALL_SECTIONS, skipDisabled: false,
    });
    if (miss.length) throw bad("Complete these first: " + miss.join(", "));
    await startApproval(sequelize, r, "PENDING_APPROVAL", req.headers.name, req.headers.empcode);
    await notifyLevels(sequelize, req.headers.compcode, r, [1], WA_TURN, req.headers.empcode);
    await logVendorRawData(sequelize, r.id);
    done(res, { Message: "Sent for approval" });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.actOnVendor = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const { id, action, remark } = req.body;
    if (!["approve", "reject", "sendback"].includes(action)) throw bad("Invalid action");
    if (action !== "approve" && !String(remark || "").trim()) throw bad("Please write a remark so the requester knows why");
    const r = await getRequest(sequelize, id);
    const p = permsFor(r, await getApprovals(sequelize, r.id), req.headers.empcode);
    if (!p.isApprover) throw bad("This request is not waiting for you");
    const lvl = p.level;
    if (lvl === 4 && action === "sendback") throw bad("Final approver can only approve or reject");
    const rem = String(remark || "").trim() || null;
    const who = [req.headers.name, req.headers.empcode];

    if (action === "approve") {
      const rates = await getRates(sequelize, r.id), docs = await getDocs(sequelize, r.id);
      // L1 must also have Basic Info complete (the vendor may have left it blank)
      const sections = lvl === 4 ? ALL_SECTIONS : approverSections(lvl);
      const miss = missingFor({ data: { ...r, bank_acc2: r.bank_acc }, rates, docs, rights: await getRights(sequelize), sections, skipDisabled: false });
      if (lvl === 1 && r.gst_type && r.gst_type !== "Unregistered" && !r.gst_verified) miss.push("GST verification");
      if ((lvl === 2 || lvl === 4) && r.bank_acc && !r.bank_verified) miss.push("Bank account verification");
      if (miss.length) throw bad("Complete these before approving: " + miss.join(", "));

      if (lvl < 4) {
        await sequelize.query(`UPDATE Vendor_Request_Appr SET status='APPROVED', remark=:rem, action_date=GETDATE() WHERE request_id=:id AND level=:lvl`, { replacements: { id: r.id, lvl, rem } });
        await sequelize.query(`UPDATE Vendor_Request_Appr SET status='PENDING' WHERE request_id=:id AND level=:n`, { replacements: { id: r.id, n: lvl + 1 } });
        await sequelize.query(`UPDATE Vendor_Request SET status='PENDING_APPROVAL', current_level=:n WHERE id=:id`, { replacements: { id: r.id, n: lvl + 1 } });
        await addLog(sequelize, r.id, `Approved – L${lvl} ${LEVEL_NAME[lvl]}`, rem, ...who, lvl);
        await notifyLevels(sequelize, req.headers.compcode, r, [lvl + 1], WA_TURN, req.headers.empcode);
      } else {
        const ledg = await createLedger(sequelize, r, docs, req.headers.name);
        await sequelize.query(`UPDATE Vendor_Request_Appr SET status='APPROVED', remark=:rem, action_date=GETDATE() WHERE request_id=:id AND level=4`, { replacements: { id: r.id, rem } });
        await sequelize.query(`UPDATE Vendor_Request SET status='ACTIVE', current_level=0, fin_appr=1, ledg_code=:l WHERE id=:id`, { replacements: { id: r.id, l: ledg } });
        await addLog(sequelize, r.id, "Final approval – vendor activated", `Ledger code ${ledg}${rem ? " · " + rem : ""}`, ...who, 4);
      }
    } else if (action === "reject") {
      await sequelize.query(`UPDATE Vendor_Request_Appr SET status='REJECTED', remark=:rem, action_date=GETDATE() WHERE request_id=:id AND level=:lvl`, { replacements: { id: r.id, lvl, rem } });
      await sequelize.query(`UPDATE Vendor_Request SET status='REJECTED', current_level=0, fin_appr=0 WHERE id=:id`, { replacements: { id: r.id } });
      await addLog(sequelize, r.id, `Rejected – L${lvl} ${LEVEL_NAME[lvl]}`, rem, ...who, lvl);
    } else {
      await sequelize.query(`UPDATE Vendor_Request_Appr SET status='SENT_BACK', remark=:rem, action_date=GETDATE() WHERE request_id=:id AND level=:lvl`, { replacements: { id: r.id, lvl, rem } });
      await sequelize.query(`UPDATE Vendor_Request SET status='SENT_BACK', current_level=0 WHERE id=:id`, { replacements: { id: r.id } });
      await addLog(sequelize, r.id, `Sent back for correction – L${lvl}`, rem, ...who, lvl);
    }
    await logVendorRawData(sequelize, r.id);
    done(res, { Message: action === "approve" ? "Approved successfully" : action === "reject" ? "Rejected" : "Sent back for correction" });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.setVendorActive = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const { id, active } = req.body;
    const r = await getRequest(sequelize, id);
    if (!["ACTIVE", "INACTIVE"].includes(r.status)) throw bad("Only active / inactive vendors can be changed");
    const [[isL4]] = await sequelize.query(`SELECT 1 AS x FROM Vendor_Appr_Matrix WHERE Loc_Code=:loc AND approver4=:e`, { replacements: { loc: r.Loc_Code, e: String(req.headers.empcode) } });
    if (!isL4) throw bad("Only the final approver (L4) can activate / deactivate a vendor");
    await sequelize.query(`UPDATE Vendor_Request SET status=:s WHERE id=:id`, { replacements: { id, s: active ? "ACTIVE" : "INACTIVE" } });
    await addLog(sequelize, id, active ? "Vendor re-activated" : "Vendor deactivated", null, req.headers.name, req.headers.empcode);
    await logVendorRawData(sequelize, id);
    done(res, {});
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

/* =====================================================================
 *  VENDOR FORM HTML (public page)
 *  Colours: header #193A69, b600 #2563eb, off #f3f8fc, border #b5bfcb,
 *           save #4ade80, exit #ef4444, black #0f172a
 * ===================================================================== */
const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Inter',Arial,sans-serif;background:#e9f0f8;color:#0f172a;font-size:16px}
.page{max-width:1140px;margin:auto;padding:24px 16px}
.top{background:linear-gradient(90deg,#193A69,#2563eb);color:#fff;border-radius:20px 20px 0 0;padding:22px 30px}
.top h1{font-size:26px;font-weight:700}.top small{color:#dbe7fb;font-size:15px}
.main{background:#f3f8fc;border-radius:0 0 20px 20px;padding:26px;border:1px solid #d5dde8;border-top:0;box-shadow:0 18px 35px -10px rgba(25,58,105,.18)}
.hello{font-size:16px;color:#334155;margin-bottom:18px;line-height:1.5}
.rq{color:#ef4444}
.tabs{display:flex;gap:4px;overflow-x:auto;border-bottom:2px solid #d5dde8;margin-bottom:20px}
.tab{white-space:nowrap;display:flex;align-items:center;gap:9px;padding:14px 18px;font-size:16px;font-weight:600;border:0;border-bottom:4px solid transparent;background:none;color:#64748b;cursor:pointer}
.tab.on{border-color:#193A69;color:#193A69}
.tab i{font-style:normal;width:26px;height:26px;border-radius:50%;background:#dbe5f1;font-size:13px;display:flex;align-items:center;justify-content:center}
.tab.on i{background:#193A69;color:#fff}
.tab.done i{background:#4ade80;color:#0f172a}
.card{background:#fff;border-radius:16px;padding:24px 28px;margin-bottom:22px;border:1px solid #d5dde8;box-shadow:0 6px 16px -6px rgba(25,58,105,.12)}
.card h2{font-size:19px;font-weight:700;color:#193A69;margin-bottom:18px;padding-bottom:12px;border-bottom:3px solid #2563eb}
.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px 24px;align-items:start}
.fg{display:flex;flex-direction:column;min-width:0}.span2{grid-column:span 2}.span4{grid-column:span 4}
.fg label{font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.3px;color:#193A69;margin-bottom:6px}
.fg input,.fg select,.fg textarea{padding:12px 14px;border-radius:12px;border:1.5px solid #b5bfcb;font-size:16px;font-weight:500;background:#fff;color:#0f172a;font-family:inherit}
.fg input:focus,.fg select:focus,.fg textarea:focus{outline:none;border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.18)}
.fg input:disabled,.fg select:disabled,.fg textarea:disabled{background:#f3f8fc;color:#94a3b8}
.chk{display:flex;gap:10px;align-items:flex-start;font-size:16px;margin-top:6px}.chk input{margin-top:3px;width:18px;height:18px;accent-color:#193A69}
.err{color:#ef4444;font-size:13px;margin-top:3px}
.note{font-size:15px;color:#64748b;padding:6px 0}
table{width:100%;border-collapse:collapse;font-size:15px}
th{background:#f3f8fc;text-align:left;padding:10px;font-size:13px;color:#193A69;text-transform:uppercase}td{padding:8px 10px;border-top:1px solid #e2e8f0;vertical-align:middle}
.tw{overflow-x:auto;border:1px solid #d5dde8;border-radius:12px}.tw table{min-width:800px}
td input,td select{width:100%;padding:9px 10px;border:1.5px solid #b5bfcb;border-radius:12px;font-size:15px}
.btn{background:#193A69;color:#fff;border:0;padding:13px 30px;border-radius:40px;font-size:16px;font-weight:600;cursor:pointer}
.btn:hover{background:#2563eb}.btn:disabled{background:#b5bfcb;cursor:not-allowed}
.btn.light{background:#e6edf5;color:#193A69}.btn.light:hover{background:#d5e0ee}.btn.sm{padding:8px 16px;font-size:14px}
.btn.x{background:none;color:#ef4444;padding:4px 8px}.btn.x:hover{background:#fdecec}
.bar{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;margin-top:24px}
.pill{padding:3px 12px;border-radius:20px;font-size:13px;font-weight:600}.pill.ok{background:#e6faee;color:#166534}.pill.no{background:#eef2f7;color:#475569}
.box{border-radius:12px;padding:14px 18px;font-size:16px;margin-bottom:14px}
.box.g{background:#e6faee;border:1px solid #b7efcb;color:#166534}.box.r{background:#fdecec;border:1px solid #f9c5c5;color:#b91c1c}
.box ul{margin:6px 0 0 22px}
#msg{position:fixed;left:50%;transform:translateX(-50%);bottom:24px;background:#193A69;color:#fff;padding:14px 26px;border-radius:40px;font-size:15px;display:none;z-index:9;max-width:92vw;text-align:center}
#msg.bad{background:#ef4444}
#busy{position:fixed;inset:0;background:rgba(243,248,252,.7);display:none;align-items:center;justify-content:center;font-weight:600;font-size:18px;color:#193A69;z-index:8}
.center{text-align:center;padding:60px 10px}.center h2{font-size:24px;margin-bottom:8px;color:#193A69}.center p{color:#64748b;font-size:16px}
.ss-wrap{position:relative;width:100%}
.ss-btn{width:100%;padding:12px 14px;border-radius:12px;border:1.5px solid #b5bfcb;font-size:16px;font-weight:500;background:#fff;color:#0f172a;font-family:inherit;display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;text-align:left}
.ss-btn:focus{outline:none;border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.18)}
.ss-btn.dis{background:#f3f8fc;color:#94a3b8;cursor:not-allowed}
.ss-btn span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ss-arr{font-size:18px;line-height:1;color:#334155;flex-shrink:0}
.ss-menu{display:none;position:absolute;left:0;right:0;top:calc(100% + 4px);background:#fff;border:1.5px solid #b5bfcb;border-radius:12px;box-shadow:0 10px 25px -5px rgba(25,58,105,.22);z-index:50;overflow:hidden}
.ss-wrap.open .ss-menu{display:block}
.ss-search{width:100%;padding:10px 12px;border:0;border-bottom:1px solid #e2e8f0;font-size:15px;font-family:inherit;outline:none;background:#f8fafc}
.ss-list{max-height:220px;overflow-y:auto}
.ss-opt{padding:9px 12px;font-size:15px;cursor:pointer;color:#0f172a}
.ss-opt:hover,.ss-opt.act{background:#eff6ff;color:#193A69}
.ss-opt.sel{background:#dbeafe;color:#193A69;font-weight:600}
td .ss-btn{padding:9px 10px;font-size:15px}
@media(max-width:900px){.grid{grid-template-columns:repeat(2,1fr)}.span4{grid-column:span 2}}
@media(max-width:500px){.grid{grid-template-columns:1fr}.span2,.span4{grid-column:span 1}.card{padding:18px}}
`;

/* browser code – NOTE: no backticks and no dollar-brace inside (it sits in a template string) */
const CLIENT_JS = String.raw`
var P = window.__P, D = P.data, RATES = P.rates || [], DOCS = P.docs || [], R = P.rights, F = P.fields, S = P.sections, M = P.masters, RULES = P.rules || {};
var step = 0;
var TERMS = { standard: 'Use standard terms', custom: 'Custom terms for this vendor' };
var $ = function (id) { return document.getElementById(id); };
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function vis(f) { if (!f.show) return true; var v = D[f.show.col] || ''; return f.show.op === 'eq' ? v === f.show.val : v !== f.show.val; }
function off(f) { return !!R.disabled[f.key]; }
function req(f) { return !!R.mandatory[f.key] && !off(f); }
function fileOf(col) { for (var i = 0; i < DOCS.length; i++) if (DOCS[i].doc_key === col) return DOCS[i]; return null; }
function itemOf(code) { var it = null; (M.items || []).forEach(function (x) { if (String(x.value) === String(code)) it = x; }); return it; }
function toast(t, bad) { var m = $('msg'); m.innerText = t; m.className = bad ? 'bad' : ''; m.style.display = 'block'; setTimeout(function () { m.style.display = 'none'; }, 4500); }
function busy(b) { $('busy').style.display = b ? 'flex' : 'none'; }

/* ---- format validation (same rules as the server) ---- */
function ruleErr(f) {
  var rl = RULES[f.col]; if (!rl || off(f) || !vis(f)) return '';
  var v = D[f.col]; if (v === undefined || v === null || String(v).trim() === '') return '';
  if (rl.skipIf && D[rl.skipIf.col] === rl.skipIf.val) return '';
  try { return new RegExp(rl.re).test(String(v).trim()) ? '' : f.label + ' ' + rl.msg; } catch (e) { return ''; }
}
function showErr(f) { if (!f) return; var e = document.querySelector('[data-err="' + f.col + '"]'); if (e) e.innerText = ruleErr(f); }
function ruleErrors() {
  var out = [];
  F.forEach(function (f) { var m = ruleErr(f); if (m) out.push({ msg: m, section: f.section }); });
  return out;
}

function post(path, body, isForm) {
  busy(true);
  var opt = { method: 'POST', headers: { 'compcode': atob(P.compcode) } };
  if (isForm) { opt.body = body; }
  else { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  return fetch(P.apiBase + '/' + path, opt).then(function (r) { return r.json(); }).then(function (d) {
    busy(false);
    if (!d.Status) throw new Error(d.Message || 'Something went wrong');
    return d;
  }).catch(function (e) { busy(false); throw e; });
}

function steps() {
  var out = [];
  S.forEach(function (s) { if (F.some(function (f) { return f.section === s.key && !off(f) && vis(f); })) out.push({ key: s.key, label: s.label }); });
  out.push({ key: 'review', label: 'Review & Submit' });
  return out;
}

function missing() {
  var out = [];
  F.forEach(function (f) {
    if (!R.mandatory[f.key] || off(f) || !vis(f)) return;
    if (f.type === 'items') {
      if (!RATES.some(function (r) { return r.item_code; })) out.push(f.label);
      RATES.forEach(function (r, i) {
        var it = itemOf(r.item_code);
        if (r.item_code && !(it && it.uom) && !String(r.uom || '').trim()) out.push('UOM for item row ' + (i + 1));
      });
    }
    else if (f.type === 'file') { var d = fileOf(f.col); if (!d || !d.path) out.push(f.label); }
    else if (f.type === 'checkbox') { if (!D[f.col] || D[f.col] === '0') out.push('Declaration'); }
    else if (f.col === 'bank_acc2') { if ((D.bank_acc2 || '') !== (D.bank_acc || '')) out.push('Confirm Account Number (does not match)'); }
    else if (D[f.col] === undefined || D[f.col] === null || String(D[f.col]).trim() === '') out.push(f.label);
  });
  return out;
}

function inputHtml(f) {
  var span = f.span === 4 ? ' span4' : (f.span === 2 ? ' span2' : '');
  var lab = esc(f.label) + (req(f) ? ' <b class="rq">*</b>' : '');
  var v = D[f.col] == null ? '' : D[f.col];
  var dis = off(f) ? ' disabled' : '';
  var h = '';
  if (f.type === 'checkbox') {
    return '<label class="chk' + span + ' fg"><span style="display:flex;gap:10px"><input type="checkbox" data-col="' + f.col + '"' + dis + (v && v !== '0' ? ' checked' : '') + '><span>' + lab + '</span></span></label>';
  }
  h += '<div class="fg' + span + '"><label>' + lab + '</label>';
  if (f.type === 'select') {
    var opts = f.src ? (M[f.src] || []) : (f.opts || []).map(function (o) { return { value: o, label: TERMS[o] || o }; });
        if (v !== '' && !opts.some(function (o) { return String(o.value) === String(v); })) opts = [{ value: v, label: v }].concat(opts);
    h += ssHtml('data-col="' + f.col + '"', opts, v, 'Select', !!dis);
  } else if (f.type === 'textarea') {
    h += '<textarea rows="3" data-col="' + f.col + '"' + (f.max ? ' maxlength="' + f.max + '"' : '') + dis + '>' + esc(v) + '</textarea>';
  } else {
    var t = (f.type === 'number' || f.type === 'date' || f.type === 'email' || f.type === 'tel') ? f.type : 'text';
    h += '<input type="' + t + '" data-col="' + f.col + '" value="' + esc(v) + '"' + (f.max && !f.num && t !== 'number' ? ' maxlength="' + f.max + '"' : '') + (f.num ? ' inputmode="numeric"' : '') + (t === 'number' ? ' step="any"' : '') + dis + '>';
    if (f.col === 'bank_acc2') h += '<span class="err" id="accmsg"></span>';
    h += '<span class="err" data-err="' + f.col + '">' + esc(ruleErr(f)) + '</span>';
  }
  return h + '</div>';
}

// UOM / HSN: master se aaye to text, warna vendor khud likhta hai
function ssHtml(attr, opts, val, ph, dis) {
  var selLbl = ph;
  (opts || []).forEach(function (o) { if (String(o.value) === String(val)) selLbl = o.label; });
  var h = '<div class="ss-wrap"><input type="hidden" ' + attr + ' value="' + esc(val) + '">';
  h += '<button type="button" class="ss-btn' + (dis ? ' dis' : '') + '"' + (dis ? ' disabled' : '') + '><span>' + esc(selLbl) + '</span><span class="ss-arr">&#9662;</span></button>';
  if (!dis) {
    h += '<div class="ss-menu"><input type="text" class="ss-search" placeholder="Search..."><div class="ss-list">';
    h += '<div class="ss-opt' + (val === '' || val == null ? ' sel' : '') + '" data-val="">' + esc(ph) + '</div>';
    (opts || []).forEach(function (o) {
      h += '<div class="ss-opt' + (String(o.value) === String(val) ? ' sel' : '') + '" data-val="' + esc(o.value) + '">' + esc(o.label) + '</div>';
    });
    h += '</div></div>';
  }
  return h + '</div>';
}
function manualCell(it, r, i, key, ph, dis) {
  if (!r.item_code) return '<td>—</td>';
  if (it && it[key]) return '<td>' + esc(it[key]) + '</td>';
  if (dis) return '<td>' + esc(r[key] || '—') + '</td>';
  return '<td><input type="text" style="min-width:90px" placeholder="' + ph + '" data-ri="' + i + '" data-rk="' + key + '" value="' + esc(r[key] || '') + '"></td>';
}

function itemsHtml(f) {
  var dis = off(f) ? ' disabled' : '';
  var h = '<div class="tw"><table><thead><tr><th>#</th><th>Item' + (req(f) ? ' <b class="rq">*</b>' : '') + '</th><th>UOM</th><th>HSN / SAC</th><th>Rate (₹)</th><th>GST %</th><th>MOQ</th><th>Lead (days)</th><th>Disc %</th><th></th></tr></thead><tbody>';
  if (!RATES.length) h += '<tr><td colspan="10" class="note" style="text-align:center">No items yet. Add the items you supply with your rates.</td></tr>';
  RATES.forEach(function (r, i) {
    var it = itemOf(r.item_code);
    h += '<tr><td>' + (i + 1) + '</td><td style="min-width:220px">' + ssHtml('data-pick="' + i + '"', M.items || [], r.item_code, 'Select item', !!dis) + '</td>' + manualCell(it, r, i, 'uom', 'UOM', !!dis) + manualCell(it, r, i, 'hsn', 'HSN / SAC', !!dis);
    ['rate', 'gst', 'moq', 'lead_days', 'disc'].forEach(function (k) { h += '<td><input type="number" min="0" step="0.01" data-ri="' + i + '" data-rk="' + k + '" value="' + esc(r[k]) + '"' + dis + '></td>'; });
    h += '<td>' + (dis ? '' : '<button class="btn x" data-act="delrate" data-i="' + i + '">✕</button>') + '</td></tr>';
  });
  h += '</tbody></table></div>';
  if (!dis) h += '<div style="margin-top:12px"><button class="btn sm" data-act="addrate">+ Add Item</button></div>';
  return h;
}

function filesHtml(list, sec) {
  var exp = sec === 'docs';
  var h = '<div class="tw"><table><thead><tr><th>Document</th><th>File (PDF, JPG, PNG)</th>' + (exp ? '<th>Expiry date</th>' : '') + '<th>Status</th></tr></thead><tbody>';
  list.forEach(function (f) {
    var d = fileOf(f.col), has = !!(d && d.path), dis = off(f) ? ' disabled' : '';
    h += '<tr><td><b>' + esc(f.label) + '</b>' + (req(f) ? ' <b class="rq">*</b>' : '') + '</td><td>';
    if (has) h += '<a href="' + esc(d.path) + '" target="_blank">' + esc(d.file_name || 'View file') + '</a> ';
    if (!dis) {
      h += '<input type="file" accept=".pdf,.jpg,.jpeg,.png" data-doc="' + f.col + '" style="max-width:240px">';
      if (has) h += '<button class="btn x" data-act="deldoc" data-k="' + f.col + '">✕</button>';
    }
    h += '</td>';
    if (exp) h += '<td><input type="date" data-exp="' + f.col + '" value="' + esc(d && d.expiry || '') + '"' + (dis || !has ? ' disabled' : '') + '></td>';
    h += '<td><span class="pill ' + (has ? 'ok' : 'no') + '">' + (has ? 'Uploaded' : 'Not uploaded') + '</span></td></tr>';
  });
  return h + '</tbody></table></div>';
}

function sectionHtml(sec) {
  var all = F.filter(function (f) { return f.section === sec && vis(f); });
  var groups = []; all.forEach(function (f) { var g = f.g || ''; if (groups.indexOf(g) < 0) groups.push(g); });
  var h = '';
  groups.forEach(function (g) {
    var list = all.filter(function (f) { return (f.g || '') === g; });
    var enabled = list.filter(function (f) { return !off(f); });
    if (!enabled.length) return;
    var inputs = list.filter(function (f) { return f.type !== 'file' && f.type !== 'items' && !off(f); });
    var files = list.filter(function (f) { return f.type === 'file' && !off(f); });
    var items = list.filter(function (f) { return f.type === 'items' && !off(f); })[0];
    h += '<div class="card">' + (g ? '<h2>' + esc(g) + '</h2>' : '');
    if (inputs.length) h += '<div class="grid">' + inputs.map(inputHtml).join('') + '</div>';
    if (items) h += itemsHtml(items);
    if (files.length) h += (inputs.length || items ? '<div style="height:14px"></div>' : '') + filesHtml(files, sec);
    h += '</div>';
  });
  return h;
}

function render() {
  var y = window.scrollY, st = steps();
  if (step > st.length - 1) step = st.length - 1;
  var cur = st[step];
var h = '<p class="hello">Hello' + (D.vendor_name ? ' ' + esc(D.vendor_name) : '') + '! Please fill the details below. Fields with <b class="rq">*</b> are required. You can <b>save and come back later</b> using the same link.</p><div class="tabs">';  h += '</div>';
  if (cur.key !== 'review') h += sectionHtml(cur.key);
  else {
    var m = missing();
    h += m.length === 0 ? '<div class="box g">All required details are filled. Click <b>Submit details</b>.</div>'
      : '<div class="box r"><b>Please complete:</b><ul>' + m.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
  }
  h += '<div class="bar"><button class="btn light" data-act="back"' + (step === 0 ? ' disabled' : '') + '>← Back</button>';
  h += '<button class="btn light" data-act="save">Save &amp; continue later</button>';
  h += cur.key !== 'review' ? '<button class="btn" data-act="next">Next →</button>' : '<button class="btn" data-act="submit"' + (missing().length ? ' disabled' : '') + '>Submit details</button>';
  h += '</div>';
  $('body').innerHTML = h;
  checkAcc();
  window.scrollTo(0, y);
}
function checkAcc() { var e = $('accmsg'); if (e) e.innerText = (D.bank_acc && D.bank_acc2 && D.bank_acc !== D.bank_acc2) ? 'Account numbers do not match' : ''; }
function fieldOf(col) { for (var i = 0; i < F.length; i++) if (F[i].col === col) return F[i]; return null; }

function showDupBankModal(onContinue) {
  var old = $('dupBankModal'); if (old) old.remove();
  var ov = document.createElement('div');
  ov.id = 'dupBankModal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;z-index:99;padding:16px';
  ov.innerHTML = '<div style="background:#fff;border-radius:16px;max-width:440px;width:100%;padding:24px;box-shadow:0 20px 40px rgba(15,23,42,.25);border:1px solid #d5dde8">'
    + '<h3 style="font-size:18px;font-weight:700;color:#193A69;margin-bottom:10px">Duplicate Bank Account</h3>'
    + '<p style="font-size:15px;color:#334155;line-height:1.5;margin-bottom:20px">This bank account already exists. Do you want to continue with the same account?</p>'
    + '<div style="display:flex;justify-content:flex-end;gap:10px">'
    + '<button type="button" class="btn light sm" id="dupBankCancel">Cancel</button>'
    + '<button type="button" class="btn sm" id="dupBankContinue">Continue</button>'
    + '</div></div>';
  document.body.appendChild(ov);
  $('dupBankCancel').onclick = function () { ov.remove(); };
  $('dupBankContinue').onclick = function () { ov.remove(); onContinue(); };
}
function persist(submit, confirmDup) {
  var errs = ruleErrors();
  if (errs.length) {
    var st = steps();
    for (var i = 0; i < st.length; i++) if (st[i].key === errs[0].section) { step = i; break; }
    render(); toast(errs[0].msg, true);
    return Promise.resolve();
  }
  return post('vendorPublicSave', { token: P.token, compcode: P.compcode, data: D, rates: RATES, submit: submit, confirmDuplicateBank: !!confirmDup }).then(function (d) {
    if (submit) {
      $('body').innerHTML = '<div class="center"><div style="font-size:52px;color:#4ade80">✓</div><h2>Thank you! Your details are submitted</h2><p>Our team will verify your details and activate you as a vendor. We will contact you on ' + esc(D.mobile || D.email || 'your registered contact') + '.</p></div>';
      window.scrollTo(0, 0);
    } else toast(d.Message);
  }).catch(function (e) {
    if (e.message && e.message.indexOf('DUP_BANK:') === 0) {
      showDupBankModal(function () { persist(submit, true); });
    } else {
      toast(e.message, true);
    }
  });
}
function upload(key, file, expiry) {
  var fd = new FormData();
  fd.append('token', P.token); fd.append('compcode', P.compcode); fd.append('doc_key', key); fd.append('expiry', expiry || '');
  if (file) fd.append('file', file);
  return post('vendorPublicUpload', fd, true).then(function (d) { DOCS = d.docs; render(); }).catch(function (e) { toast(e.message, true); render(); });
}

var body = $('body');
document.addEventListener('click', function (e) {
  if (!e.target.closest || !e.target.closest('.ss-wrap')) {
    document.querySelectorAll('.ss-wrap.open').forEach(function (w) { w.classList.remove('open'); });
  }
});
body.addEventListener('keydown', function (e) {
  if (!e.target.classList || !e.target.classList.contains('ss-search')) return;
  var w = e.target.closest('.ss-wrap'); if (!w) return;
  var vis = [];
  w.querySelectorAll('.ss-opt').forEach(function (o) { if (o.style.display !== 'none') vis.push(o); });
  if (!vis.length) return;
  var idx = -1;
  vis.forEach(function (o, i) { if (o.classList.contains('act')) idx = i; });
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    vis.forEach(function (o) { o.classList.remove('act'); });
    var nx = vis[(idx + 1) % vis.length];
    nx.classList.add('act');
    if (nx.scrollIntoView) nx.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    vis.forEach(function (o) { o.classList.remove('act'); });
    var pv = vis[(idx <= 0 ? vis.length - 1 : idx - 1)];
    pv.classList.add('act');
    if (pv.scrollIntoView) pv.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    var pick = idx >= 0 ? vis[idx] : vis[0];
    if (pick) pick.click();
  } else if (e.key === 'Escape') {
    w.classList.remove('open');
  }
});
body.addEventListener('keyup', function (e) {
  if (e.key === 'Tab' && e.target.classList && e.target.classList.contains('ss-btn') && !e.target.disabled) {
    var w = e.target.closest('.ss-wrap');
    if (w && !w.classList.contains('open')) {
      document.querySelectorAll('.ss-wrap.open').forEach(function (x) { x.classList.remove('open'); });
      w.classList.add('open');
      var inp = w.querySelector('.ss-search');
      if (inp) {
        inp.value = '';
        w.querySelectorAll('.ss-opt').forEach(function (o) { o.style.display = ''; });
        setTimeout(function () { inp.focus(); }, 10);
      }
    }
  }
});
body.addEventListener('input', function (e) {
  var t = e.target;
  if (t.classList && t.classList.contains('ss-search')) {
    var q = t.value.trim().toLowerCase();
    var list = t.nextElementSibling;
    if (list) list.querySelectorAll('.ss-opt').forEach(function (o) {
      var txt = (o.textContent || '').toLowerCase();
      o.style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
    });
    return;
  }
  var col = t.getAttribute('data-col');
  if (col && t.type !== 'checkbox' && t.tagName !== 'SELECT') {
    var f = fieldOf(col);
    if (f && f.num) {
      var d = t.value.replace(/\D/g, '');
      if (f.col === 'mobile') { if (d.length === 12 && d.indexOf('91') === 0) d = d.slice(2); else if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1); }
      if (f.max) d = d.slice(0, f.max);
      t.value = d;
    }
    if (f && f.up) t.value = t.value.toUpperCase();
    D[col] = t.value; checkAcc(); showErr(f); return;
  }
  var ri = t.getAttribute('data-ri');
  if (ri !== null) RATES[+ri][t.getAttribute('data-rk')] = t.value;
});
body.addEventListener('change', function (e) {
  var t = e.target, col = t.getAttribute('data-col');
  if (col) {
    D[col] = t.type === 'checkbox' ? (t.checked ? 1 : 0) : t.value;
    if (F.some(function (x) { return x.show && x.show.col === col; })) render();
    else showErr(fieldOf(col));
    return;
  }
  var pk = t.getAttribute('data-pick');
  if (pk !== null) {
    var r = RATES[+pk]; r.item_code = t.value;
    r.uom = ''; r.hsn = '';
    (M.items || []).forEach(function (x) { if (String(x.value) === t.value) { r.uom = x.uom || ''; r.hsn = x.hsn || ''; if (x.rate != null) r.rate = x.rate; if (x.gst != null) r.gst = x.gst; if (x.lead != null) r.lead_days = x.lead; } });
    render(); return;
  }
  var dk = t.getAttribute('data-doc');
  if (dk && t.files && t.files[0]) { var d = fileOf(dk); upload(dk, t.files[0], d && d.expiry || ''); return; }
  var ek = t.getAttribute('data-exp');
  if (ek) upload(ek, null, t.value);
});
body.addEventListener('click', function (e) {
  var sb = e.target.closest ? e.target.closest('.ss-btn') : null;
  if (sb && !sb.disabled) {
    var w = sb.closest('.ss-wrap'), wasOpen = w.classList.contains('open');
    document.querySelectorAll('.ss-wrap.open').forEach(function (x) { x.classList.remove('open'); });
    if (!wasOpen) {
      w.classList.add('open');
      var inp = w.querySelector('.ss-search');
      if (inp) {
        inp.value = '';
        w.querySelectorAll('.ss-opt').forEach(function (o) { o.style.display = ''; });
        setTimeout(function () { inp.focus(); }, 10);
      }
    }
    return;
  }
  var so = e.target.closest ? e.target.closest('.ss-opt') : null;
  if (so) {
    var w = so.closest('.ss-wrap'), hid = w.querySelector('input[type="hidden"]'), btnSpan = w.querySelector('.ss-btn span');
    var newVal = so.getAttribute('data-val');
    if (hid) {
      hid.value = newVal;
      if (btnSpan) btnSpan.textContent = so.textContent;
      w.querySelectorAll('.ss-opt').forEach(function (x) { x.classList.toggle('sel', x === so); });
      w.classList.remove('open');
      hid.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return;
  }
  var b = e.target.closest ? e.target.closest('[data-act]') : null; if (!b) return;
  var a = b.getAttribute('data-act'), i = +b.getAttribute('data-i');
  if (a === 'go') { step = i; render(); }
  else if (a === 'next') { step++; render(); window.scrollTo(0, 0); }
  else if (a === 'back') { step--; render(); window.scrollTo(0, 0); }
  else if (a === 'addrate') { RATES.push({ item_code: '', uom: '', hsn: '', rate: '', gst: 18, moq: 1, lead_days: 3, disc: 0 }); render(); }
  else if (a === 'delrate') { RATES.splice(i, 1); render(); }
  else if (a === 'deldoc') { post('vendorPublicDeleteDoc', { token: P.token, compcode: P.compcode, doc_key: b.getAttribute('data-k') }).then(function (d) { DOCS = d.docs; render(); }).catch(function (x) { toast(x.message, true); }); }
  else if (a === 'save') persist(false);
  else if (a === 'submit') persist(true);
});
render();
`;

const shell = (company, sub, inner) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Vendor Registration</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head>
<body><div class="page">
<div class="top"><h1>${company}</h1><small>${sub}</small></div>
<div class="main">${inner}</div></div></body></html>`;

const escHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const msgPage = (company, text) =>
  shell(escHtml(company || "Vendor Registration"), "Vendor Registration", `<div class="center"><h2>${escHtml(text)}</h2></div>`);

const vendorPage = (P) =>
  shell(escHtml(P.company || "Vendor Registration"), `Vendor Registration${P.vendor_code ? " · Code " + escHtml(P.vendor_code) : ""}`,
    `<div id="body"></div><div id="msg"></div><div id="busy">Please wait…</div>
<script>window.__P=${JSON.stringify(P).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")};</script>
<script>${CLIENT_JS}</script>`);

/* =====================================================================
 *  5. PUBLIC FORM (vendor opens link – NO login)
 * ===================================================================== */
async function openByToken(req, src = req.body) {
  const { token, compcode } = src;
  if (!token || !compcode) throw bad("This link is not valid");
  const comp = Buffer.from(String(compcode), "base64").toString("utf-8");
  req.headers.compcode = comp;
  const sequelize = await dbname(req, comp);
  const [[r]] = await sequelize.query(`SELECT * FROM Vendor_Request WHERE token = :token AND ISNULL(Export_Type,0) < 3`, { replacements: { token: String(token) } });
  if (!r) { await sequelize.close(); throw bad("Invalid vendor invitation link"); }
  return { sequelize, r, comp };
}
const vendorCanEdit = (r) => r.status === "INVITED" && (!r.token_expiry || new Date(r.token_expiry) > new Date());

exports.VendorRegistrationForm = async function (req, res) {
  let sequelize;
  try {
    const x = await openByToken(req, req.query); sequelize = x.sequelize; const r = cleanRow(x.r);
    const company = await companyName(sequelize);
    if (!vendorCanEdit(r)) {
      const expired = r.status === "INVITED";
      return res.send(msgPage(company, expired ? "This link has expired. Please ask the purchase team for a new link." : "Your details are already submitted and are being verified."));
    }
    const masters = await getMasters(sequelize);
    const data = {}; SAVEABLE.forEach((f) => { data[f.col] = r[f.col] ?? ""; }); data.bank_acc2 = r.bank_acc ?? "";
    const docs = await getDocs(sequelize, r.id);
    docs.forEach((d) => { if (d.path) d.path = fileUrl(d.path); });
    res.send(vendorPage({
      token: String(req.query.token), compcode: String(req.query.compcode), apiBase: PUBLIC_API_BASE,
      company, vendor_code: r.vendor_code, data, masters, docs,
      rates: await getRates(sequelize, r.id), rights: await getRights(sequelize), fields: VENDOR_FIELDS, sections: VENDOR_SECTIONS, rules: RULES,
    }));
  } catch (e) { console.log(e); res.send(msgPage("Vendor Registration", e.user ? e.message : "Error loading vendor registration page")); }
  finally { if (sequelize) await sequelize.close(); }
};

exports.vendorPublicSave = async function (req, res) {
  let sequelize;
  try {
    const x = await openByToken(req); sequelize = x.sequelize; const r = x.r;
    if (!vendorCanEdit(r)) throw bad("This form can no longer be edited");
    const rights = await getRights(sequelize);
    // fields with IsDisabled = 1 are blocked for the vendor
    await writeSections(sequelize, r, { data: req.body.data, rates: req.body.rates, sections: ALL_SECTIONS, blocked: rights.disabled, by: "vendor", confirmDuplicateBank: !!req.body.confirmDuplicateBank }); if (req.body.submit) {
      const fresh = await getRequest(sequelize, r.id);
      const miss = missingFor({
        data: { ...fresh, bank_acc2: req.body.data?.bank_acc2 ?? fresh.bank_acc }, rates: await getRates(sequelize, r.id), docs: await getDocs(sequelize, r.id),
        rights, sections: ALL_SECTIONS, skipDisabled: true,
      });
      if (miss.length) throw bad("Please complete: " + miss.join(", "));
      await sequelize.query(`UPDATE Vendor_Request SET vendor_submitted_on = GETDATE() WHERE id = :id`, { replacements: { id: r.id } });
      await startApproval(sequelize, fresh, "FILLED_BY_VENDOR", fresh.vendor_name, null, "Vendor submitted the form");
      await addLog(sequelize, r.id, "Vendor submitted details via link", null, fresh.vendor_name, null);
      await notifyLevels(sequelize, x.comp, fresh, [1, 2, 3, 4], WA_FILLED);
    } else {
      await addLog(sequelize, r.id, "Vendor saved details (draft)", null, r.vendor_name, null);
    }
    await logVendorRawData(sequelize, r.id);
    done(res, { Message: req.body.submit ? "Thank you! Your details are submitted." : "Saved. You can come back using the same link." });
  } catch (e) { sendErr(res, e); }
  finally { if (sequelize) await sequelize.close(); }
};

exports.vendorPublicUpload = async function (req, res) {
  let sequelize;
  try {
    const x = await openByToken(req);
    sequelize = x.sequelize;
    const r = x.r;
    if (!vendorCanEdit(r)) throw bad("This form can no longer be edited");
    const f = fieldByCol(req.body.doc_key);
    const rights = await getRights(sequelize);
    if (!f || rights.disabled[f.key]) throw bad("This document is not needed from you");
    await storeDoc(sequelize, req, r, f.col, req.body.expiry, "vendor");
    await logVendorRawData(sequelize, r.id);
    done(res, { docs: docsWithUrls(await getDocs(sequelize, r.id)) });
  } catch (e) {
    console.log("VENDOR UPLOAD ERROR:", e);
    sendErr(res, e);
  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.vendorPublicDeleteDoc = async function (req, res) {
  let sequelize;
  try {
    const x = await openByToken(req); sequelize = x.sequelize; const r = x.r;
    if (!vendorCanEdit(r)) throw bad("This form can no longer be edited");
    const f = fieldByCol(req.body.doc_key);
    if (!f) throw bad("Unknown document");
    await sequelize.query(`DELETE FROM Vendor_Request_Doc WHERE request_id=:id AND doc_key=:k`, { replacements: { id: r.id, k: f.col } });
    await logVendorRawData(sequelize, r.id);
    done(res, { docs: docsWithUrls(await getDocs(sequelize, r.id)) });
  } catch (e) { sendErr(res, e); }
  finally { if (sequelize) await sequelize.close(); }
};

/* =====================================================================
 *  6. APPROVAL MATRIX (unchanged)
 * ===================================================================== */
exports.getVendorMatrix = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const nm = (col) =>
      `(SELECT TOP 1 CONCAT(EMPFIRSTNAME,' ',EMPLASTNAME) FROM employeemaster e WHERE e.empcode COLLATE DATABASE_DEFAULT = m.${col} COLLATE DATABASE_DEFAULT)`;
    const [rows] = await sequelize.query(
      `SELECT m.id, m.Loc_Code,
              g.branch_name,
              m.approver1, m.approver2, m.approver3, m.approver4,
              ${nm("approver1")} AS name1, ${nm("approver2")} AS name2,
              ${nm("approver3")} AS name3, ${nm("approver4")} AS name4
         FROM Vendor_Appr_Matrix m
         OUTER APPLY (
            SELECT TOP 1 Godw_Name AS branch_name
              FROM Godown_mst
             WHERE Godw_Code = m.Loc_Code
               AND ISNULL(Export_Type,0) < 3
             ORDER BY Godw_Code
         ) g
        WHERE ISNULL(m.Export_Type,0) < 3
        ORDER BY g.branch_name`);
    const [branches] = await sequelize.query(
      `SELECT DISTINCT Godw_Code AS value, Godw_Name AS label FROM Godown_mst WHERE ISNULL(Export_Type,0) < 3 ORDER BY Godw_Name`);
    const [employees] = await sequelize.query(
      `SELECT empcode AS value, CONCAT(EMPFIRSTNAME,' ',EMPLASTNAME,' (',empcode,')') AS label
         FROM employeemaster WHERE ISNULL(Export_Type,0) < 3 AND lastwor_date IS NULL ORDER BY EMPFIRSTNAME`);
    done(res, { Result: rows, branches, employees });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.saveVendorMatrix = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const branches = [...new Set((req.body.branches || []).map((b) => parseInt(b, 10)).filter(Boolean))];
    const ap = (req.body.approvers || []).map((a) => String(a || "").trim());
    if (!branches.length) throw bad("Select at least one branch");
    if (ap.length !== 4 || ap.some((a) => !a)) throw bad("Select all 4 approvers");       // the same person can be on several levels
    for (const loc of branches) {
      const [[ex]] = await sequelize.query(`SELECT id FROM Vendor_Appr_Matrix WHERE Loc_Code=:loc AND ISNULL(Export_Type,0)<3`, { replacements: { loc } });
      const rep = { a1: ap[0], a2: ap[1], a3: ap[2], a4: ap[3], by: req.headers.name || "" };
      if (ex) await sequelize.query(`UPDATE Vendor_Appr_Matrix SET approver1=:a1, approver2=:a2, approver3=:a3, approver4=:a4, modified_by=:by, modified_date=GETDATE() WHERE id=:id`, { replacements: { ...rep, id: ex.id } });
      else await sequelize.query(`INSERT INTO Vendor_Appr_Matrix (Loc_Code, approver1, approver2, approver3, approver4, created_by) VALUES (:loc,:a1,:a2,:a3,:a4,:by)`, { replacements: { ...rep, loc } });
    }
    done(res, { Message: `Approval matrix saved for ${branches.length} branch(es). Running requests keep their old approvers.` });
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};

exports.deleteVendorMatrix = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    await sequelize.query(`UPDATE Vendor_Appr_Matrix SET Export_Type = 3, modified_by=:by, modified_date=GETDATE() WHERE id=:id`, { replacements: { id: req.body.id, by: req.headers.name || "" } });
    done(res, {});
  } catch (e) { sendErr(res, e); }
  finally { await sequelize.close(); }
};