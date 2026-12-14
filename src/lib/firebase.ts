import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = initializeFirestore(
  app,
  {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

/**
 * Traduit toute erreur Firestore (permission-denied, unavailable, not-found,
 * already-exists, deadline-exceeded) en message français clair sans jamais exposer de JSON ni de code brut.
 */
export function getFriendlyErrorMessage(error: unknown): string {
  const rawCode = ((error as { code?: string })?.code || '').toLowerCase();
  let rawMessage = error instanceof Error ? error.message : String(error ?? '');

  // Si handleFirestoreError a encapsulé un JSON FirestoreErrorInfo, extraire le message sous-jacent pour le mapper
  if (rawMessage.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage) as { error?: string };
      if (parsed?.error) {
        rawMessage = parsed.error;
      }
    } catch {
      rawMessage = '';
    }
  }

  const haystack = `${rawCode} ${rawMessage}`.toLowerCase();

  if (haystack.includes('permission-denied') || haystack.includes('missing or insufficient permissions')) {
    return 'Action refusée par les règles de sécurité. Vérifiez que la partie est encore active et que c’est bien votre tour.';
  }
  if (haystack.includes('unavailable') || haystack.includes('offline') || haystack.includes('network')) {
    return 'Le service est temporairement indisponible. Vérifiez votre connexion internet et réessayez.';
  }
  if (haystack.includes('not-found') || haystack.includes('no document to update')) {
    return 'Cette partie ou cet élément est introuvable.';
  }
  if (haystack.includes('already-exists')) {
    return 'Cette ressource existe déjà. Veuillez réessayer.';
  }
  if (haystack.includes('deadline-exceeded') || haystack.includes('timed out') || haystack.includes('timeout')) {
    return 'L’opération a expiré car le serveur met trop de temps à répondre. Réessayez.';
  }
  if (haystack.includes('aborted') || haystack.includes('failed-precondition')) {
    return 'Votre coup n’a pas pu être appliqué, la partie a évolué';
  }

  return 'Une erreur est survenue lors de la communication avec le serveur. Veuillez réessayer.';
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Veuillez vérifier votre configuration Firebase : le client est hors ligne.');
    }
  }
}

void testConnection();
