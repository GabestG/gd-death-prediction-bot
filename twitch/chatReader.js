const express = require("express");
const WebSocket = require("ws");
const db = require("../database/deathPrediction.js");

const activeConnections = new Map();

async function startReadingChat(streamer_id){

    if (activeConnections.has(streamer_id)) return false;

    const ws = new WebSocket("wss://eventsub.wss.twitch.tv/ws");

    const sessionID = await new Promise((resolve, reject) => {
        ws.addEventListener("message", (event) => {
            const message = JSON.parse(event.data);
            if (message.metadata.message_type === "session_welcome"){
                resolve(message.payload.session.id);
            } 
        });
    });

    activeConnections.set(streamer_id, sessionID);

    let accessToken = db.prepare(`
        SELECT access_token 
        FROM streamers 
        WHERE twitch_user_id = ?;        
    `).get(streamer_id);
    if (accessToken && accessToken.access_token){
        accessToken = accessToken.access_token;

        try {
            const response = await fetch("https://api.twitch.tv/helix/eventsub/subscriptions", {
                method: "POST",
                headers: { 
                    "Authorization" : `Bearer ${accessToken}`,
                    "Client-Id" : process.env.TWITCH_CLIENT_ID,
                    "Content-Type" : "application/json",
                },
                body: JSON.stringify({
                    "type" : "channel.chat.message",
                    "version" : "1",
                    "condition" : {
                        "broadcaster_user_id" : streamer_id,
                        "user_id" : streamer_id
                    },
                    "transport" : {
                        "method" : "websocket",
                        "session_id" : sessionID
                    }
                }),
            });

            const data = await response.json();

        } catch (error) {
            console.error(error.message);
            return false;
        }
        return true;
    }
    return false;
}

function stopReadingChat(streamer_id){
    if(activeConnections.has(streamer_id)){
        activeConnections.delete(streamer_id);
        return true;
    }
    return false;
}