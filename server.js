/*
    This is the server for the Death Prediction Geode mod. 

    The server is hosted on Oracle Cloud and is only used for the mod. 

    The server handles the following systems: 
    
    1. Streamer authentication
        The Geode mod has a permanent clientToken that will be checked at the start of every session. 
        If it matches the one stored on the server, the server generates a sessionToken for that session,
        which will be used to secure the requests the mod is gonna send for predictions. 
        This is done in /session

    2. Twitch connection
        - authState stores per-streamer connection status
        - /connect can be called with the button in the mod settings of the Geode mod
        - The streamer has to verify connection by typing -verify in their Twitch chat

    3. Twitch bot (tmi.js)
        - Sends messages in the chat
        - Handles custom commands
        - Manages joining/leaving channels
        - Distributes points and keeps track of them on a leaderboard
    
    4. Prediction system
        - Viewers send predictions in Twitch chat and the Twitch bot stores them
        - Winners are calculated after death and completion 
        - Guesses reset after every round
    
    I hope this isn't too messy or complicated to understand. If you have questions ask me on Discord: @gabest_
*/

require("dotenv").config();

const express = require("express");
const tmi = require("tmi.js");

const app = express();
const fs = require("fs");
app.use(express.json());

let data = loadData();
let authState = loadAuth();
const cooldowns = new Map();

function loadAuth() {
    try {
        return JSON.parse(fs.readFileSync("auth.json", "utf8"));
    } catch {
        return {};
    }
}

function saveAuth() {
    fs.writeFileSync("auth.json.tmp", JSON.stringify(authState, null, 2));
    fs.renameSync("auth.json.tmp", "auth.json");
}

function loadData() {
    try {
        return JSON.parse(fs.readFileSync("points.json", "utf8"));
    } catch (err) {
        console.error("Failed to load points.json", err);

        if (fs.existsSync("points.json")){
            process.exit(1);
        }
        return { streamers: {} };
    }
}

function saveData() {

    // cleanData is separating the points from the other data
    const cleanData = {
        streamers: {}
    };

    for (const [name, streamer] of Object.entries(data.streamers)) {

        cleanData.streamers[name] = {
            points: streamer.points || {}
        };
    }

    fs.writeFileSync("points.json.tmp", JSON.stringify(cleanData, null, 2));
    fs.renameSync("points.json.tmp", "points.json");
}

function getStreamer(streamer) {
    streamer = streamer.replace("#", "").toLowerCase();

    if (!data.streamers[streamer]) {
        data.streamers[streamer] = {
            points: {},
            guesses: {},
            acceptingGuesses: false
        };
    }

    return data.streamers[streamer];
}

// 10s per user cooldown for chat commands to prevent spam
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

const client = new tmi.Client({
    identity: {
        username: process.env.TWITCH_USERNAME,
        password: process.env.TWITCH_OAUTH
    }
});

client.on("disconnected", (reason) => {
    console.log("Disconnected:", reason);
});

