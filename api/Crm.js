const express = require("express");
const Crm = require("../routes/Crm");
const multer = require("multer");
const router = express.Router();

const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // ✅ fileSize use karo (fieldSize nahi)
  },
}).fields([{ name: "excel", maxCount: 1 }]);

const paymentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
});

const upload1 = multer({
  storage: multer.memoryStorage(),
  limits: {
    fieldSize: 100 * 1024 * 1024, // 100 MB in bytes
  },
}).any();


router.get("/sampel", Crm.downloadInsuranceRenualSampleExcel); 
router.post("/import", excelUpload, Crm.importInsuRenewalExcel); 
router.post("/filter", Crm.getInsuRenewalByDateRange);
router.post("/reminders", Crm.getInsuRenewalReminders);
router.post('/followup',Crm.saveInsuRenewalFollowupByVehicle)
router.post("/history", Crm.getFollowupHistoryByVehicle);
router.post("/getVehicleByRegNo", Crm.getVehicleByRegNo)
router.post("/getInsuranceAndPaymentDropdowns", Crm.getInsuranceAndPaymentDropdowns);
router.post( "/SaveInsuranceRenewal",paymentUpload.single("PaymentProof"),Crm.SaveInsuranceRenewal );
router.post("/getAll",  Crm.getAllInsuranceRenewals);   // ← NEW
router.post("/getOne",  Crm.getInsuranceRenewalById)
router.post("/approval",Crm.updateInsuranceRenewalApproval)
router.post("/getApprovedOne", Crm.getAllApprovedInsuranceRenewals);
router.post('/makecall',Crm.makeInsuranceRenewalCall)
router.post("/webhook", Crm.callmaticWebhook);
router.post("/calling/customers", Crm.getCallingCustomers);
router.post("/calling/history", Crm.getCallingHistoryByMobile);
router.get("/calling/recording/:callId", Crm.streamCallRecordingByCallId);
router.get("/insucalling/get", Crm.getInsuCallingConfig);
router.post("/insucalling/save", Crm.createInsuCallingConfig);
router.put("/insucalling/update", Crm.updateInsuCallingConfig);
router.patch("/insucalling/toggle", Crm.toggleInsuCallingConfigStatus);
router.post('/dashboard',Crm.getInsuranceDashboardMetrics)
router.post('/OD_report_With_Pic',Crm.OD_report_With_Pic); 
router.post('/bonvoice',express.raw({type: 'application/json'}),Crm.bonvoiceWebhook)
router.post('/attendance',Crm.attendance_pivot_report)
router.post("/getPendingInsuranceByExecutive",   Crm.getPendingInsuranceByExecutive);
router.post("/getEmployees",Crm.getInsuranceExecutives)
router.post("/transferInsuranceWorkload", Crm.transferInsuranceWorkload);
router.post('/aniversery/today',Crm.getEmployeeAnniversaries)
router.post('/assignwork',Crm.assignInsuranceRenewalsToDSE)
// router.post('/getExpiringInsuranceRenewals',excel.getExpiringInsuranceRenewals)
router.post('/insu/whatsapp',Crm.SendInsuranceRenewalWhatsAppToCustomer)
router.get('/InsuranceRenewalCustomerView', Crm.InsuranceRenewalCustomerView);
router.post('/SaveInsuranceCustomerResponse', Crm.SaveInsuranceCustomerResponse);
router.post('/customer-responses', Crm.getCustomerInsuranceResponses);
// router.post('/getDSEOwnTasks', excel.getDSEOwnTasks);
// router.post('/getReportingManagerTeamTasks', excel.getReportingManagerTeamTasks);
router.post('/insertLeaveMispunchPolicy',Crm.insertLeaveMispunchPolicy)
router.post('/updateLeaveMispunchPolicy',Crm.updateLeaveMispunchPolicy)
router.post('/getLeaveMispunchPolicies', Crm.getLeaveMispunchPolicies);
router.get('/getLeaveMispunchPolicies', Crm.getLeaveMispunchPolicies);
router.post('/updateEmpProfile',upload1,Crm.updateEmpProfile)
router.post('/DocApproverView', Crm.DocApproverView)
router.post('/DocApproveBy2', Crm.DocApproveBy2)
router.post('/DocRejectBy2', Crm.DocRejectBy2)
router.get('/GetApprList',Crm.GetApprList)
router.get('/approvalmatrixfindOne',Crm.approvalmatrixfindOne)
router.get('/DocApprovalReport', Crm.DocApprovalReport)
router.post('/DocApprovalReport', Crm.DocApprovalReport)
router.post("/downloadItemSample",Crm.downloadItemSample)
router.post('/importItemExcel', excelUpload, Crm.importItemExcel);
router.get('/viewImportedItems', Crm.viewImportedItems);
router.post('/viewImportedItems', Crm.viewImportedItems);

router.get('/viewImportedItems', Crm.viewImportedItems);
router.post('/viewImportedItems', Crm.viewImportedItems);
router.post('/downloadToyotaMatchingSample', Crm.downloadToyotaMatchingSample);
router.post('/importToyotaMatchingExcel', excelUpload, Crm.importToyotaMatchingExcel);
router.post('/viewToyotaMatchingData', Crm.viewToyotaMatchingData);

module.exports = router;
