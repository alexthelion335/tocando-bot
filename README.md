# Tocando Bot
This Discord bot, written in Node.js, is a very simple music bot. It can play any audio file or audio stream that can be accessed on the internet. If you want an easy way to play a file from one's computer, the file can be uploaded to Discord, and the link can be used to play it. It has no queue(though I plan to add it at some point in the future). I recently added YouTube support. This bot was written in February 2021 and uploaded to GitHub in September 2021.

## Commands
$help - displays a help message
<br>$about - gives an about message
<br>$play [url] - plays a song with url(only audio files and YouTube links are supported) or searches YouTube for the song
<br>$stop - makes Tocando leave the channel

## Dependencies
This bot requires discord.js@12.5.3, @discordjs/opus, ytdl-core, and ytsr.

## Development
To run this bot locally from your computer: 
```zsh
npm install
npm start
```