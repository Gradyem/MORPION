# Morpion — Tic-Tac-Toe (Event Sourcing, IA Minimax, Multijoueur & PWA)

Application web mobile-first de morpion développée avec **React**, **TypeScript**, **Tailwind CSS**, **Firebase Authentication** (Google Sign-In uniquement) et **Cloud Firestore**.  
Toute la logique de jeu, l'intelligence artificielle, l'analyse post-partie et les défis quotidiens sont **100 % algorithmiques** (sans appel à un LLM).

---

## Architecture globale

```
+-------------------------------------------------------------------+
|                   Client PWA (React 19 + Vite)                    |
|                                                                   |
|  +------------------+   +------------------+   +---------------+  |
|  |  UI Mobile-First |   |  Moteurs Purs    |   | Service Worker|  |
|  |  - Mode IA       |   |  - Minimax       |   | (Workbox)     |  |
|  |  - Multijoueur   |   |  - replay()      |   | Assets        |  |
|  |  - Journal /     |   |  - SHA-256 chain |   | statiques     |  |
|  |    Restauration  |   |  - Analyse       |   | uniquement    |  |
|  |  - Branches      |   |  - Stats / Défis |   | (jamais API)  |  |
|  +--------+---------+   +--------+---------+   +-------+-------+  |
|           |                      |                     |          |
|           +----------+-----------+                     |          |
|                      v                                 |          |
|  +-----------------------------------------------+     |          |
|  |  Firebase Web SDK                             |     |          |
|  |  - Auth (Google Sign-In)                      |     |          |
|  |  - Firestore persistentLocalCache (IndexedDB) |     |          |
|  |    + persistentMultipleTabManager             |     |          |
|  +-----------------------+-----------------------+     |          |
+--------------------------|-----------------------------|----------+
                           | HTTPS / gRPC WebChannel     |
                           v                             |
+--------------------------------------------------------|----------+
|                 Google Cloud / Firebase                |          |
|  - Firebase Authentication (utilisateurs vérifiés)                |
|  - Cloud Firestore (collection users, games, events, presence)    |
|  - Firestore Security Rules (validation schéma, tours, batches)   |
+-------------------------------------------------------------------+
```

---

## Modèle de données Firestore

### 1. `users/{uid}`
Profil privé de l'utilisateur authentifié (lecture/écriture restreinte au propriétaire) :
- `uid` (`string`)
- `name` (`string`, 1..100)
- `email` (`string`, 3..200)
- `photoUrl` (`string`, <= 500)
- `createdAt`, `updatedAt` (`timestamp`)

