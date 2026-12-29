import {initializeApp, getApps, getApp, FirebaseApp} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  Auth,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/drive.file',
] as const;

export interface WorkspaceAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;

// Strictly in-memory OAuth access token cache (NEVER persisted to localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

function ensureAuth(): Auth {
  if (authInstance) return authInstance;
  appInstance = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  authInstance = getAuth(appInstance);
  return authInstance;
}

function mapFirebaseUser(user: User | null): WorkspaceAuthUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
  };
}

export function subscribeWorkspaceAuth(
  callback: (user: WorkspaceAuthUser | null, hasAccessToken: boolean) => void
): () => void {
  const auth = ensureAuth();
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
    }
    callback(mapFirebaseUser(user), Boolean(cachedAccessToken));
  });
}

export function getWorkspaceAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearWorkspaceAccessToken(): void {
  cachedAccessToken = null;
}

export async function signInWithGoogleWorkspace(options?: {
  forceConsent?: boolean;
}): Promise<{user: WorkspaceAuthUser; accessToken: string}> {
  const auth = ensureAuth();
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: options?.forceConsent ? 'consent select_account' : 'select_account',
  });

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken || null;
  if (!token) {
    throw new Error(
      'Google did not return a Workspace access token. Please allow Gmail and Drive permissions and try again.'
    );
  }
  cachedAccessToken = token;
  const mapped = mapFirebaseUser(result.user);
  if (!mapped) {
    throw new Error('Could not read signed-in Google account.');
  }
  return {user: mapped, accessToken: token};
}

export async function signOutGoogleWorkspace(): Promise<void> {
  cachedAccessToken = null;
  const auth = ensureAuth();
  await signOut(auth);
}
