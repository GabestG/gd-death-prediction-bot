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
                    "Client_Id" : process.env.TWITCH_CLIENT_ID,
                    "Content-Type" : "application/json",
                },
                body: JSON.stringify({
                    "broadcaster_id" : streamer_id, 
                    "sender_id" : streamer_id, 
                    "message" : message,
                }),
            });

            if(!response.ok){
                console.log("Message not sent because of an error or something, too bad");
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
    sendMessage
};