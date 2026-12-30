const express = require('express')
const router=express.Router();
const DocManage= require('../routes/DocManage')
const upload = require("../middleware/docUploadMiddleware");

router.post("/save", upload.array("files", 20), DocManage.save);

module.exports=router