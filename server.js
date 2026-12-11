require("dotenv").config();

const express = require("express");
const app = express();
const db = require("./database/deathPrediction.js");
const twitchAuth = require("./twitch/auth.js");
const chatEvents = require("./twitch/chatEvents.js");
const chatReader = require("./twitch/chatReader.js");
app.use(express.json());
app.use("/twitch", twitchAuth.router);

let streamers = new Map();

function checkSession(sessionID){
    if (sessionID == null) return null;

    const sessionHash = twitchAuth.hashSessionID(sessionID);
    let savedSessionID = db.prepare(`
    SELECT session_id_hash 
    FROM streamers 
    WHERE session_id_hash = ?;        
    `).get(sessionHash);
    if (savedSessionID == null) return null;
    return sessionHash;
}

app.post("/startup", async (req, res) =>{
    const sessionHash = checkSession(req.body.sessionID);
    if (!sessionHash) return res.sendStatus(401);

    const response = await chatEvents.sendMessage(sessionHash, "Death prediction 2.0 is here!");
    
    if(response){
        const confirmation = await chatReader.startReadingChat(sessionHash);
        if (confirmation){  
            return res.sendStatus(200);
        }
    }
    return res.sendStatus(401);
});

app.get("/ping", (req, res) =>{
    res.json({ ok: true});
});

app.post("/go", async (req, res) => {
    const sessionHash = checkSession(req.body.sessionID);
    if (!sessionHash) return res.sendStatus(401);

    const message = req.body.message;;

    streamers.set(sessionHash, {
        guesses: {},
        acceptingGuesses: true
    });

    const response = await chatEvents.sendMessage(sessionHash, message);
    if(!response) return res.sendStatus(401);

    res.sendStatus(200);
});

app.post("/stop/:streamer/:message/", (req, res) => {
    const streamerName = req.params.streamer.toLowerCase()
    const auth = authState[streamerName];
    const token = req.headers.authorization;

    if (!auth || auth.sessionToken !== token){
        return res.sendStatus(403);
    }
    
    const streamer = getStreamer(req.params.streamer);

    streamer.acceptingGuesses = false;
    const message = decodeURIComponent(req.params.message);
    client.say(streamerName, message);
    
    res.sendStatus(200);
});

app.post("/death/:streamer/:percent/:range/:delay/:tie/:mult/:stop", async (req, res) => {
    const streamerName = req.params.streamer.toLowerCase()
    const auth = authState[streamerName];
    const token = req.headers.authorization;

    if (!auth || auth.sessionToken !== token){
        return res.sendStatus(403);
    }

    const streamer = getStreamer(req.params.streamer);
    const death = parseInt(req.params.percent);
    const range = parseInt(req.params.range);
    const delay = parseFloat(req.params.delay) * 1000;
    const mult = parseInt(req.params.mult);
    const tie = req.params.tie;
    const stop = req.params.stop;

    res.sendStatus(200);

    let winner = [];
    let bestDiff = range;

    setTimeout(() =>{
        if (stop === "1"){
            client.say(streamerName, `Death before prediction ended! No winner selected.`);
            return;
        }
    
        for (const [user, guess] of Object.entries(streamer.guesses)) {
            const diff = Math.abs(guess - death);
                
            if (diff < bestDiff) {
                bestDiff = diff;
                winner = [{ user, guess }];
            }
            else if (tie === "1" && diff === bestDiff){
                winner.push({ user, guess})
            }
        }

        if (winner.length > 0) {

            let reward = 0;

            for (const { user, guess } of winner){
                if (!streamer.points[user]) {
                    streamer.points[user] = 0;
                }

                reward = Math.round(guess / 100 * mult);

                if (reward < 1) {
                    reward = 1;
                }

                streamer.points[user] += reward;
            }

            saveData();
            const winners = winner.map(w => w.user).join(", ");

            client.say(streamerName, `${winners} won! Reward: ${reward} points! (Death: ${death}%)`);
        }
        else{
            client.say(streamerName, `Nobody won... (Death: ${death}%)`);
        }
    }, delay);
});

app.post("/complete/:streamer/:delay/:tie/:mult", async (req, res) => {
    const streamerName = req.params.streamer.toLowerCase()
    const auth = authState[streamerName];
    const token = req.headers.authorization;

    if (!auth || auth.sessionToken !== token){
        return res.sendStatus(403);
    }

    const streamer = getStreamer(req.params.streamer);
    const tie = req.params.tie;
    const mult = parseInt(req.params.mult); 
    const delay = parseFloat(req.params.delay) * 1000;

    res.sendStatus(200);

    let winner = [];

    setTimeout(() =>{
        for (const [user, guess] of Object.entries(streamer.guesses)) {
                
            if (guess === 100) {
                winner.push({ user, guess});

                if (tie === "0") break;
            }
        }

        if (winner.length > 0) {
            for (const { user, guess } of winner){
                if (!streamer.points[user]) {
                    streamer.points[user] = 0;
                }

                reward = Math.round(guess / 100 * mult * 2);

                if (reward < 2) {
                    reward = 2;
                }

                streamer.points[user] += reward;
            }

            const winners = winner.map(w => w.user).join(", ");
            saveData();

            client.say(streamerName, `GG!! ${req.params.streamer} beat the level, ${winners} won! Reward: ${reward} points!`);
        }
        else{
            client.say(streamerName, `GG!! ${req.params.streamer} beat the level, but nobody guessed that...`);
        }
    }, delay);
});

app.listen(3000, "127.0.0.1", async () => {
    console.log("Server running on port 3000");

    const result = await twitchAuth.tokenValidationCheck(); 
    if (result == true){
        setInterval(twitchAuth.tokenValidationCheck, 60 * 60 * 1000);
    }
});