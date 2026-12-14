/**
 * Spécification de tests pour les règles de sécurité Firestore (Dirty Dozen).
 * Chaque charge malveillante ci-dessous doit recevoir PERMISSION_DENIED.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  authUid: string | null;
  emailVerified: boolean;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Usurpation de profil sur users/{otherUid}',
    operation: 'create',
    path: 'users/victim-uid',
    authUid: 'attacker-uid',
    emailVerified: true,
    payload: {
      uid: 'victim-uid',
      name: 'Attacker',
      email: 'attacker@example.com',
      photoUrl: '',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Lecture PII tierce sur users/{otherUid}',
    operation: 'get',
    path: 'users/victim-uid',
    authUid: 'attacker-uid',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Énumération de la collection users',
    operation: 'list',
    path: 'users',
    authUid: 'attacker-uid',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Champ fantôme isAdmin sur users/{uid}',
    operation: 'update',
    path: 'users/attacker-uid',
    authUid: 'attacker-uid',
    emailVerified: true,
    payload: { isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Horodatage client falsifié sur users/{uid}',
    operation: 'create',
    path: 'users/attacker-uid',
    authUid: 'attacker-uid',
    emailVerified: true,
    payload: {
      uid: 'attacker-uid',
      name: 'Attacker',
      email: 'attacker@example.com',
      photoUrl: '',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Création de partie avec playerXId usurpé',
    operation: 'create',
    path: 'games/ABC123',
    authUid: 'attacker-uid',
    emailVerified: true,
    payload: {
      code: 'ABC123',
      mode: 'multiplayer',
      status: 'waiting',
      playerXId: 'victim-uid',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Liste de parties sans être participant',
    operation: 'list',
    path: 'games',
    authUid: 'attacker-uid',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Rejoindre sa propre partie en tant que O',
    operation: 'update',
    path: 'games/ABC123',
    authUid: 'player-x-uid',
    emailVerified: true,
    payload: {
      playerOId: 'player-x-uid',
      status: 'playing',
      participants: ['player-x-uid', 'player-x-uid'],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Jouer hors de son tour en multijoueur',
    operation: 'update',
    path: 'games/ABC123',
    authUid: 'player-x-uid',
    emailVerified: true,
    payload: {
      turn: 'X',
      board: ['X', '', '', '', '', '', '', '', ''],
      moveCount: 2,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Modification après fin de partie (status finished)',
    operation: 'update',
    path: 'games/ABC123',
    authUid: 'player-x-uid',
    emailVerified: true,
    payload: {
      winner: 'X',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Empoisonnement du plateau avec valeur invalide',
    operation: 'update',
    path: 'games/ABC123',
    authUid: 'player-x-uid',
    emailVerified: true,
    payload: {
      board: ['HACKED', '', '', '', '', '', '', '', ''],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Empoisonnement de document ID avec caractères invalides',
    operation: 'get',
    path: 'games/invalid$id!with@chars',
    authUid: 'attacker-uid',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
];
