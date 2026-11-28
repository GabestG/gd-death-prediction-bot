const express = require("express");
const router = express.Router();
const crypto = require('crypto');

let authTokens = new Map();

router.get('/login', (req, res) =>{
    let authToken = crypto.randomBytes(32).toString("hex")
    authTokens.set(authToken, authToken);
    res.send(authToken);
});

module.exports = router;