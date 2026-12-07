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
    if (chatterPoints == null) return 0;

    return chatterPoints.points;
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

        let points = db.prepare(`
        SELECT points 
        FROM streamer_chatters 
        WHERE streamer_id = ? AND username = ?;        
        `).get(streamer_id, username);
        if (points == null){
            return sendMessage(sessionID, `@${username} has 0 points`);
        }

        if (isOnCooldown(chatter_id, "points ")) return;

        sendMessage(sessionID, `@${username} has ${points.points} points`);
    }
    if (message === "-leaderboard") {
        
        if (isOnCooldown(chatter_id, "leaderboard")) return;

        const leaderboard = db.prepare(`
            SELECT points, username 
            FROM streamer_chatters 
            WHERE streamer_id = ? AND points > 0
            ORDER BY points DESC
            LIMIT 10;       
        `).all(streamer_id);

        if (leaderboard.length == 0) {
            sendMessage(sessionID, "No points yet!");
            return;
        }

        const text = leaderboard.map((row, i) => `${i + 1}. ${row.username} (${row.points})`).join(" | ");
        sendMessage(sessionID, `Top players: ${text}`);
    }
    if (message === "-clear" && streamer_id === chatter_id) {

        db.prepare(`
            UPDATE streamer_chatters 
            SET points = 0
            WHERE streamer_id = ?;        
        `).run(streamer_id);

        sendMessage(sessionID, "All points have been cleared");
    }
    else if (message.startsWith("-clear ")) {
        const username = message.split(" ")[1].replace("@", "").toLowerCase();
        if (username === chatterName.toLowerCase()){
            if (isOnCooldown(chatter_id, "clear")) return;

            if (getPoints(chatter_id, streamer_id) == 0){
               return sendMessage(sessionID, `${chatterName} has no points`);
            } 
            db.prepare(`
                UPDATE streamer_chatters 
                SET points = 0
                WHERE streamer_id = ? AND chatter_id = ?;        
            `).run(streamer_id, chatter_id);
            sendMessage(sessionID, `${chatterName} points have been cleared`);
        }
        else if (chatter_id === streamer_id){

            let chatterPoints = db.prepare(`
                SELECT points 
                FROM streamer_chatters 
                WHERE streamer_id = ? AND username = ?;        
            `).get(streamer_id, username);

            if (chatterPoints == null){
               return sendMessage(sessionID, `${username} has no points`);
            } 
            db.prepare(`
                UPDATE streamer_chatters 
                SET points = 0
                WHERE streamer_id = ? AND username = ?;        
            `).run(streamer_id, username);

            sendMessage(sessionID, `${username} points have been cleared`);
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
}

module.exports = {
    sendMessage,
    sendAnnouncement,
    readMessage
};