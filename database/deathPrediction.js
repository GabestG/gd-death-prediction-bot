const Database = require("better-sqlite3");
const path = require("path");
const dbPath = path.join(__dirname, "death_prediction.db");
const db = new Database(dbPath);
db.pragma("foreign_keys = ON");

db.exec(`
    CREATE TABLE IF NOT EXISTS streamers (
        id INTEGER PRIMARY KEY,
        twitch_user_id TEXT NOT NULL UNIQUE,
        login TEXT NOT NULL,
        access_token TEXT,
        refresh_token TEXT,
        session_id_hash TEXT
    );

    CREATE TABLE IF NOT EXISTS chatters (
        id INTEGER PRIMARY KEY,
        twitch_user_id TEXT NOT NULL UNIQUE,
        username TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS streamer_chatters (
        streamer_id INTEGER NOT NULL,
        chatter_id INTEGER NOT NULL,
        points INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (streamer_id, chatter_id),
        FOREIGN KEY (streamer_id) REFERENCES streamers(id),
        FOREIGN KEY (chatter_id) REFERENCES chatters(id)
    );
`);

module.exports = db;