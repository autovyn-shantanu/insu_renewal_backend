const express=require('express')
const ars=require('../routes/ars')
const router=express.Router()

router.post('/PreviewCompOff',ars.PreviewCompOff)

module.exports=router