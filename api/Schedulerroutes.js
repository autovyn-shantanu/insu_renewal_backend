const express = require("express");
const router = express.Router();

const { GenerateAttendanceStatus, GenerateCompOffScheduler,runKpiReviewReminderScheduler,runMetaLeadAutoCallScheduler,processMetaLeadWebhookUpdates, runInsuranceFollowupScheduler ,SyncMobileRightsScheduler , SyncPreviousMonthRosterScheduler, SyncEicherData, runRosterScheduler } = require("../routes/rosterschudler");

// ─────────────────────────────────────────────
// Helper: wrap any scheduler function in try/catch
// and return a proper JSON response
// ─────────────────────────────────────────────
function runScheduler(fn, name) {
return async (req, res) => {
console.log(`▶️ Manual trigger: ${name}`);
const start = Date.now();
try {
const result = await fn();
const duration = ((Date.now() - start) / 1000).toFixed(2);
return res.json({
success: true,
scheduler: name,
message: `${name} completed successfully`,
duration: `${duration}s`,
result,
});
} catch (err) {
console.error(`❌ ${name} failed:`, err.message);
return res.status(500).json({
success: false,
scheduler: name,
message: err.message,
});
}
};
}
// ─────────────────────────────────────────────
// ROUTES → GET /scheduler/run/<name>
// ─────────────────────────────────────────────

// Lead Follow-Up WhatsApp Reminder

router.get("/run/runRosterScheduler", runScheduler(runRosterScheduler, "runRosterScheduler"));


