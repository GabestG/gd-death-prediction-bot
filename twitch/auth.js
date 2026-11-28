const express = require("express");
const router = express.Router();
const crypto = require('crypto');

let authStates = new Map();

router.get('/login', (req, res) =>{
    let authState = crypto.randomBytes(32).toString("hex")
    authStates.set(authState, authState);

    console.log("Client ID loaded:", !!process.env.TWITCH_CLIENT_ID);
    console.log("Redirect URI loaded:", !!process.env.TWITCH_REDIRECT_URI);
    
    const twitchAuthUrl = new URL("https://id.twitch.tv/oauth2/authorize");
    twitchAuthUrl.searchParams.set("client_id", process.env.TWITCH_CLIENT_ID);
    twitchAuthUrl.searchParams.set("redirect_uri", process.env.TWITCH_REDIRECT_URI);
    twitchAuthUrl.searchParams.set("response_type", "code");
    twitchAuthUrl.searchParams.set("scope", "user:read:chat user:write:chat");
    twitchAuthUrl.searchParams.set("state", authState);
    res.redirect(twitchAuthUrl.toString());
});

router.get('/authenticate', (req, res) =>{
    const code = req.query.code;
    const state = req.query.state;

    if (!authStates.has(state)){
        return res.status(400).send("invalid OAuth state");
    }
    if (code == null){
        return res.status(400).send("missing code");
    }

    authStates.delete(state);
    res.send("State verified and authorization code received");
})

module.exports = router;