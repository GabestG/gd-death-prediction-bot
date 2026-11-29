const express = require("express");
const router = express.Router();
const crypto = require('crypto');
const db = require("../database/deathPrediction.js");

let authStates = new Map();

router.get('/login', (req, res) =>{
    let authState = crypto.randomBytes(32).toString("hex")
    authStates.set(authState, authState);
    
    const twitchAuthUrl = new URL("https://id.twitch.tv/oauth2/authorize");
    twitchAuthUrl.searchParams.set("client_id", process.env.TWITCH_CLIENT_ID);
    twitchAuthUrl.searchParams.set("redirect_uri", process.env.TWITCH_REDIRECT_URI);
    twitchAuthUrl.searchParams.set("response_type", "code");
    twitchAuthUrl.searchParams.set("scope", "user:read:chat user:write:chat");
    twitchAuthUrl.searchParams.set("state", authState);
    res.redirect(twitchAuthUrl.toString());
});

router.get('/authenticate', async (req, res) =>{
    const code = req.query.code;
    const state = req.query.state;
    const error = req.query.error;

    if (!authStates.has(state)){
        return res.status(400).send("invalid OAuth state");
    }
    authStates.delete(state);
    if (error){
        return res.status(400).send(req.query.error_description || error);
    }
    if (code == null || !code){
        return res.status(400).send("missing code");
    }

    const tokenParams = new URLSearchParams();
    tokenParams.set("client_id", process.env.TWITCH_CLIENT_ID);
    tokenParams.set("client_secret", process.env.TWITCH_CLIENT_SECRET);
    tokenParams.set("code", code);
    tokenParams.set("grant_type", "authorization_code");
    tokenParams.set("redirect_uri", process.env.TWITCH_REDIRECT_URI);

    const tokenData = await reqToken(tokenParams);
    if (tokenData == null){
        return res.status(502).send("Response failed");
    }
    const validTokenData = await validateToken(tokenData.access_token);
    if (validTokenData == null){
        return res.status(502).send("Token validation failed");
    }    
    if (!validTokenData.scopes.includes("user:read:chat") || !validTokenData.scopes.includes("user:write:chat")) {
        return res.status(403).send("Required permissions were not granted");
    }
    
    let streamerID = SaveStreamer(validTokenData.user_id, validTokenData.login, tokenData.access_token, tokenData.refresh_token);
    return res.send("Twitch authorization successful!");
});

async function validateToken(accessToken){
    try {
    const response = await fetch("https://id.twitch.tv/oauth2/validate", {
            method: "GET",
            headers: {"Authorization" : `OAuth ${accessToken}`}
        });
        if(!response.ok){
            return null;
        }
        const validTokenData = await response.json();
        return validTokenData;
    }catch(error){
        console.error("Twitch token validation failed:", error.message);
        return null;
    }
}

async function reqToken(tokenParams){
    try {
        const response = await fetch("https://id.twitch.tv/oauth2/token", {
            method: "POST",
            headers: {"Content-Type" : "application/x-www-form-urlencoded"},
            body: tokenParams
        });
        if(!response.ok){
            return null;
        }
        const tokenData = await response.json();
        return tokenData;
    }catch(error){
        console.error("Twitch token request failed:", error.message);
        return null;
    }
}

function SaveStreamer(twitch_user_id, login, access_token, refresh_token){

    let streamer = db.prepare(`
        SELECT id FROM streamers WHERE twitch_user_id = ?;        
    `).get(twitch_user_id);

    if (streamer){
        streamer = streamer.id;
        db.prepare(`
            UPDATE streamers SET login = ?, access_token = ?, refresh_token = ? WHERE id = ?;                    
        `).run(login, access_token, refresh_token, streamer);
    } else{
        const newStreamer = db.prepare(`
            INSERT INTO streamers (twitch_user_id, login, access_token, refresh_token)
            VALUES (?, ?, ?, ?);
        `).run(twitch_user_id, login, access_token, refresh_token);
        streamer = newStreamer.lastInsertRowid;
    }

    return streamer;
}

module.exports = router;
