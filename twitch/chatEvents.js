const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const db = require("../database/deathPrediction.js");
const twitchAuth = require("./twitch/auth.js");
app.use("/twitch", twitchAuth.router);

async function sendMessage(access_token, client_id, streamer_id, message){
    const response = await fetch("https://api.twitch.tv/helix/chat/messages", {
        method: "POST",
        headers: { 
            "Authorization" : `Bearer ${access_token}`,
            "Client_Id" : client_id,
            "Content-Type" : "application/json",
        },
        body: JSON.stringify({
            "broadcaster_id" : streamer_id, 
            "sender_id" : streamer_id, 
            "message" : message,
        }),
    });
}