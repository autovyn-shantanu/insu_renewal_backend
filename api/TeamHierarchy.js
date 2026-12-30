const express = require('express')
const router = express.Router()
const TeamHierarchy = require('../routes/TeamHierarchy')

router.post('/heads',TeamHierarchy.heads)
router.post('/AddTeam',TeamHierarchy.AddTeam)
router.post('/successors',TeamHierarchy.successors)
router.post('/TeamView',TeamHierarchy.TeamView)

module.exports = router;
