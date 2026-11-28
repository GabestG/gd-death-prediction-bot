const express = require("express");
const router = express.Router();

router.get('/authenticate', () =>{
    return console.log("Twitch authentication route reached");
});

module.exports = router;