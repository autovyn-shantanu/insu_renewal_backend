const express = require('express');
const multer = require('multer');
const dailytask = require('../routes/dailytask');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 20,
    fileSize: 10 * 1024 * 1024,
  },
});

router.get('/getTaskTypeList', dailytask.getTaskTypeList);
router.post('/saveDailyTask', dailytask.saveDailyTask);
router.post('/updateTaskStatus', dailytask.updateTaskStatus);
router.get('/getTodayAndPendingTasks', dailytask.getTodayAndPendingTasks);
router.post('/applyTravelAdvance', dailytask.applyTravelAdvance);
router.post('/travelAdvanceApproverView', dailytask.travelAdvanceApproverView);
router.post('/approveTravelAdvance', dailytask.approveTravelAdvance);
router.post('/rejectTravelAdvance', dailytask.rejectTravelAdvance);
router.get('/getMyTravelAdvances', dailytask.getMyTravelAdvances);
router.post('/addTravelExpense', upload.any(), dailytask.addTravelExpense);
router.get('/getTravelExpenses', dailytask.getTravelExpenses);
router.post('/settleTravelAdvance', dailytask.settleTravelAdvance);
router.post('/updateTravelExpense', upload.any(), dailytask.updateTravelExpense);
router.post('/updateDailyTask', dailytask.updateDailyTask);
router.post('/getEmployeeExpenseReport', dailytask.getEmployeeExpenseReport);
router.get('/getExpenseCategoryList', dailytask.getExpenseCategoryList);
router.post('/travelExpenseApproverView', dailytask.travelExpenseApproverView);
router.post('/approveTravelExpense', dailytask.approveTravelExpense);
router.post('/rejectTravelExpense', dailytask.rejectTravelExpense);
router.get('/getManagerTeamEmployees', dailytask.getManagerTeamEmployees);
router.post('/getManagerEmployeeTasks', dailytask.getManagerEmployeeTasks);
router.post('/assignTaskByManager', dailytask.assignTaskByManager);
router.post('/getEmployeePMSSummary', dailytask.getEmployeePMSSummary);
router.post('/savePMSReview', dailytask.savePMSReview);

module.exports = router;

