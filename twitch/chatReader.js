const WebSocket = require("ws");
const db = require("../database/deathPrediction.js");
const chatEvents = require("./chatEvents.js");

const activeConnections = new Map();

async function startReadingChat(sessionID){

    if (activeConnections.has(sessionID)) return false;

    let streamer = db.prepare(`
        SELECT access_token, twitch_user_id 
        FROM streamers 
        WHERE session_id_hash = ?;        
    `).get(sessionID);

    if (!streamer || !streamer.access_token || !streamer.twitch_user_id) return false;
    const accessToken = streamer.access_token;
    const streamerID = streamer.twitch_user_id;

    const ws = new WebSocket("wss://eventsub.wss.twitch.tv/ws");
    let messageSessionID;

    try{ 
        messageSessionID = await new Promise((resolve, reject) => {
            ws.addEventListener("message", (event) => {
                const message = JSON.parse(event.data);
                if (message.metadata.message_type === "session_welcome"){
                    resolve(message.payload.session.id);
                } 
            });

            ws.addEventListener("error", (error) => {
                reject(error);
            })
        });
    }
    catch{
        ws.close();
        return false;
    }

    activeConnections.set(sessionID, {
        ws, messageSessionID
    }); 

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
                    "broadcaster_user_id" : streamerID,
                    "user_id" : streamerID
                },
                "transport" : {
                    "method" : "websocket",
                    "session_id" : messageSessionID
                }
            }),
        });
        if (!response.ok){
            stopReadingChat(sessionID);
            return false;
        }
    } catch (error) {
        console.error(error.message);
        stopReadingChat(sessionID);
        return false;
    }

    ws.addEventListener("message", (event) => {
        try {
            const message = JSON.parse(event.data);
            if (message.metadata.message_type === "notification"){
                const messageData = message.payload.event;
                chatEvents.readMessage(messageData.broadcaster_user_id, messageData.chatter_user_id, 
                    messageData.chatter_user_login, messageData.message_id, messageData.message.text, sessionID);
            } 
        } catch (error) {
            console.error(error.message);
            return false;
        }
    });

    return true;
}

function stopReadingChat(sessionID){
    if(activeConnections.has(sessionID)){
        const connection = activeConnections.get(sessionID);
        connection.ws.close();
        activeConnections.delete(sessionID);
        return true;
    }
    return false;
}

module.exports = {
    startReadingChat,
    stopReadingChat
};