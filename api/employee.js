const express = require('express');
const router = express.Router();
const employee = require('../routes/employee');
const multer = require('multer');

const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // ✅ fileSize use karo (fieldSize nahi)
  },
}).fields([{ name: "excel", maxCount: 1 }]);

router.post('/approvechangeLoc', employee.approvechangeLoc);
router.post('/rejectchangeLoc', employee.rejectchangeLoc);
router.post('/ApproverViewLocTransfr', employee.ApproverViewLocTransfr);
router.post('/getApproverList', employee.getApproverList);
router.post('/GetEmployeeSave',employee.GetEmployeeSave)
router.post('/SeparationSave',employee.SeparationSave)
router.post('/sendOtp',employee.sendOtp)
router.post('/GetEmployeeLocation',employee.GetEmployeeLocation)
router.post('/all',employee.findAll)
router.post('/masters',employee.findMasters)
router.post('/downloadSeparationSample',employee.downloadSeparationSample)
router.get('/getEmployeeIdCard',employee.getEmployeeIdCard)
router.post('/findallemp',employee.findallemp)
router.post('/importasset',excelUpload,employee.importasset)
router.get('/importformatmini1',employee.importformatmini1)
router.post('/ApproverViewLocTransfr',employee.ApproverViewLocTransfr)
router.post('/GetEmployeeLocation',employee.GetEmployeeLocation)

module.exports = router;