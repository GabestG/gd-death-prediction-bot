const express = require("express");
const db = require("../database/deathPrediction.js");

const cooldowns = new Map();

async function sendMessage(sessionID, message){

    let streamer = db.prepare(`
        SELECT access_token, twitch_user_id 
        FROM streamers 
        WHERE session_id_hash = ?;        
    `).get(sessionID);
    if (!streamer || !streamer.access_token || !streamer.twitch_user_id) return false;
    const accessToken = streamer.access_token;
    const streamerID = streamer.twitch_user_id;

    try {
        const response = await fetch("https://api.twitch.tv/helix/chat/messages", {
            method: "POST",
            headers: { 
                "Authorization" : `Bearer ${accessToken}`,
                "Client-Id" : process.env.TWITCH_CLIENT_ID,
                "Content-Type" : "application/json",
            },
            body: JSON.stringify({
                "broadcaster_id" : streamerID, 
                "sender_id" : streamerID, 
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

async function sendAnnouncement(sessionID, message, color){

    let streamer = db.prepare(`
        SELECT access_token, twitch_user_id 
        FROM streamers 
        WHERE session_id_hash = ?;        
    `).get(sessionID);
    if (!streamer || !streamer.access_token || !streamer.twitch_user_id) return false;
    const accessToken = streamer.access_token;
    const streamerID = streamer.twitch_user_id;

    try {
        const response = await fetch(`https://api.twitch.tv/helix/chat/announcements?broadcaster_id=${streamerID}&moderator_id=${streamerID}`, {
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

function getPoints(chatter_id, streamer_id){
    let chatterPoints = db.prepare(`
        SELECT points 
        FROM streamer_chatters 
        WHERE chatter_id = ? AND streamer_id = ?;        
    `).get(chatter_id, streamer_id);
    return chatterPoints.points;
}

function getChatterID(username){
    let chatter = db.prepare(`
        SELECT twitch_user_id 
        FROM chatters 
        WHERE username = ?;      
    `).get(username);
    return chatter.twitch_user_id;
}

function isOnCooldown(user, command) {
    const key = `${user}:${command}`;
    const now = Date.now();

    const lastUsed = cooldowns.get(key);

    if (lastUsed && now - lastUsed < 10000) {
        return true;
    }

    cooldowns.set(key, now);

    return false;
}

function readMessage(streamer_id, chatter_id, chatterName, message_id, message, sessionID){

    if (message === "-points"){

        if (isOnCooldown(chatter_id, "points")) return;

        let points = getPoints(chatter_id, streamer_id);

        sendMessage(sessionID, `@${chatterName} has ${points} points`);
    }
    if (message.startsWith("-points ")) {
        const username = message.split(" ")[1].replace("@", "").toLowerCase();

        let chatter = getChatterID(username);
        let points = getPoints(chatter, streamer_id);

        if (isOnCooldown(chatter_id, "points")) return;

        sendMessage(sessionID, `@${chatterName} has ${points} points`);
    }
    if (message === "-leaderboard") {
        
        if (isOnCooldown(chatter_id, "leaderboard")) return;

        const top = db.prepare(`
            SELECT points 
            FROM streamer_chatters 
            WHERE streamer_id = ? AND points > 0;        
        `).all(streamer_id);

        if (top.length == 0) {
            sendMessage(sessionID, "No points yet!");
            return;
        }

        //add leaderboard thing
        const text = top.map(([user, pts], i) => `${i + 1}. ${user} (${pts})`).join(" | ");

        client.say(channel, `Top players: ${text}`);
    }
    if (message === "-clear" && streamer_id === chatter_id) {
        
        db.prepare(`
            UPDATE streamer_chatters 
            SET points = 0
            WHERE streamer_id = ?;        
        `).run(streamer_id);

        sendMessage(sessionID, "All points have been cleared");
    }
    if (message.startsWith("-clear ")) {
        const username = message.split(" ")[1].replace("@", "").toLowerCase();
        if (username === chatterName){
            if (isOnCooldown(chatter_id, "clear")) return;
            db.prepare(`
                UPDATE streamer_chatters 
                SET points = 0
                WHERE streamer_id = ? AND chatter_id = ?;        
            `).run(streamer_id, chatter_id);
            sendMessage(sessionID, `${chatterName} points have been cleared`);
        }
        else if (chatter_id === streamer_id){
            let chatter = getChatterID(username);

            db.prepare(`
                UPDATE streamer_chatters 
                SET points = 0
                WHERE streamer_id = ? AND chatter_id = ?;        
            `).run(streamer_id, chatter);

            sendMessage(sessionID, `${username} points have been cleared`)
        }
    }
    if (message === "-disconnect" && streamer_id === chatter_id){
        //add disconnect function call

        console.log(`${streamer_id} disconnected`);
        sendMessage(sessionID, `GD Death Prediction Mod disconnected from chat`);
    }
    if (message === "-commands"){
        if (isOnCooldown(chatter_id, "commands")) return;
        sendMessage(sessionID, "List of commands: -leaderboard, -points (@username), -clear (@username), -disconnect");
    }
    
    //add point reading 
    if (!streamer.acceptingGuesses) return;

    if (streamer.guesses[user] !== undefined) return;

    const guess = parseInt(message);
    if (isNaN(guess)) return;
    if (guess < 0 || guess > 100) return;

    streamer.guesses[user] = guess;
}

module.exports = {
    sendMessage,
    sendAnnouncement,
    readMessage
};