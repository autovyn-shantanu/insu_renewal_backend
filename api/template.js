const template=require("../routes/template.js")
const express= require("express")
const router=express.Router()


    router.post("/AllSelectempdata",template.AllSelectempdata)
    router.post('/CreateRoaster',template.CreateRoaster)
    router.post('/confirmationMSZ',template.confirmationMSZ)
    router.post('/AllSelectFindTemplateContent',template.AllSelectFindTemplateContent)
    router.post('/FindTemplate',template.FindTemplate)
    router.post('/uploadeddocument',template.uploadeddocument)
    router.post("/AssetEmpReport", template.AssetEmpReport);
    router.get("/AssetEmpReport", template.AssetEmpReport);
module.exports=router