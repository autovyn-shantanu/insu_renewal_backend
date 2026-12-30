const express = require("express");
const router = express.Router();
const hrmsreport=require('../routes/hrmsreport')

router.post('/getDashboardData',hrmsreport.getDashboardData)
router.post('/getNeedsAttentionData',hrmsreport.getNeedsAttentionData)


module.exports= router