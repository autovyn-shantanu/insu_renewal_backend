const express = require('express')
const mobile = require('../routes/mobile');
const multer = require('multer');

const router = express.Router()

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    files: 20,
    fileSize: 10 * 1024 * 1024,
  },
});

module.exports = upload;


router.post('/WOApproverView',mobile.WOApproverView)
router.post('/applyWOChange',mobile.applyWOChange)
router.post("/ApproveWOReq",mobile.ApproveWOReq)
router.post("/getCurrentWO",mobile.getCurrentWO)
router.get('/getExpenseTypeList',mobile.getExpenseTypeList)
router.post('/addTravelExpense',upload.any(),mobile.addTravelExpense)


module.exports=router