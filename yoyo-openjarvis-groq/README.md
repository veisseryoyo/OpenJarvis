# OpenJarvis for Umbrel

This edition keeps the original OpenJarvis web interface and adds cloud provider Settings, turn-based voice calls, local memory and optional Home Assistant lights. It does not install Ollama or download local models. The regular upstream build is unchanged.

## Set up AI and English voice

1. Open the app through Umbrel over trusted HTTPS. Keep Umbrel app authentication on and do not forward the app port outside your home network.
2. In **Settings → AI provider**, select Groq, OpenAI, Gemini, OpenRouter or a trusted OpenAI-compatible HTTPS endpoint. Enter the provider account owner's API key, select the model and choose **Check model & save**. This checks the model catalog without sending prompts. Your first request checks whether the key can run that model. No key is needed to install the app or manage local memory.
3. Select **Start call** for a provider with compatible speech-to-text. Allow microphone access for this site. Speak, then pause to send. **Finish turn** sends a detected utterance early, **Interrupt** skips spoken output, and **End call** stops the microphone and output. Leaving Chat or switching tabs ends the call.
4. For optional spoken replies, add your own key in **Settings → Fish Audio (free spoken replies)**. Fish Audio uses only its native `s3-pro-free` model, subject to fair-use limits. It can read typed replies even when the chat provider has no microphone support. Fish does not transcribe audio for this app. Paste an optional Fish Audio voice ID into Settings on Umbrel and leave it out of public files. The first playback checks access to the key and voice. If the voice cannot be used, the reply remains available as text.

The optional **Try faster turns for this session** switch in Settings ends the pause a little sooner and, with a compatible streaming provider and cloud speech route, starts the first complete sentence before the full reply finishes. It is off on every reload and can be turned off if it cuts in too soon. It does not add an OpenRouter microphone path or switch voice models.

Only OpenRouter's `openrouter/free` router or `:free` chat model IDs are available for the OpenRouter preset. It does not fall back to paid models or send OpenRouter audio requests. Gemini's compatible path is chat-only here. Other presets and custom endpoints can charge the account; the app asks you to acknowledge that before saving. A provider that supports speech-to-text can use its supported text-to-speech route, Fish, or an installed offline English voice. Without any of those, replies show as text.

## Memory and privacy

The selected chat provider receives chat and, when configured, microphone recordings or reply text for voice. If Fish Audio is enabled, it receives just the text it is asked to speak. Provider keys and manually saved notes stay in the app's Umbrel volume. The browser does not persist chat, audio, transcripts or API keys. [Chat memory](SETUP.md) automatically saves completed text turns to Umbrel or a signed-in Firebase project unless you pause it. Voice transcripts save after the call ends; audio is never retained. Switching providers clears the current browser session. **Recall** is opt-in each time and sends up to three matching notes to the selected chat provider on later turns. **Forget** deletes a note from Umbrel, not any copy already sent to a provider. Removing a key from Settings does not revoke it with the provider.

## Optional Home Assistant lights

Use **Settings → Home Assistant**. The Home Assistant owner creates a dedicated, local-only, **non-admin** user and generates a long-lived access token in that user's Security profile. Standard Home Assistant tokens are not limited to individual entities. Keep the token private. The app verifies the token belongs to a non-admin user, stores it on Umbrel and keeps its own list of approved individual lights. HTTPS is preferred. Plain HTTP sends the token across the LAN without encryption and requires separate acknowledgment.

Use a private IPv4 address or a reachable `.local` address. The app does not scan the network. Use **Connect and find lights**, then pick the individual lights to allow. Try `turn on kitchen lamp` with an exact approved name, then confirm the one light on screen. If you speak the request, your speech-to-text provider receives that recording, including any device names you say. The light match, confirmation and command travel directly between the local app and Home Assistant. The token and full device list do not go to the AI provider. Locks, doors, cameras, switches, scenes and light groups are not supported. Anyone signed in to this Umbrel app can confirm changes to approved lights.

## Package checks

```sh
VITE_UMBREL_GROQ=1 npm --prefix frontend run build
PYTHONPATH=src python -m pytest --noconftest tests/server/test_umbrel_{groq,home,provider,chat_memory}.py -o addopts=''
docker build -f deploy/umbrel/Dockerfile -t openjarvis-umbrel-test .
```

The runtime does not publish a host port directly and needs no privileged account or host mount.

This tile is separate from OpenJarvis Voice and uses its own prebuilt image. Use the Umbrel tile rather than building on the server.
