import { initializeApp, getApps, deleteApp, FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'nafisarahmat03@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

/**
 * Secondary Firebase app instance used strictly by Admin QR when creating new
 * Email/Password accounts via Firebase Authentication so the active Admin QR
 * session is never interrupted or signed out.
 */
export function createSecondaryAuthApp(instanceName: string): FirebaseApp {
  return initializeApp(firebaseConfig, instanceName);
}

export async function disposeSecondaryAuthApp(secondaryApp: FirebaseApp): Promise<void> {
  try {
    await deleteApp(secondaryApp);
  } catch {
    // Ignore already deleted secondary app
  }
}

/**
 * Startup connectivity validation required for Firestore configuration diagnostics.
 */
export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: Firestore client is offline.');
    }
  }
}

void testFirestoreConnection();