client.on("message", (channel, tags, message, self) => {
    if (self) return;

    const user = tags.username.toLowerCase();
    const streamer = getStreamer(channel);
    const streamerName = channel.replace("#", "").toLowerCase();
    const msg = message.toLowerCase();

    if (msg === "-verify") {

        const auth = authState[user];
        console.log("VERIFY ATTEMPT", user, auth);

        if (!auth || auth.state !== "PENDING" || streamerName !== user){
            console.log("No auth request or wrong state for", user, "STATE:", auth.state);
            return;
        }

        auth.state = "VERIFIED";
        auth.clientToken = auth.pendingClientToken
        delete auth.pendingClientToken;
        auth.sessionToken = generateToken();

        saveAuth();

        console.log("VERIFIED", user);

        client.say(channel, "GD Death Prediction Bot connected");
    }

    if (msg === "-points"){

        if (isOnCooldown(user, "points")) return;

        const score = streamer.points[user] || 0;
        client.say(channel, `@${user} has ${score} points`);
    }
    if (msg.startsWith("-points ")) {
        const target = msg.split(" ")[1].replace("@", "").toLowerCase();
        const score = streamer.points[target] || 0;

        if (isOnCooldown(user, "points")) return;

        client.say(channel, `${target} has ${score} points`);
    }
    if (msg === "-leaderboard") {
        
        if (isOnCooldown(user, "leaderboard")) return;

        const top = Object.entries(streamer.points).sort((a, b) => b[1] - a[1]).slice(0, 5);

        if (top.length === 0) {
            client.say(channel, "No points yet!");
            return;
        }

        const text = top.map(([user, pts], i) => `${i + 1}. ${user} (${pts})`).join(" | ");

        client.say(channel, `Top players: ${text}`);
    }
    if (msg === "-clear" && streamerName === user) {
        streamer.points = {};
        saveData();

        client.say(channel, "All points have been cleared");
    }
    if (msg.startsWith("-clear ")) {
        const target = msg.split(" ")[1].replace("@", "").toLowerCase();
        if (target === user){
            if (isOnCooldown(user, "clear")) return;
            delete streamer.points[target];
            client.say(channel, `${target} points have been cleared`);
        }
        else if (user === streamerName){
            delete streamer.points[target];
            client.say(channel, `${target} points have been cleared`)
        }
        saveData();
    }
    if (msg === "-disconnect" && streamerName === user){
        const streamer = streamerName;
        const auth = authState[streamer];

        getStreamer(streamer).guesses = {};

        delete authState[streamer];
        saveAuth();

        console.log(`${streamer} disconnected`);
        client.say(streamer, `GD Death Prediction Mod disconnected from chat`);
        client.part(streamer); 
    }
    if (msg === "-commands"){
        if (isOnCooldown(user, "commands")) return;
        client.say(channel, "List of commands: -leaderboard, -points (@username), -clear (@username), -disconnect");
    }
    
    /* This is where the bot reads and stores guesses. 
    When prediction starts, acceptingGuesses will be set true and the bot checks if the message is a valid guess.
    */
    if (!streamer.acceptingGuesses) return;

    if (streamer.guesses[user] !== undefined) return;

    const guess = parseInt(message);
    if (isNaN(guess)) return;
    if (guess < 0 || guess > 100) return;

    streamer.guesses[user] = guess;
});

client.connect();

client.on("connected", async ()=> {
    // This will run for example if the server restarts. All authStates will be checked and the bot will join the streamers. 
    for (const [streamer, auth] of Object.entries(authState)){
        if (auth.state === "VERIFIED" || auth.state === "ACTIVE"){
            try {
                await client.join(streamer);
                console.log(`Joined ${streamer}`);
            }
            catch (err) {
                console.log(`Failed to join ${streamer}`, err);
            }
        }
    }
});

app.use(express.json());

app.get("/ping", (req, res) =>{
    res.json({ ok: true});
});

app.get("/status/:streamer", (req, res) => {
    // The Geode mod needs to check the status of the streamer. 
    const streamer = req.params.streamer.toLowerCase();
    const auth = authState[streamer];

    if (!auth) {
        return res.json({ state: "DISCONNECTED" });
    }

    // if the clientToken is wrong and the state is not VERIFIED or ACTIVE, then it is a new streamer
    if (auth.clientToken !== req.headers["client"]){
        if (auth.state === "VERIFIED" || auth.state === "ACTIVE"){
            return res.json({ state: "ERROR"});
        }
        return res.json({ state: auth.state });
    }

    // delete old pending states
    if (auth.state === "PENDING") {
        if (Date.now() - auth.requestedAt > 60000) {
            delete authState[streamer];
            saveAuth();
            return res.json({ state: "DISCONNECTED"});
        }
    }

    console.log("STATUS", streamer, auth);
    res.json({ state: auth.state });
});

