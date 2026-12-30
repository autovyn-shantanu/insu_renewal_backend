const express= require('express')
const DeviceManagement=require('../routes/deviceManagement')
const router =express.Router()

router.post('/saveDevice',DeviceManagement.saveDevice)
router.post('/updateDevice',DeviceManagement.updateDevice)
router.get('/getDeviceList',DeviceManagement.getDeviceList)
router.get('/getDealerList',DeviceManagement.getDealerList)
router.get('/getAvailableDevicesAndSims',DeviceManagement.getAvailableDevicesAndSims)
router.post('/saveDeviceAllocation',DeviceManagement.saveDeviceAllocation)
router.get('/getDeviceAllocations',DeviceManagement.getDeviceAllocations)
router.post('/updateDeviceAllocation',DeviceManagement.updateDeviceAllocation)


module.exports=router