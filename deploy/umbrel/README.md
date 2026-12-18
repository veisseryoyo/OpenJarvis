# OpenJarvis voice console for Umbrel

Run the Jarvis web console on Umbrel. This edition uses the linked OpenJarvis request models and deployment base, with its existing browser interface and added voice-call controls. It does not install Ollama or local inference models, or enable connector access, tools, autonomous agents, or analytics. The regular upstream build is unchanged.

## Set up a voice call

1. Open the app from Umbrel over trusted HTTPS. Keep Umbrel app proxy authentication turned on. Don't forward the app port outside the home network.
2. The Groq account owner opens **Settings**, enters their own key, and chooses **Verify & save**. Verification lists available models; it does not send media or prompts. No key is required to install the app, see the console, or manage local memory.
3. Choose **Start call** and allow microphone access on this site. Speak, then pause for your turn to send. **Finish turn** can send an already-detected utterance early. **End call** stops input and output immediately. The app also ends the call if you switch tabs, leave it idle, or leave the console for Settings or Memory.
4. Voice is turn-based: the microphone is muted while Jarvis transcribes, thinks, and speaks. Press **Interrupt** during playback to skip the reply. Use the keyboard button if you want to type instead.

Microphone recordings go to Groq Whisper for transcription, and chat goes to Groq for inference. Replies are spoken through Groq Orpheus in English or Saudi Arabic. Hebrew replies use an installed offline browser voice when available, otherwise appear as text. The app does not save audio or transcripts. An open Groq request may still complete and count toward the account's usage if disconnected. Groq quotas and billing depend on the account.

## Memory and privacy

**Memory** saves only notes you explicitly add. Notes and the Groq key survive restarts in the app's Umbrel Docker volume; they are not saved by the app in browser storage. **Recall** is off when you open the app. Switching it on sends up to three matching notes as context on later turns. **Forget** deletes a note locally, not any copies already sent to Groq. Removing the key locally does not revoke it in Groq. Keep the app volume private.

## Package checks

```sh
VITE_UMBREL_GROQ=1 npm --prefix frontend run build
PYTHONPATH=src python -m pytest --noconftest tests/server/test_umbrel_groq.py -o addopts=''
docker build -f deploy/umbrel/Dockerfile -t openjarvis-groq-test .
```

The runtime does not publish a host port directly and uses no privileged account or host mounts.
