# Spécification de Sécurité Firestore (Phase 0)

## 1. Invariants de Données
1. **Isolation des PII (`users/{userId}`)** : Seul le propriétaire authentifié (`request.auth.uid == userId`) avec email vérifié peut lire (`get`) ou écrire son propre profil. Aucune requête `list` ni lecture croisée entre utilisateurs n'est autorisée.
2. **Intégrité d'identité** : Le créateur d'une partie (`playerXId`) doit toujours correspondre à `request.auth.uid` et ne peut jamais être modifié après création.
3. **Verrouillage des tours et des parties terminées** : Une partie ayant `status == 'finished'` est strictement immuable. En multijoueur, seul le joueur dont c'est le tour (`X` -> `playerXId`, `O` -> `playerOId`) peut jouer un coup et doit incrémenter `moveCount` de 1.
4. **Validation stricte des plateaux** : Le tableau `board` doit contenir exactement 9 éléments appartenant exclusivement à `['', 'X', 'O']`. Aucun champ fantôme n'est toléré.
5. **Horodatage serveur** : `createdAt` et `updatedAt` doivent correspondre à `request.time`.

## 2. Les 12 Charges Malveillantes ("Dirty Dozen")
1. **Usurpation de profil (`users/{otherUid}` create)** : Un utilisateur tente de créer le profil d'un autre UID.
2. **Lecture de PII tierce (`users/{otherUid}` get)** : Un utilisateur authentifié tente de lire l'email d'un autre joueur.
3. **Énumération d'utilisateurs (`users` list)** : Tentative de lister la collection `users`.
4. **Champ fantôme sur profil (`users/{uid}` shadow update)** : Ajout d'un champ non déclaré `isAdmin: true` ou `role: 'admin'`.
5. **Horodatage falsifié (`users/{uid}` fake timestamp)** : Envoi d'un `createdAt` client différent de `request.time`.
6. **Création de partie pour autrui (`games/{id}` spoofed playerXId)** : Création d'une partie avec `playerXId != request.auth.uid`.
7. **Liste non filtrée (`games` list)** : Tentative de lister des parties auxquelles l'utilisateur ne participe pas.
8. **Rejoindre sa propre partie (`games/{id}` self-join)** : `playerXId` tente de s'ajouter comme `playerOId` dans sa propre salle.
9. **Jouer hors de son tour (`games/{id}` out-of-turn move)** : `playerXId` tente de jouer alors que `turn == 'O'`.
10. **Modification après fin de partie (`games/{id}` post-finish)** : Tentative de modifier `winner` ou `board` lorsque `status == 'finished'`.
11. **Empoisonnement du plateau (`games/{id}` invalid board)** : Envoi d'un plateau de 10 cases ou contenant `'HACKED'`.
12. **Empoisonnement d'ID (`games/{invalidId}`)** : Tentative d'accès avec un ID contenant des caractères non autorisés ou dépassant 128 caractères.
