# OpenJarvis Groq for Umbrel

This tile is separate from OpenJarvis Voice. It runs the original OpenJarvis web interface with voice controls without installing Ollama or downloading a local model. The prebuilt image uses its own `openjarvis-groq-*` tag, separate from Family Hub and Voice.

1. Open OpenJarvis Groq from the Umbrel dashboard over trusted HTTPS. Keep Umbrel app login on.
2. The Groq account owner opens **Settings** and selects **Verify & save** with their own key. Do not put the key in this repository, in chat, or in the Compose file.
3. Select **Start call**, allow the microphone, and speak. A pause sends the turn. **End call** releases the microphone. English and Saudi Arabic replies can be spoken by Groq. Hebrew replies use an installed offline voice when available, otherwise show as text. Groq receives voice clips, chats, and relevant notes when you enable Recall; quotas and billing belong to the account.
4. **Memory** lets you save and forget notes on Umbrel. Recall is off when the app opens. The `groq_settings` Docker volume stores the key and notes; keep it private. Recordings and session transcripts are not saved by the app.

Keep the app on the home network. Do not disable Umbrel app authentication, forward ports, or add public tunnels. The icon is from the OpenJarvis project; its source license is included.