app.post("/connect/:streamer", async (req, res) =>{
    // This will run after clicking the Connect button in the mod settings
    const streamer = req.params.streamer.toLowerCase();
    const auth = authState[streamer];

    if (auth && (auth.state === "ACTIVE" || auth.state === "VERIFIED")){
        return res.status(403).send("Already active");
    }

    authState[streamer] = {
        state: "PENDING", requestedAt: Date.now(), pendingClientToken: req.headers["client"]
    };
    saveAuth();
    await client.join(streamer);
    console.log(`${streamer} connected`);

    setTimeout(() => {
        client.say(streamer, `${streamer} type -verify to connect GD Death Prediction Mod to your chat`);
    }, 1500);

    res.sendStatus(200);
});

app.post("/cancel/:streamer", async (req, res) => {
    // This will run if you exit the mod settings
    const streamer = req.params.streamer.toLowerCase();
    const auth = authState[streamer];

    if (auth && auth.state === "PENDING") {
        delete authState[streamer];
        console.log(`${streamer} auth cancelled`);
        await client.part(streamer);
        saveAuth();
    }

    res.sendStatus(200);
});

app.post("/disconnect/:streamer", async (req, res) =>{
    // This will run after clicking the disconnect button in the mod settings
    const token = req.headers.authorization;
    const streamer = req.params.streamer.toLowerCase();
    const auth = authState[streamer];

    if (!auth || auth.sessionToken !== token){
        return res.sendStatus(403);
    }

    getStreamer(streamer).guesses = {};

    // AuthState will be deleted, but points are saved and will stay after reconnecting
    delete authState[streamer];
    saveAuth();

    console.log(`${streamer} disconnected`);
    client.say(streamer, `GD Death Prediction Mod disconnected from chat`);
    await client.part(streamer);

    res.sendStatus(200);
});

app.post("/session/:streamer", (req, res) => {
    // This generates the sessionToken and sets state to ACTIVE
    const streamer = req.params.streamer.toLowerCase();

    const auth = authState[streamer];

    if (!auth || (auth.state !== "VERIFIED" && auth.state!== "ACTIVE")) {
        return res.status(403).send("Not ready");
    }
    if (auth.clientToken !== req.headers["client"]){
        return res.status(403).send("Wrong client");
    }

    auth.sessionToken = generateToken();
    console.log(`${streamer} sessiontoken generated`);

    auth.state = "ACTIVE";
    saveAuth();
    getStreamer(streamer).guesses = {};

    res.json({
        token: auth.sessionToken
    });
});

app.post("/go/:streamer/:message", (req, res) => {
    // The go event. Starts accepting guesses and sends the go message. 
    const streamerName = req.params.streamer.toLowerCase()
    const auth = authState[streamerName];
    const token = req.headers.authorization;

    if (!auth || auth.sessionToken !== token){
        return res.sendStatus(403);
    }
    
    const streamer = getStreamer(req.params.streamer);

    streamer.guesses = {};
    streamer.acceptingGuesses = true;

    const message = decodeURIComponent(req.params.message);
    client.say(streamerName, message);

    res.sendStatus(200);
});

app.post("/stop/:streamer/:message/", (req, res) => {
    // The stop event. Stops accepting guesses and sends the stop message. 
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

    /* 
        The winner calculation system:
        - Closest to death within range wins
        - If tie enabled, multiple users with same closest difference from death win 
        - If stop enabled, no winners are calculated. 
        It means that the death happened before the prediction ended and the setting was turned on.
    */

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

                // points formula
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

                // more points for completion
                reward = Math.round(guess / 100 * mult * 2);

                if (reward < 2) {
                    reward = 2;
                }

                streamer.points[user] += reward;
            }

            saveData();
            const winners = winner.map(w => w.user).join(", ");
            saveData();

            client.say(streamerName, `GG!! ${req.params.streamer} beat the level, ${winners} won! Reward: ${reward} points!`);
        }
        else{
            client.say(streamerName, `GG!! ${req.params.streamer} beat the level, but nobody guessed that...`);
        }
    }, delay);
});

function generateToken() {
    return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

app.listen(3000, "0.0.0.0", () => {
    console.log("Server running on port 3000");
});