export type FirebaseStage = 'browser' | 'sign-in' | 'database';
export type FirebaseIssue = { heading: string; advice: string; label: string; signedIn: boolean };

export class FirebaseConnectionError extends Error {
  constructor(readonly issue: FirebaseIssue) {
    super(issue.heading);
    this.name = 'FirebaseConnectionError';
  }
}

function errorField(value: unknown, field: 'code' | 'name'): string {
  if (!value || typeof value !== 'object') return '';
  const entry = (value as Record<string, unknown>)[field];
  return typeof entry === 'string' ? entry : '';
}

export function firebaseIssue(error: unknown, stage: FirebaseStage, signedIn = false): FirebaseIssue {
  const code = errorField(error, 'code');
  const name = errorField(error, 'name');
  const issue = (heading: string, advice: string, label: string): FirebaseIssue => ({ heading, advice, label, signedIn });

  if (stage === 'browser' || code === 'auth/web-storage-unsupported' || ['SecurityError', 'QuotaExceededError', 'InvalidStateError', 'NotSupportedError'].includes(name)) {
    return issue('This browser blocked saved Firebase sign-in', 'Open Jarvis in a regular tab on your trusted browser and allow this site to use local storage. Try again there. No chat was written.', 'Browser storage');
  }
  if (['auth/invalid-api-key', 'auth/api-key-not-valid', 'auth/api-key-service-blocked', 'auth/api-key-http-referrer-blocked', 'auth/api-key-ip-address-blocked', 'auth/app-not-authorized', 'auth/invalid-app-id', 'auth/project-not-found', 'auth/configuration-not-found', 'auth/unauthorized-domain'].includes(code) || code.startsWith('auth/requests-from-referer-') || code.startsWith('auth/api-key-not-valid')) {
    return issue('Firebase rejected this web app configuration', 'In Firebase Project settings → Your apps, verify that the Web API key, project ID and app ID are from the same Web app. Check the key restrictions on that project.', 'Web app or API key');
  }
  if (['auth/operation-not-allowed', 'auth/admin-restricted-operation'].includes(code)) {
    return issue('Email/password sign-in is disabled in this project', 'In Firebase Authentication → Sign-in method, enable Email/Password for this project, then try again.', 'Sign-in method disabled');
  }
  if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email', 'auth/user-disabled', 'auth/missing-password'].includes(code)) {
    return issue('Firebase rejected this email or password', 'Under Authentication → Users, check that the account is enabled and can sign in with a password. Use its Firebase password, not your Google account password.', 'Credentials rejected');
  }
  if (['auth/network-request-failed', 'auth/timeout', 'unavailable', 'deadline-exceeded', 'cancelled'].includes(code)) {
    return issue(signedIn ? 'Signed in, but Firestore could not be reached' : 'Could not reach Firebase to sign in', 'Check your internet connection and any browser or DNS block for Firebase, then retry.', signedIn ? 'Database network' : 'Sign-in network');
  }
  if (['auth/too-many-requests', 'resource-exhausted'].includes(code)) {
    return issue('Firebase is temporarily limiting requests', 'Wait a bit and retry. If it keeps happening, check usage and quotas in your Firebase project.', 'Firebase limit');
  }
  if (stage === 'database') {
    if (code === 'permission-denied' || code === 'unauthenticated') {
      return issue('Signed in, but Firestore denied chat access', 'In Firestore Database → Rules, check that the published rules allow the account’s exact UID to list its chat collection. If App Check is enforced, this app does not currently send App Check tokens. Do not open the database to everyone.', 'Database access denied');
    }
    if (code === 'not-found' || code === 'failed-precondition') {
      return issue('Signed in, but the default Firestore database is not ready', 'In the same Firebase project, check Firestore Database and make sure the (default) database is active. Then retry the database connection.', 'Default database');
    }
    return issue('Signed in, but chat storage could not be checked', 'Check the default Firestore database and its published access rules, then retry the database connection.', 'Database check');
  }
  return issue('Firebase sign-in could not be checked', 'Check that the Firebase Web app values match the project, then retry. If it still fails, share this error label, not any credentials.', 'Sign-in check');
}
