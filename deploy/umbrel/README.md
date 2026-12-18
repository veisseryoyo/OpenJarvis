# OpenJarvis Groq edition for Umbrel

This build uses the upstream OpenJarvis chat UI. It adds a browser settings page and connects to GroqCloud from the server. It does not install Ollama, download local models, or enable agents, tool execution, connectors, speech, or analytics. The regular upstream build is unchanged.

## Setup

Open the app through Umbrel over trusted HTTPS. Keep Umbrel app proxy authentication enabled and do not forward the app port or add remote routes. The Groq account owner opens **Settings**, enters their own Groq API key, and chooses **Verify & save**. Verification lists available models without sending any chat. Select a supported model to chat. Visit Settings to replace or remove the key. No key is required to install or open Settings.

The key is saved as an owner-only file in the app's Docker volume. It is not returned by the settings API or saved by the app in browser storage. Keep the Docker volume private, and separately revoke a lost or compromised key in Groq. Removing the key here does not revoke it at Groq. Chat history is kept by OpenJarvis in the browser. Groq receives the messages and their conversation context when you send a prompt. Account quotas and billing depend on the Groq account.

## Package checks

```sh
VITE_UMBREL_GROQ=1 npm --prefix frontend run build
PYTHONPATH=src python -m pytest --noconftest tests/server/test_umbrel_groq.py -o addopts=''
docker build -f deploy/umbrel/Dockerfile -t openjarvis-groq-test .
```

The app exposes only its web settings and OpenAI-shaped model/chat routes to the same authenticated Umbrel browser origin. Groq credentials are not OpenJarvis server credentials. The runtime container does not publish a host port directly and does not need a privileged account or host mounts.
