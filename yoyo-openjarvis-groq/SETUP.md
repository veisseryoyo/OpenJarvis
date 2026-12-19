# Saved chats and optional Firebase

## Default: Umbrel

New chats automatically save completed text turns to the selected store. In **Chat → Chat memory**, use **Pause history saving** before a sensitive turn and **Resume saving future turns** to start saving later turns. Completed voice transcripts wait until the call ends; audio recordings are never saved. **Memory → Saved chats** lets you view, resume and delete archives. Reopening a saved chat pauses saving until you resume. Opening a preview does not send anything to an AI provider; continuing a saved transcript can send recent messages with your next turn. Pinning a note is separate, and sharing pinned notes with your AI provider is optional. Deleting an archive removes the app's copy in the selected store, not previously sent AI requests or outside backups.

## Optional: your own Firebase project

Firebase stores saved chat titles, pinned notes and automatically saved text history unless you pause it in the owner account's Google Cloud Firestore database. It does not store global notes, AI keys, Fish credentials, Home Assistant tokens, audio, or unsaved chats. It needs Internet access and offers no offline cache in this app. Firestore uses project quotas and may incur costs if you enable billing; do not enable billing unless you choose to. Use a dedicated Firebase project for this app. Do not use a project with existing wide-open rules, and never use Firestore test mode for real chats.

1. In your own Firebase Console, create a project or select a dedicated existing one. Register a **Web** app and keep its `projectId`, `apiKey` and `appId`. These are the app's public configuration values, not a service account credential. Do not download or paste an Admin SDK private key.
2. Set up the default Firestore database in production mode. Choose your preferred region in Firebase before creating the database; saved chat data goes to that project. Under **Authentication → Sign-in method**, enable **Email/Password**; under **Users**, create your dedicated owner account and copy its UID. The Jarvis screen does not register accounts. Use this dedicated account's password, not your Google password.
3. In **Firestore Database → Rules**, publish the following **for a dedicated project**. Replace `PASTE_THE_OWNER_UID` with the exact UID, not an email or a display name. If this project contains other apps, do not replace the whole ruleset. Use a separate project, since a broad overlapping `allow` could make these restrictions ineffective. Use the Rules simulator to check the exact owner can read, a different UID cannot, and an unauthenticated session cannot.

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function jarvisOwner(uid) {
      return request.auth != null
          && uid == 'PASTE_THE_OWNER_UID'
          && request.auth.uid == uid;
    }
    function validChatId(chatId) {
      return chatId.matches('^[a-z0-9-]{8,64}$');
    }
    function validHeader() {
      let d = request.resource.data;
      return d.keys().hasOnly(['title', 'revision', 'pin_count', 'message_count', 'saved_history', 'updated'])
          && d.title is string && d.title.size() > 0 && d.title.size() <= 80
          && d.revision is int && d.revision > 0
          && d.pin_count is int && d.pin_count >= 0 && d.pin_count <= 10
          && d.message_count is int && d.message_count >= 0 && d.message_count <= 150
          && d.saved_history is bool && d.updated is int;
    }
    function validBody() {
      let d = request.resource.data;
      return d.keys().hasOnly(['revision', 'payload'])
          && d.revision is int && d.revision > 0
          && d.payload is string && d.payload.size() <= 262144;
    }
    match /openjarvis/{uid}/chats/{chatId} {
      allow get, delete: if jarvisOwner(uid) && validChatId(chatId);
      allow list: if jarvisOwner(uid) && request.query.limit <= 100;
      allow create, update: if jarvisOwner(uid) && validChatId(chatId) && validHeader();
      match /content/current {
        allow get, delete: if jarvisOwner(uid) && validChatId(chatId);
        allow create, update: if jarvisOwner(uid) && validChatId(chatId) && validBody();
      }
    }
  }
}
```

4. Open Jarvis from trusted Umbrel HTTPS and go to **Settings → Chat memory storage → Set up optional Firebase**. Enter the Web configuration values and acknowledge the new storage destination. Reload, then sign in with the dedicated project account. Firebase remembers sign-in on this trusted browser and app address after reloads. It stores the session in the browser, not your password. Use **Sign out of Firebase** when finished on a shared device. Another browser or app address needs its own sign-in. Do not enter the credentials in chat or in the repository. An Internet, authentication, quota or rules error stops saving and does not redirect to local storage.
5. Save and delete a harmless test note before storing a real chat. On another trusted device that can already open this Umbrel app, sign into the same Firebase project to view the same archives. If the NAS is rebuilt, enter the same project configuration and sign in as the same UID. Jarvis still needs a working Umbrel deployment to open the UI; this is cloud storage, not a cloud-hosted Jarvis server. It does not recover any old chats that were never saved there.
6. Use **Settings → Chat memory storage → Use Umbrel storage instead** to disconnect the app. This doesn't delete Firebase data or copy it back. To remove cloud data, delete the saved chats while signed in to that project, before switching. Pause does not delete an old copy; it also does not backfill paused turns when you resume. use **Delete saved history** or delete the saved chat.

## If Firebase shows an error

- **Sign-in method disabled:** enable Email/Password in Authentication for the project. Google sign-in and Email Link do not replace it here.
- **Credentials rejected:** look up the account in Authentication → Users and use that user's Firebase password. The sign-in service may not say whether it was the account or the password that did not match.
- **Web app or API key:** compare all three values to one Web app in Firebase Project settings and check its key restrictions.
- **Browser storage:** open trusted Umbrel HTTPS in a regular browser tab that allows local site storage.
- **Database access denied / Default database:** if sign-in worked, check the owner UID in published Firestore rules and the `(default)` database in that project. The app does not send App Check tokens. Use **Retry database connection** after fixing the database; do not retype the password. Never make the rules publicly writable.
- **Network:** check internet and browser/DNS access to Firebase, then retry. Report only the error label if you need help. Do not share request details, passwords or session tokens.

References: [Firestore](https://firebase.google.com/docs/firestore), [Email/password sign-in](https://firebase.google.com/docs/auth/web/password-auth), [Authentication persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence), [Security rules](https://firebase.google.com/docs/firestore/security/rules-conditions), [Quotas](https://firebase.google.com/docs/firestore/quotas).
