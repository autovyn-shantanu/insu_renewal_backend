const express = require("express")
const asset=require("../routes/Asset")
const router=express.Router()

router.post('/EmployeeData',asset.EmployeeData)

module.exports=router