const express = require("express");
const db = require("../database/deathPrediction.js");

async function sendMessage(streamer_id, message){

    let accessToken = db.prepare(`
        SELECT access_token 
        FROM streamers 
        WHERE twitch_user_id = ?;        
    `).get(streamer_id);
    if (accessToken && accessToken.access_token){
        accessToken = accessToken.access_token;

        try {
            const response = await fetch("https://api.twitch.tv/helix/chat/messages", {
                method: "POST",
                headers: { 
                    "Authorization" : `Bearer ${accessToken}`,
                    "Client-Id" : process.env.TWITCH_CLIENT_ID,
                    "Content-Type" : "application/json",
                },
                body: JSON.stringify({
                    "broadcaster_id" : streamer_id, 
                    "sender_id" : streamer_id, 
                    "message" : message,
                }),
            });

            if(!response.ok){
                const errorBody = await response.text();
                console.error("Twitch chat error:", response.status, errorBody);
                return false;
            }   
        } catch (error) {
            console.error(error.message);
            return false;
        }
        return true;
    }
    return false;
}

async function sendAnnouncement(streamer_id, message, color){

    let accessToken = db.prepare(`
        SELECT access_token 
        FROM streamers 
        WHERE twitch_user_id = ?;        
    `).get(streamer_id);
    if (accessToken && accessToken.access_token){
        accessToken = accessToken.access_token;

        try {
            const response = await fetch(`https://api.twitch.tv/helix/chat/announcements?broadcaster_id=${streamer_id}&moderator_id=${streamer_id}`, {
                method: "POST",
                headers: { 
                    "Authorization" : `Bearer ${accessToken}`,
                    "Client-Id" : process.env.TWITCH_CLIENT_ID,
                    "Content-Type" : "application/json",
                },
                body: JSON.stringify({
                    "message" : message,
                    "color" : color,
                }),
            });

            if(!response.ok){
                const errorBody = await response.text();
                console.error("Twitch chat error:", response.status, errorBody);
                return false;
            }   
        } catch (error) {
            console.error(error.message);
            return false;
        }
        return true;
    }
    return false;
}

module.exports = {
    sendMessage,
    sendAnnouncement
};