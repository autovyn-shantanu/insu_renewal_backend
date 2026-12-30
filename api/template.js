const multer = require("multer");
const template=require("../routes/template.js")
const express= require("express")
const router=express.Router()

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fieldSize: 100 * 1024 * 1024, // 100 MB in bytes
  },
}).any();


    router.post("/AllSelectempdata",template.AllSelectempdata)
    router.post('/CreateRoaster',template.CreateRoaster)
    router.post('/confirmationMSZ',template.confirmationMSZ)
    router.post('/AllSelectFindTemplateContent',template.AllSelectFindTemplateContent)
    router.post('/FindTemplate',template.FindTemplate)
    router.post('/uploadeddocument',upload,template.uploadeddocument)
    router.post("/AssetEmpReport", template.AssetEmpReport);
    router.get("/AssetEmpReport", template.AssetEmpReport);
    router.get("/ApproveAttendance_New",template.ApproveAttendance_New)
module.exports=router