const express=require('express')
const Tvicm=require('../routes/Tvicm')

const router=express.Router()

router.post('/findMasters',Tvicm.findMasters)

module.exports=router
