const express= require('express')
const AdvDeduction=require('../routes/AdvDeduction')
const router=express.Router()


router.post('/canclerequest',AdvDeduction.cancle)
router.post('/saveadvLoanDed',AdvDeduction.insertData)
router.get('/LoanRequest',AdvDeduction.LoanRequest)


module.exports=router