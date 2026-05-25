const express = require("express");
const app = express();

app.get("/ping", (req,res)=>res.json({ok:true}));

app.listen(3000,"0.0.0.0", () =>{
    console.log("TEST SERVER RUNNING");
})