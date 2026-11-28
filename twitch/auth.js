const express = require("express");
const router = express.Router();

router.get('/authenticate', (req, res) =>{
    res.send("Twitch authentication route reached");
});

module.exports = router;