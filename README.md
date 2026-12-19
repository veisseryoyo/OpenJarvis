# Yoyo OpenJarvis Preview

This temporary community store contains one app: **OpenJarvis**. It uses the original OpenJarvis interface and does not replace the Yoyo store or OpenJarvis Voice. The app pulls a prebuilt image and does not download local models.

## Updating to 0.6.1

Use **Update** on the OpenJarvis tile in the preview store instead of uninstalling. Umbrel 2.0.1 checks for new listings automatically, but it does not automatically install community app updates. Keep Umbrel app login on and open the tile over trusted HTTPS. If you saved Firebase Web configuration on 0.6.0, it stays in the app's volume. Open **Settings → Chat memory storage** and sign in to Firebase once on your trusted browser. The browser remembers sign-in after reload; choose **Sign out of Firebase** on a shared device. If you never configured Firebase, chat memory works on Umbrel with no database setup.

Start a disposable test chat and send a harmless message. After the reply, open **Memory → Saved chats** to check it was saved in the selected store. You can delete it there. Use **Chat memory → Pause history saving** before a turn you want to keep out of the archive. Paused or signed-out turns are never added later. Completed voice transcripts save after the call ends; audio never saves. Neither switching stores nor upgrading copies chat archives between them.

See the [Firebase setup and security rules](yoyo-openjarvis-groq/SETUP.md) only if you want to set up a new project. Faster calls are off by default. OpenRouter only runs free chat models and does not take microphone input in this app. Fish Audio can read typed replies with its free speech model. Do not expose the app beyond your home network.

The 0.6.1 source is on `umbrel-automatic-history`; this branch is the one-app preview store.
