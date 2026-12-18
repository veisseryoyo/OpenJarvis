# Yoyo OpenJarvis Preview

This temporary community store contains one app: **OpenJarvis**. It uses the original OpenJarvis interface and does not replace the Yoyo store or OpenJarvis Voice. The app pulls a prebuilt image and does not download any local model.

Only install once Umbrel is healthy and has enough free disk space. Open the tile from Umbrel over trusted HTTPS. The initial check does not need credentials or a real light change: open Settings and confirm that no AI or Fish Audio key is saved and that Home Assistant is disconnected. Then save a harmless memory note, reload to check that it persisted, and delete it.

For later use, choose an AI provider and add your own API key in Settings. OpenRouter only runs free chat models and doesn't support microphone calls in this app. If you want replies read aloud, add your Fish Audio key and, optionally, a voice ID in Settings on Umbrel. Fish uses only its free speech model. A voice ID isn't needed for installation. Keep app login on and don't expose the app beyond the home network.

The source is on `umbrel-provider-choice`; this branch is the one-app preview store.
