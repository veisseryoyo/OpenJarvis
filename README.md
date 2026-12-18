# Yoyo OpenJarvis Preview

This temporary community store contains one app: **OpenJarvis**. It uses the original OpenJarvis interface and does not replace the Yoyo store or OpenJarvis Voice. The app pulls a prebuilt image and does not download local models.

Only install once Umbrel is healthy and has enough free disk space. In the Umbrel dashboard, open the tile over trusted HTTPS and check **Settings**. A fresh install has no saved AI or Fish Audio key, Home Assistant is disconnected and saved chats use Umbrel. Open **Chat → Chat memory**, pin a harmless note, and reload. In **Memory → Saved chats**, view the note, confirm no transcript was saved, and delete the saved chat. No cloud account or actual light change is needed for that check.

Chat history and faster calls are off by default. If you want Firebase for new saved chats, use your own project and follow the [Firebase setup and security rules](yoyo-openjarvis-groq/SETUP.md). Store switching does not copy saved data. OpenRouter only runs free chat models and doesn't take microphone input in this app. Fish Audio can read typed replies using only its free speech model. Keep app login on and do not expose the app beyond your home network.

The 0.6.0 source is on `umbrel-chat-memory`; this branch is the one-app preview store.
