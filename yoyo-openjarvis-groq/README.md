# OpenJarvis Groq for Umbrel

This tile is separate from OpenJarvis Voice. The server runs the OpenJarvis chat UI and uses the account owner's Groq API key for inference. It does not install a model or Ollama. The container image is hosted in the store's existing registry package under its own `openjarvis-groq-*` tag; it does not replace the Family Hub or Voice images.

1. Open OpenJarvis Groq from the Umbrel dashboard over trusted HTTPS and keep the Umbrel app login on.
2. The Groq account owner opens **Settings** and selects **Verify & save** with their own key. Do not put the key in this repository, in chat, or in the Compose file.
3. Open **Chat**, select an available model, and send a message. Groq receives the chat and its conversation context for inference. Quotas and billing belong to the Groq account.

The Groq key is in the `groq_settings` app volume, not in the image or browser storage. Settings can remove the local key; the account owner manages revocation at Groq. If you intentionally remove the Docker volume, set up the key again. Keep the app on the home network. Do not turn off Umbrel's app login or publish the app port through a router or tunnel.

The icon in this directory is from the OpenJarvis project's web app. Its upstream license is included.
