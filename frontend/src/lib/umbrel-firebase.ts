import { getApps, initializeApp } from '@firebase/app';
import { indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, setPersistence, signInWithEmailAndPassword, signOut } from '@firebase/auth';
import { collection, doc, getDoc, getDocs, getFirestore, limit, orderBy, query, runTransaction, startAfter } from '@firebase/firestore/lite';
import { FirebaseConnectionError, firebaseIssue, type FirebaseStage } from './umbrel-firebase-errors';
import type { FirebaseConfig, FirebaseBackend, Snapshot, Summary } from './umbrel-chat-memory';

const expectedFields = (row: Snapshot) => {
  if (!/^[a-z0-9-]{8,64}$/.test(row.id) || !row.title.trim() || row.title.length > 80 || row.pins.length > 10 || row.pins.some((pin) => !pin.trim() || pin.length > 500) || (row.messages?.length ?? 0) > 150 || row.messages?.some(({ content }) => !content.trim() || content.length > 40000)) {
    throw new Error('Check the chat title and note lengths. This chat can store up to 150 messages.');
  }
  if (!row.pins.length && row.messages == null) throw new Error('Pin a note or choose to save the transcript first.');
  const payload = JSON.stringify({ pins: row.pins, messages: row.messages });
  if (new TextEncoder().encode(payload).length > 256 * 1024) throw new Error('This chat is too large to save. Start a new chat.');
  return payload;
};

function firebaseSession(config: FirebaseConfig) {
  const name = `openjarvis-chat-${config.projectId}-${config.appId}`;
  const app = getApps().find((item) => item.name === name) ?? initializeApp(config, name);
  const auth = initializeAuth(app, { persistence: indexedDBLocalPersistence });
  return { app, auth };
}

export async function forgetFirebase(config: FirebaseConfig) {
  const { auth } = firebaseSession(config);
  await auth.authStateReady();
  await signOut(auth);
}

async function checkBrowserStorage(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open('openjarvis-firebase-site-check', 1);
    } catch (error) { reject(error); return; }
    const timeout = window.setTimeout(() => reject(new Error('Browser storage check timed out.')), 3500);
    const finish = (error?: unknown) => { window.clearTimeout(timeout); if (error) reject(error); else resolve(); };
    request.onupgradeneeded = () => request.result.createObjectStore('probe');
    request.onerror = () => finish(request.error ?? new Error('Browser storage is unavailable.'));
    request.onblocked = () => finish(new Error('Browser storage is blocked.'));
    request.onsuccess = () => {
      const db = request.result;
      try {
        const transaction = db.transaction('probe', 'readwrite');
        const store = transaction.objectStore('probe');
        store.put(1, 'probe'); store.delete('probe');
        transaction.oncomplete = () => { db.close(); finish(); };
        transaction.onabort = () => { db.close(); finish(transaction.error ?? new Error('Browser storage write failed.')); };
      } catch (error) { db.close(); finish(error); }
    };
  });
}

export async function openFirebase(config: FirebaseConfig, credentials?: { email: string; password: string }): Promise<FirebaseBackend | null> {
  let stage: FirebaseStage = 'browser';
  let signedIn = false;
  try {
    await checkBrowserStorage();
    stage = 'sign-in';
    const { app, auth } = firebaseSession(config);
    await auth.authStateReady();
    if (credentials) {
      stage = 'browser';
      await setPersistence(auth, indexedDBLocalPersistence);
      stage = 'sign-in';
      await signInWithEmailAndPassword(auth, credentials.email, credentials.password);
    }
    const user = auth.currentUser;
    if (!user) return null;
    signedIn = true;
    stage = 'database';
    const db = getFirestore(app);
    const archives = collection(db, 'openjarvis', user.uid, 'chats');
    const header = (id: string) => doc(archives, id);
    const body = (id: string) => doc(archives, id, 'content', 'current');
    const backend: FirebaseBackend = {
      list: async () => {
        const page = [orderBy('updated', 'desc'), limit(100)] as const;
        const all: Summary[] = [];
        let res = await getDocs(query(archives, ...page));
        while (true) {
          all.push(...res.docs.map((item) => ({ ...item.data(), id: item.id }) as Summary));
          if (res.docs.length < 100) return all;
          res = await getDocs(query(archives, ...page, startAfter(res.docs[res.docs.length - 1])));
        }
      },
      read: async (id) => {
        const first = await getDoc(header(id));
        if (!first.exists()) throw new Error("This chat isn't saved in Firebase.");
        const record = await getDoc(body(id));
        const data = record.data();
        if (!data || data.revision !== first.data().revision) throw new Error('This saved chat changed. Open it again.');
        const row = { id, title: first.data().title, revision: data.revision, ...JSON.parse(data.payload) } as Snapshot;
        expectedFields(row);
        return row;
      },
      write: async (row) => {
        const payload = expectedFields(row);
        return runTransaction(db, async (transaction) => {
          const old = await transaction.get(header(row.id));
          if ((old.data()?.revision ?? 0) !== row.revision) throw new Error('This saved chat changed. Open it again before saving.');
          const revision = row.revision + 1;
          transaction.set(header(row.id), { title: row.title, revision, pin_count: row.pins.length, message_count: row.messages?.length ?? 0, saved_history: row.messages != null, updated: Date.now() });
          transaction.set(body(row.id), { revision, payload });
          return { ...row, revision };
        });
      },
      delete: async (id, revision) => runTransaction(db, async (transaction) => {
        const current = await transaction.get(header(id));
        if (!current.exists()) return;
        if (current.data().revision !== revision) throw new Error('This saved chat changed. Open it again before deleting.');
        transaction.delete(body(id)); transaction.delete(header(id));
      }),
      signOut: () => signOut(auth),
      onSignOut: (callback) => onAuthStateChanged(auth, (ready) => { if (ready?.uid !== user.uid) callback(); }),
    };
    // Verify the project, database and rules before reporting a connection.
    await getDocs(query(archives, limit(1)));
    return backend;
  } catch (error) {
    throw new FirebaseConnectionError(firebaseIssue(error, stage, signedIn));
  }
}
