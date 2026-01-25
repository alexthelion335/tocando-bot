import { Client, Events, GatewayIntentBits, REST, Routes, SlashCommandBuilder, ChatInputCommandInteraction, ActionRowBuilder, StringSelectMenuBuilder, ComponentType } from 'discord.js';
import Config from './config.json' with { type: 'json' };
import { PassThrough } from 'stream';
// @ts-ignore
import search from 'yt-search';
import { joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus, getVoiceConnection } from '@discordjs/voice';
import { YtDlp } from 'ytdlp-nodejs';

const { token, clientId } = Config;

// Create a singleton ytdlp instance
let ytdlp: YtDlp | null = null;

function getYtdlp() {
  if (!ytdlp) {
    console.log('Initializing yt-dlp...');
    ytdlp = new YtDlp();
  }
  return ytdlp;
}

const commands = [
  new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play a song from YouTube')
    .addStringOption(option =>
      option.setName('query')
        .setDescription('Song name or YouTube URL')
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName('stop')
    .setDescription('Stop playing and leave the voice channel'),
].map(command => command.toJSON());

const rest = new REST({ version: '10' }).setToken(token);

try {
  console.log('Started refreshing application (/) commands.');

  await rest.put(Routes.applicationCommands(clientId), { body: commands });

  console.log('Successfully reloaded application (/) commands.');
} catch (error) {
  console.error(error);
}

const client = new Client({ 
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

client.on(Events.ClientReady, readyClient => {
  console.log(`Logged in as ${readyClient.user.tag}!`);
});

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === 'play') {
    await handlePlay(interaction);
  } else if (interaction.commandName === 'stop') {
    await handleStop(interaction);
  }
});

async function handlePlay(interaction: ChatInputCommandInteraction) {
  const query = interaction.options.getString('query');

  // Get member's voice channel
  const member = await interaction.guild?.members.fetch(interaction.user.id);
  const voiceChannel = member?.voice.channel;

  if (!voiceChannel) {
    return await interaction.reply({ content: 'You need to be in a voice channel!', ephemeral: true });
  }

  if (!query) {
    return await interaction.reply({ content: 'Please provide a song name or URL!', ephemeral: true });
  }

  const permissions = voiceChannel.permissionsFor(interaction.client.user);
  if (!permissions?.has('Connect') || !permissions?.has('Speak')) {
    return await interaction.reply({ content: 'I need Connect and Speak permissions!', ephemeral: true });
  }

  await interaction.deferReply();

  try {
    let videoUrl: string;

    // Check if it's already a YouTube URL
    if (query.includes('youtube.com') || query.includes('youtu.be')) {
      videoUrl = query;
    } else {
      // Search YouTube
      const results = await search(query);
      if (!results.videos || results.videos.length === 0) {
        return await interaction.editReply('No videos found for that search!');
      }

      // Let the user pick from the top 7 results (or fewer if not available)
      const maxResults = Math.min(7, results.videos.length);

      if (maxResults > 1) {
        const options = results.videos.slice(0, maxResults).map((v: any) => ({
          label: (v.title || 'Untitled').slice(0, 100),
          description: ((v.author && v.author.name) ? `${v.author.name}` : '')
            .slice(0, 100),
          value: v.url,
        }));

        const customId = `select_video_${interaction.id}`;

        const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(customId)
            .setPlaceholder('Choose a track to play')
            .addOptions(options)
        );

        await interaction.editReply({ content: `Select a video from the top ${maxResults} results:`, components: [row] });

        const replyMessage = await interaction.fetchReply();

        try {
          // Wait for the user to pick an option (30s)
          const selectInteraction = await (replyMessage as any).awaitMessageComponent({
            filter: (i: any) => i.customId === customId && i.user.id === interaction.user.id,
            componentType: ComponentType.StringSelect,
            time: 30000,
          });

          const selectedUrl = selectInteraction.values[0];
          const selectedVideo = results.videos.find((v: any) => v.url === selectedUrl);

          await selectInteraction.update({ content: `🎵 Now playing: **${selectedVideo?.title || 'Selected track'}**`, components: [] });

          videoUrl = selectedUrl;
        } catch (err) {
          await interaction.editReply({ content: 'No selection made. Cancelled.', components: [] });
          return;
        }
      } else {
        videoUrl = results.videos[0].url;
      }
      console.log('Selected video URL:', videoUrl);
    }

    if (!interaction.guild || !interaction.guildId) {
      return await interaction.editReply('This command can only be used in a server!');
    }

    // Join voice channel and play audio
    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: interaction.guildId,
      adapterCreator: interaction.guild.voiceAdapterCreator as any,
    });

    const player = createAudioPlayer();
    
    try {
      console.log('Fetching YouTube stream for:', videoUrl);
      
      const ytdlpWrap = getYtdlp();
      
      console.log('Getting video info and stream...');
      
      // Get audio stream using yt-dlp
      const passThrough = new PassThrough();
      const audioStream = ytdlpWrap.stream(videoUrl, {
        format: 'bestaudio[ext=m4a]/bestaudio',
      });
      
      audioStream.pipe(passThrough);

      console.log('Creating audio resource from stream...');
      const resource = createAudioResource(passThrough);
      
      player.play(resource);
      connection.subscribe(player);

      // player.on(AudioPlayerStatus.Idle, () => {
      //   console.log('Player went idle, destroying connection');
      //   connection.destroy();
      // });

      player.on('error', (error) => {
        console.error('Audio player error:', error);
        connection.destroy();
      });

      connection.on('error', (error) => {
        console.error('Voice connection error:', error);
      });

      const videoTitle = query;
      //await interaction.editReply(`🎵 Now playing: **${videoTitle}**`);
      console.log('Successfully started playing');
    } catch (audioError: any) {
      console.error('Error in audio playback:', audioError);
      connection.destroy();
      await interaction.editReply(`Could not play this video: ${audioError.message || 'Unknown error'}`);
    }
  } catch (error) {
    console.error('Error in handlePlay:', error);
    await interaction.editReply('An error occurred while trying to play the song.');
  }
}

async function handleStop(interaction: ChatInputCommandInteraction) {
  if (!interaction.guild || !interaction.guildId) {
    return await interaction.reply({ content: 'This command can only be used in a server!', ephemeral: true });
  }

  const connection = getVoiceConnection(interaction.guildId);

  if (!connection) {
    return await interaction.reply({ content: 'The bot is not in a voice channel!', ephemeral: true });
  }

  try {
    connection.destroy();
    await interaction.reply('⏹️ Stopped playing and left the voice channel.');
  } catch (error) {
    console.error('Error in handleStop:', error);
    await interaction.reply({ content: 'An error occurred while disconnecting.', ephemeral: true });
  }
}

client.login(token);