// ─────────────────────────────────────────────
// STATUS ROUTE — list all available schedulers
// GET /scheduler/status
// ─────────────────────────────────────────────
router.get("/status", (req, res) => {
res.json({
success: true,
availableSchedulers: [
{ route: "GET /scheduler/run/deallot", name: "De-Allot Chassis", cronTime: "00 8 * * " },
{ route: "GET /scheduler/run/plan-date-reminder", name: "Plan Date Reminder (Exec+Cust)", cronTime: "00 8 * * " },
{ route: "GET /scheduler/run/plan-date-approver", name: "Plan Date Reminder (Approver)", cronTime: "00 8 * * " },
{ route: "GET /scheduler/run/auto-book", name: "Auto Book", cronTime: "/30 * * " },
{ route: "GET /scheduler/run/auto-close-gp", name: "Auto Close Gatepass", cronTime: "5 0 * * " },
{ route: "GET /scheduler/run/leave-auto-reject", name: "Leave Auto Reject", cronTime: "15 8 * * " },
{ route: "GET /scheduler/run/comp-off-laps", name: "Comp Off Laps", cronTime: "45 19 * * " },
{ route: "GET /scheduler/run/carry-forward", name: "Carry Forward Leave", cronTime: "30 8 * * " },
{ route: "GET /scheduler/run/self-loan", name: "Self Loan Report", cronTime: "0 10 * * " },
{ route: "GET /scheduler/run/avg-discount", name: "Average Discount Report", cronTime: "00 10 * * " },
{ route: "GET /scheduler/run/inout-report", name: "IN/OUT Time Report", cronTime: "00 19 * * " },
{ route: "GET /scheduler/run/pending-trf", name: "Pending TRF IN Report", cronTime: "00 23 * * " },
{ route: "GET /scheduler/run/emp-duplicate", name: "Employee Duplicate Report", cronTime: "00 12 * * " },
{ route: "GET /scheduler/run/emp-absent", name: "Employee Absent Report", cronTime: "00 10 * * " },
{ route: "GET /scheduler/run/send-minus-leave", name: "Send Minus Leave Balance", cronTime: "00 9 * * " },
{ route: "GET /scheduler/run/runAutoLeaveRejection", name: "Send Auto Reject Leave", cronTime: "00 23 * * " },
{ route: "GET /scheduler/run/runAutoMisspunchRejection", name: "Send Auto Reject MissPunch", cronTime: "05 23 * * " },
{ route: "GET /scheduler/run/runAutoPolicyRerun", name: "Run Auto Policy Rerun", cronTime: "00 20 * * " },
{ route: "GET /scheduler/run/error-log-report", name: "error log report", cronTime: "" },
{ route: "GET /scheduler/run/runSendAutoMessageForService", name: "send auto message for service", cronTime: "/30 * * " },
{ route: "GET /scheduler/run/auto-attendance-rerun", name: "Auto Attendance Rerun", cronTime: "0 /2 * " },
{ route: "GET /scheduler/run/Auto-check-leaveBal-And-Update", name: "Auto Check Leave Balance and Update", cronTime: "0 /2 * " },
{ route: "GET /scheduler/run/emp-occasion", name: "Employee Occasion Scheduler", cronTime: "00 10 * * " },
{ route: "GET /scheduler/run/database-structure-audit", name: "Database Structure Audit" },
{ route: "GET /scheduler/run/lead-followup", name: "Lead Follow-Up WhatsApp Reminder", cronTime: "00 11 * * " },
{ route: "GET /scheduler/run/DemoCarAppointmentScheduler", name: "DemoCarAppointmentScheduler", cronTime: "00 11 * * " },// morning 09:00 mintes gap run schedular
{ route: "GET /scheduler/run/mispunch-validation", name: "MisPunch Validation Report", cronTime: "00 10 * * " },
{ route: "GET /scheduler/run/runTourAutoEndScheduler", name: "Tour Auto End Scheduler", cronTime: "/30 * * " },
{ route: "GET /scheduler/run/attendance-flush", name: "Attendance-Flush", cronTime: "/5 * * " },
{ route: "GET /scheduler/run/Generate_Leave", name: "Generate_Leave", cronTime: "00 50 * * " }, // night 12:50 run schedular
{ route: "GET /scheduler/run/processWebhookUpdates", name: "processWebhookUpdates", cronTime: "00 50 * * " },// every 10 mintes gap run schedular
{ route: "GET /scheduler/run/Carry_Forward_As_Policy", name: "Carry_Forward_As_Policy", cronTime: "00 50 * * " },// night 01:00 mintes gap run schedular
{ route: "GET /scheduler/run/GenerateCompOffScheduler", name: "GenerateCompOffScheduler", cronTime: "09 00 * * " },// morning 09:00 mintes gap run schedular
{ route: "GET /scheduler/run/runKpiReviewReminderScheduler", name: "runKpiReviewReminderScheduler", cronTime: "11 00 * * " },// morning 11:00 mintes gap run schedular
{ route: "GET /scheduler/run/runMetaLeadAutoCallScheduler", name: "runMetaLeadAutoCallScheduler", cronTime: "/5 00 * " },
{ route: "GET /scheduler/run/processMetaLeadWebhookUpdates", name: "processMetaLeadWebhookUpdates", cronTime: "/5 00 * " },
{ route: "GET /scheduler/run/DemoCarServiceReminderScheduler", name: "DemoCarServiceReminderScheduler", cronTime: "/5 00 * " },
{ route: "GET /scheduler/run/runSendReceiptMessage", name: "Send Receipt Message", cronTime: "/2 * * " },
{ route: "GET /scheduler/run/runGpsTrackingPoll", name: "GPS Tracking Poll", cronTime: "/5 * * " },
{ route: "GET /scheduler/run/billing-alert", name: "Billing Auto Alert", cronTime: "/5 00 * " },
{ route: "GET /scheduler/run/prewarm-cache", name: "Prewarm-Punch-Cache", cronTime: "30 9 * * " }, // morning 09:30, ahead of the ~10 AM punch rush
{ route: "GET /scheduler/run/prewarm-cache-punchout", name: "Prewarm-Punch-Out-Cache", cronTime: "30 16 * * " }, // evening 16:30, punchinfo + rights only, ahead of punch-outs
{route:"GET /scheduler/run/runRosterScheduler", name: "runRosterScheduler", cronTime: "00 10 * * " }
]
});
});
module.exports = router;