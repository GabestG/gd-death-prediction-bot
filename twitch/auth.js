const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const db = require("../database/deathPrediction.js");

let authStates = new Map();
let isValidating = false;

router.post("/login", (req, res) =>{
    const authState = crypto.randomBytes(32).toString("hex");
    const sessionID = crypto.randomBytes(32).toString("hex");
    const expires_at = Date.now() + 5 * 60 * 1000; 
    authStates.set(authState, {sessionID, expires_at});
    
    const twitchAuthUrl = new URL("https://id.twitch.tv/oauth2/authorize");
    twitchAuthUrl.searchParams.set("client_id", process.env.TWITCH_CLIENT_ID);
    twitchAuthUrl.searchParams.set("redirect_uri", process.env.TWITCH_REDIRECT_URI);
    twitchAuthUrl.searchParams.set("response_type", "code");
    twitchAuthUrl.searchParams.set("scope", "user:read:chat user:write:chat moderator:manage:announcements");
    twitchAuthUrl.searchParams.set("state", authState);
    res.json({
        sessionID,
        twitchAuthUrl
    });
});

router.post("/session", (req, res) =>{
    const sessionID = req.body.sessionID;

    if(!sessionID) return res.sendStatus(400);

    const sessionHash = hashSessionID(sessionID);

    const streamer = db.prepare(`
        SELECT twitch_user_id
        FROM streamers 
        WHERE session_id_hash = ?;        
    `).get(sessionHash);

    if (!streamer) return res.sendStatus(401);
    return res.sendStatus(200);
});

router.get("/authenticate", async (req, res) =>{
    const code = req.query.code;
    const state = req.query.state;
    const error = req.query.error;

    if (!authStates.has(state)){
        return res.status(400).send("invalid OAuth state");
    }
    const authState = authStates.get(state);
    if (authState.expires_at < Date.now()){
        return res.status(400).send("session id expired");
    }
    const sessionID = authState.sessionID;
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
    if (tokenData == null || tokenData == 400 || tokenData == 401){
        return res.status(502).send("Response failed");
    }
    const validTokenData = await validateToken(tokenData.access_token);
    if (validTokenData == null || validTokenData == 401){
        return res.status(502).send("Response failed");
    }    
    if (!validTokenData.scopes.includes("user:read:chat") || !validTokenData.scopes.includes("user:write:chat") 
        || !validTokenData.scopes.includes("moderator:manage:announcements")) {
        return res.status(403).send("Required permissions were not granted");
    }
    
    saveStreamer(validTokenData.user_id, validTokenData.login, tokenData.access_token, tokenData.refresh_token, sessionID);
    res.sendStatus(200);
});

async function validateToken(accessToken){
    try {
    const response = await fetch("https://id.twitch.tv/oauth2/validate", {
            method: "GET",
            headers: {"Authorization" : `OAuth ${accessToken}`}
        });
        if(response.status === 401){
            return response.status;
        }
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
        if(response.status === 401 || response.status === 400){
            return response.status;
        }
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

function hashSessionID(sessionID){
    return crypto.createHash("sha256").update(sessionID).digest("hex");
}

function saveStreamer(twitch_user_id, login, access_token, refresh_token, sessionID = null){
    const sessionHash = sessionID ? hashSessionID(sessionID) : null;

    let streamer = db.prepare(`
        SELECT id 
        FROM streamers 
        WHERE twitch_user_id = ?;        
    `).get(twitch_user_id);

    if (streamer){
        streamer = streamer.id;

        if (sessionHash){
            db.prepare(`
                UPDATE streamers 
                SET login = ?, access_token = ?, refresh_token = ?, session_id_hash = ?
                WHERE id = ?;                    
            `).run(login, access_token, refresh_token, sessionHash, streamer);
        } else{
            db.prepare(`
                UPDATE streamers 
                SET login = ?, access_token = ?, refresh_token = ?
                WHERE id = ?;                    
            `).run(login, access_token, refresh_token, streamer);
        }
    } else{
        const newStreamer = db.prepare(`
            INSERT INTO streamers (twitch_user_id, login, access_token, refresh_token, session_id_hash)
            VALUES (?, ?, ?, ?, ?);
        `).run(twitch_user_id, login, access_token, refresh_token, sessionHash);
        streamer = newStreamer.lastInsertRowid;
    }

    return streamer;
}

async function tokenRefresh(twitchData){
    const tokenParams = new URLSearchParams();
    tokenParams.set("client_id", process.env.TWITCH_CLIENT_ID);
    tokenParams.set("client_secret", process.env.TWITCH_CLIENT_SECRET);
    tokenParams.set("grant_type", "refresh_token");
    tokenParams.set("refresh_token", twitchData.refresh_token);

    const refreshedData = await reqToken(tokenParams);
    if (refreshedData == null){
        console.log("Response failed");
        return null;
    }
    if (refreshedData == 400){
        console.log("Bad request");
        return 400;
    }
    if (refreshedData == 401){
        console.log("Refresh token no longer valid");
        return 401;
    }
    const validTokenData = await validateToken(refreshedData.access_token);
    if (validTokenData == null){
        console.log("Response failed");
        return null;
    }
    if (validTokenData == 401){
        console.log("Invalid access token");
        return 401;
    }    
    if (!validTokenData.scopes.includes("user:read:chat") || !validTokenData.scopes.includes("user:write:chat") 
        || !validTokenData.scopes.includes("moderator:manage:announcements")) {
        console.log("Required permissions were not granted");
        return null;
    }
    if (validTokenData.user_id == twitchData.twitch_user_id){
        saveStreamer(validTokenData.user_id, validTokenData.login, refreshedData.access_token, refreshedData.refresh_token);
        return validTokenData;
    }
    return 400;
}

async function tokenValidationCheck(){
    if(isValidating){
        return false;
    }
    isValidating = true;
    try{
        const connectedStreamers = db.prepare(`
            SELECT id, twitch_user_id, access_token, refresh_token 
            FROM streamers
            WHERE access_token IS NOT NULL;
        `).all();

        for (const twitchData of connectedStreamers) {
            var validatedToken = await validateToken(twitchData.access_token);

            if(validatedToken == 401){
                validatedToken = await tokenRefresh(twitchData);
                if (validatedToken == 400 || validatedToken == 401){
                    db.prepare(`
                        UPDATE streamers
                        SET access_token = NULL, refresh_token = NULL, session_id_hash = NULL
                        WHERE twitch_user_id = ?;
                    `).run(twitchData.twitch_user_id);
                    continue;
                }
            }
            if (validatedToken == null){
                console.log("Response failed");
                continue;
            }
            if (!validatedToken.scopes.includes("user:read:chat") || !validatedToken.scopes.includes("user:write:chat") 
                || !validatedToken.scopes.includes("moderator:manage:announcements")) {
                db.prepare(`
                    UPDATE streamers
                    SET access_token = NULL, refresh_token = NULL, session_id_hash = NULL
                    WHERE twitch_user_id = ?;
                `).run(twitchData.twitch_user_id);
                console.log("Required permissions were not granted");
                continue;
            }
        }
    }
    finally{
        isValidating = false;
        console.log("Token validation finished");
    }
    return true;
}

module.exports = {
    router,
    tokenValidationCheck,
    hashSessionID
};
