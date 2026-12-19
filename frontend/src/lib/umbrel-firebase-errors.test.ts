import { describe, expect, it } from 'vitest';
import { firebaseIssue } from './umbrel-firebase-errors';

describe('safe Firebase connection diagnostics', () => {
  it.each([
    ['auth/operation-not-allowed', 'Sign-in method disabled'],
    ['auth/user-not-found', 'Credentials rejected'],
    ['auth/wrong-password', 'Credentials rejected'],
    ['auth/invalid-credential', 'Credentials rejected'],
    ['auth/api-key-not-valid.-please-pass-a-valid-api-key.', 'Web app or API key'],
    ['auth/api-key-service-blocked', 'Web app or API key'],
    ['auth/requests-from-referer-example-are-blocked', 'Web app or API key'],
    ['auth/network-request-failed', 'Sign-in network'],
    ['auth/too-many-requests', 'Firebase limit'],
  ])('maps %s before sign-in to %s', (code, label) => {
    expect(firebaseIssue({ code, message: 'secret raw fixture' }, 'sign-in')).toMatchObject({ label, signedIn: false });
  });
  it.each([
    ['permission-denied', 'Database access denied'],
    ['not-found', 'Default database'],
    ['failed-precondition', 'Default database'],
    ['unavailable', 'Database network'],
  ])('keeps authentication intact if Firestore returns %s', (code, label) => {
    expect(firebaseIssue({ code }, 'database', true)).toMatchObject({ label, signedIn: true });
  });
  it('labels unavailable browser storage and never surfaces raw SDK fields', () => {
    expect(firebaseIssue(new DOMException('sensitive origin', 'SecurityError'), 'browser')).toMatchObject({ label: 'Browser storage', signedIn: false });
    const issue = firebaseIssue({ code: 'private URL and raw code', message: 'private password, token or details' }, 'database', true);
    expect(issue.label).toBe('Database check');
    expect(JSON.stringify(issue)).not.toContain('private');
  });
});