### 2. `games/{gameId}` (`gameId` = code à 6 caractères)
État courant matérialisé de la partie (pour les requêtes temps réel et l'historique) :
- Identité & participants : `code`, `mode` (`"ai"` | `"multiplayer"`), `playerXId`, `playerXName`, `playerXPhoto`, `playerOId` (`""` | `"AI"` | uid), `playerOName`, `playerOPhoto`, `participants` (`[uid]` ou `[playerXId, playerOId]`)
- État du plateau : `status` (`"waiting"` | `"playing"` | `"finished"`), `board` (9 cases `""` | `"X"` | `"O"`), `turn` (`"X"` | `"O"`), `winner` (`""` | `"X"` | `"O"` | `"draw"`), `winningLine` (`number[]`), `moveCount` (`0..9`)
- Event Sourcing & méta : `eventCount` (`int >= 0`), `endReason` (`""` | `"win"` | `"draw"` | `"abandon"` | `"timeout"`), `aiLevel` (`""` | `"easy"` | `"medium"` | `"hard"`), `branchOfGameId` (`string`), `branchFromIndex` (`int >= 0`), `createdAt`, `updatedAt`

### 3. `games/{gameId}/events/{index}` (`index` = `"1"`, `"2"`, …)
Journal d'événements immuables :
- `index` (`int >= 1`)
- `type` (`"move"` | `"restore"`)
- `player` (`"X"` | `"O"`)
- `cell` (`0..8` pour `"move"`, `-1` pour `"restore"`)
- `restoreToIndex` (`>= 0` pour `"restore"`, `-1` pour `"move"`)
- `uid` (`string` : auteur réel de l'écriture)
- `actor` (`"human"` | `"ai"` : pour l'IA, `uid` est celui du joueur humain et `actor = "ai"`)
- `prevHash` (`"GENESIS"` pour `index == 1`, sinon `hash` de `index - 1`)
- `hash` (SHA-256 hexadécimal 64 caractères de `${gameId}|${index}|${type}|${player}|${cell}|${restoreToIndex}|${uid}|${actor}|${prevHash}`)
- `createdAt` (`timestamp`)

### 4. `games/{gameId}/presence/{uid}`
Suivi de connexion en multijoueur (heartbeat toutes les 20s si l'onglet est visible) :
- `uid` (`string`)
- `lastSeen` (`timestamp`)

---

## Event Sourcing, Restauration, Branches et Intégrité

### Fonction pure `replay(events)` (`src/lib/replay.ts`)
- Trie les événements par `index` croissant et vérifie séquentiellement :
  - pour `"move"` : la partie est en cours, la case est libre (`0..8`) et `player === turn` ;
  - pour `"restore"` : l'état (plateau, tour, compteur de coups, statut) redevient exactement celui obtenu après l'événement `restoreToIndex` (en tenant compte des restaurations antérieures).
- Aucun événement n'est supprimé : chaque restauration ajoute un nouvel événement de type `"restore"` avec incrémentation de `eventCount`, dans le même `writeBatch` atomique que la mise à jour de `games/{gameId}`.

### Chaîne de hachage SHA-256
- Calculée via l'API Web Crypto (`crypto.subtle.digest('SHA-256', ...)`).
- Le bouton **« Vérifier l'intégrité »** dans l'écran de détail (`GameDetailView`) recalcule chaque maillon depuis `"GENESIS"` et confirme que `prevHash` et `hash` n'ont subi aucune altération.

### Branches « Et si ? » (`branchOfGameId`, `branchFromIndex`)
- Depuis n'importe quelle position non terminée du journal (`GameDetailView`), le bouton **« Créer une branche depuis ici (tour N) »** extrait les coups actifs via `extractActiveMovesUpTo(events, N)`, les re-signe en SHA-256 pour le nouveau code de salle, et crée atomiquement la nouvelle partie IA et ses événements initiaux `1..M` dans un unique `writeBatch`.

---

## Règles de sécurité Firestore (`firestore.rules`)

- **Deny by default** sur toute la base.
- **Utilisateurs vérifiés uniquement** (`request.auth.token.email_verified == true`) pour toute création ou modification.
- **Validation stricte des schémas** (`hasAll`, `hasOnly`, types, bornes et longueurs de chaînes alignées avec `firebase-blueprint.json`).
- **Immuabilité du journal** : `allow update, delete: if false` sur `events/{eventId}` ; toute écriture d'événement (`move` ou `restore`) doit être accompagnée de la mise à jour atomique cohérente de `games/{gameId}` (`getAfter` / `existsAfter`).
- **Validation des coups** : `isSingleValidMove` garantit qu'une seule case vide est remplie avec le symbole du joueur actif dont l'UID correspond au tour courant.
- **Inactivité multijoueur** : réclamation de victoire (`endReason == 'timeout'`) autorisée uniquement si `request.time > existing().updatedAt + duration.value(60, 's')` pendant le tour adverse.
- **Branches atomiques** : création autorisée uniquement depuis une partie parente dont l'utilisateur est participant, avec vérification du préfixe d'événements dans le même batch.

---

## Mode hors ligne & PWA

- **Firestore hors ligne** : configuré avec `persistentLocalCache({ tabManager: persistentMultipleTabManager() })` dans `src/lib/firebase.ts`.
  - En **mode IA**, la partie et les coups continuent de fonctionner hors ligne via le cache IndexedDB local (`hasPendingWrites`), avec bandeau d'état et resynchronisation automatique au retour du réseau.
  - En cas de conflit serveur à la reconnexion, `refreshGameFromServer()` (`getDocFromServer`) recharge l'état canonique du serveur et affiche un message clair.
  - En **mode multijoueur**, les coups hors ligne sont bloqués avec bandeau explicatif jusqu'au retour de la connexion.
- **PWA (`vite-plugin-pwa`)** :
  - Manifest généré (`/manifest.webmanifest`), icônes 192x192, 512x512, maskable et `apple-touch-icon.png`.
  - Le Service Worker met en cache **uniquement** les ressources statiques de l'application ; les appels `firestore.googleapis.com`, `identitytoolkit.googleapis.com` et `securetoken.googleapis.com` sont configurés en `NetworkOnly`.
  - Bouton d'installation in-app (`PWAInstallButton`) avec support du prompt natif Chromium et guide Safari sur iOS.

---

## Commandes de développement et tests

```bash
npm run dev      # Serveur de développement (port 3000)
npm test         # Tests unitaires Vitest (replay, Minimax, SHA-256, analyse, défis)
npm run lint     # Vérification TypeScript (tsc --noEmit)
npm run build    # Build de production + manifest PWA + Service Worker
```
