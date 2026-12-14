import type {
  GameDocument,
  TournamentDocument,
  TournamentEntrant,
  TournamentFormat,
  TournamentMatch,
  TournamentMatchResultType,
  TournamentTurnSeconds,
} from '../types/game';

export const TOURNAMENT_TURN_OPTIONS: readonly TournamentTurnSeconds[] = [
  5, 10, 15, 20, 30, 45, 60,
];

export const TOURNAMENT_TARGET_MINUTES = [5, 10, 15, 20] as const;

const BOT_GREEK_NAMES = [
  'Alpha',
  'Beta',
  'Gamma',
  'Delta',
  'Epsilon',
  'Zêta',
  'Êta',
  'Thêta',
  'Iota',
  'Kappa',
  'Lambda',
  'Mu',
  'Nu',
  'Xi',
  'Omicron',
  'Pi',
  'Rhô',
  'Sigma',
  'Tau',
  'Upsilon',
] as const;

export function isBotUid(uid: string): boolean {
  return /^BOT_[0-9]+$/.test(uid);
}

export function getBotDisplayName(index1Based: number): string {
  const greek = BOT_GREEK_NAMES[index1Based - 1] || String(index1Based);
  return `Bot ${greek}`;
}

export function buildBotEntrant(index1Based: number): Omit<TournamentEntrant, 'joinedAt'> {
  return {
    uid: `BOT_${index1Based}`,
    name: getBotDisplayName(index1Based),
    photo: '',
    country: '',
    isBot: true,
    ready: true,
    seed: 0,
  };
}

export function getDefaultTournamentFormat(maxPlayers: number): TournamentFormat {
  return maxPlayers <= 6 ? 'league' : 'knockout';
}

export function getTimestampMillis(value: unknown): number {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof (value as { seconds?: number }).seconds === 'number') {
    return (value as { seconds: number }).seconds * 1000;
  }
  return 0;
}

/**
 * PRNG déterministe Mulberry32.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Mélange de Fisher-Yates reproductible avec shuffleSeed.
 */
export function shufflePlayers(uids: readonly string[], shuffleSeed: number): string[] {
  const copy = [...uids];
  const rng = mulberry32(shuffleSeed);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Plus petite puissance de 2 >= n.
 */
export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/**
 * Placement standard des têtes de série dans un tableau à élimination directe (1 vs N, 2 vs N-1, etc.).
 */
export function buildStandardSeedPositions(bracketSize: number): number[] {
  let seeds = [1, 2];
  while (seeds.length < bracketSize) {
    const nextSize = seeds.length * 2;
    const expanded: number[] = [];
    for (const s of seeds) {
      expanded.push(s, nextSize + 1 - s);
    }
    seeds = expanded;
  }
  return seeds.slice(0, bracketSize);
}

/**
 * Génère la liste complète des matchs d'un championnat (élimination directe ou ligue).
 */
export function generateTournamentMatches(
  seedOrder: readonly string[],
  format: TournamentFormat
): {
  totalRounds: number;
  totalMatches: number;
  matches: TournamentMatch[];
} {
  const n = seedOrder.length;
  if (n < 3 || n > 20) {
    throw new Error('Un championnat nécessite entre 3 et 20 joueurs.');
  }
  if (format === 'league' && n > 6) {
    throw new Error('Le format ligue est limité à 6 joueurs.');
  }

  if (format === 'league') {
    const pool = [...seedOrder];
    if (pool.length % 2 === 1) {
      pool.push('BYE');
    }
    const m = pool.length;
    const totalRounds = m - 1;
    const seedByUid = new Map<string, number>();
    seedOrder.forEach((uid, idx) => seedByUid.set(uid, idx + 1));

    const matches: TournamentMatch[] = [];
    const fixed = pool[0];
    const rotating = pool.slice(1);

    for (let r = 1; r <= totalRounds; r++) {
      const roundArr = [fixed, ...rotating];
      let slot = 1;
      for (let i = 0; i < m / 2; i++) {
        const a = roundArr[i];
        const b = roundArr[m - 1 - i];
        if (a === 'BYE' || b === 'BYE') continue;
        matches.push({
          id: `r${r}_m${slot}`,
          round: r,
          slot,
          playerAId: a,
          playerBId: b,
          seedA: seedByUid.get(a) ?? 0,
          seedB: seedByUid.get(b) ?? 0,
          feederA: '',
          feederB: '',
          xId: '',
          oId: '',
          gameCode: '',
          attempt: 0,
          status: 'pending',
          winnerId: '',
          resultType: '',
        });
        slot++;
      }
      // Rotation horaire d'un cran
      const last = rotating.pop();
      if (last !== undefined) {
        rotating.unshift(last);
      }
    }

    return {
      totalRounds,
      totalMatches: matches.length,
      matches,
    };
  }

  // Format élimination directe
  const bracketSize = nextPowerOfTwo(n);
  const totalRounds = Math.round(Math.log2(bracketSize));
  const seedPositions = buildStandardSeedPositions(bracketSize);
  const matches: TournamentMatch[] = [];

  // Tour 1
  const r1Matches = bracketSize / 2;
  for (let slot = 1; slot <= r1Matches; slot++) {
    const seedA = seedPositions[(slot - 1) * 2];
    const seedB = seedPositions[(slot - 1) * 2 + 1];
    const playerAId = seedA <= n ? seedOrder[seedA - 1] : 'BYE';
    const playerBId = seedB <= n ? seedOrder[seedB - 1] : 'BYE';

    if (playerBId === 'BYE') {
      matches.push({
        id: `r1_m${slot}`,
        round: 1,
        slot,
        playerAId,
        playerBId: 'BYE',
        seedA,
        seedB: 0,
        feederA: '',
        feederB: '',
        xId: '',
        oId: '',
        gameCode: '',
        attempt: 0,
        status: 'finished',
        winnerId: playerAId,
        resultType: 'bye',
      });
    } else if (playerAId === 'BYE') {
      // Ne devrait jamais se produire avec le placement standard des têtes de série
      matches.push({
        id: `r1_m${slot}`,
        round: 1,
        slot,
        playerAId: playerBId,
        playerBId: 'BYE',
        seedA: seedB,
        seedB: 0,
        feederA: '',
        feederB: '',
        xId: '',
        oId: '',
        gameCode: '',
        attempt: 0,
        status: 'finished',
        winnerId: playerBId,
        resultType: 'bye',
      });
    } else {
      matches.push({
        id: `r1_m${slot}`,
        round: 1,
        slot,
        playerAId,
        playerBId,
        seedA,
        seedB,
        feederA: '',
        feederB: '',
        xId: '',
        oId: '',
        gameCode: '',
        attempt: 0,
        status: 'pending',
        winnerId: '',
        resultType: '',
      });
    }
  }

  // Tours 2 .. finale
  for (let r = 2; r <= totalRounds; r++) {
    const matchesInRound = bracketSize / Math.pow(2, r);
    for (let slot = 1; slot <= matchesInRound; slot++) {
      matches.push({
        id: `r${r}_m${slot}`,
        round: r,
        slot,
        playerAId: '',
        playerBId: '',
        seedA: 0,
        seedB: 0,
        feederA: `r${r - 1}_m${slot * 2 - 1}`,
        feederB: `r${r - 1}_m${slot * 2}`,
        xId: '',
        oId: '',
        gameCode: '',
        attempt: 0,
        status: 'pending',
        winnerId: '',
        resultType: '',
      });
    }
  }

  const playableMatches = matches.filter((m) => m.status === 'pending').length;
  return {
    totalRounds,
    totalMatches: playableMatches,
    matches,
  };
}

/**
 * Hash FNV-1a 32-bit synchrone pour départager déterministement deux bots (shuffleSeed + mid).
 */
export function resolveBotVsBotWinner(
  shuffleSeed: number,
  matchId: string,
  playerAId: string,
  playerBId: string
): string {
  const input = `${shuffleSeed}:${matchId}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) & 1) === 0 ? playerAId : playerBId;
}

export interface LeagueStandingRow {
  uid: string;
  name: string;
  photo: string;
  country: string;
  isBot: boolean;
  seed: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
}

/**
 * Calcule le classement de ligue :
 * points (V=3, N=1, D=0), victoires, confrontation directe entre ex-æquo, puis seed.
 */
export function computeLeagueStandings(
  entrants: readonly TournamentEntrant[],
  matches: readonly TournamentMatch[]
): LeagueStandingRow[] {
  const rowsMap = new Map<string, LeagueStandingRow>();
  for (const e of entrants) {
    rowsMap.set(e.uid, {
      uid: e.uid,
      name: e.name,
      photo: e.photo,
      country: e.country,
      isBot: e.isBot,
      seed: e.seed || 999,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
    });
  }

  const finishedMatches = matches.filter(
    (m) => m.status === 'finished' && m.playerAId !== '' && m.playerBId !== '' && m.playerBId !== 'BYE'
  );

  for (const m of finishedMatches) {
    const rowA = rowsMap.get(m.playerAId);
    const rowB = rowsMap.get(m.playerBId);
    if (!rowA || !rowB) continue;

    rowA.played += 1;
    rowB.played += 1;

    if (m.resultType === 'draw' || m.winnerId === '') {
      rowA.draws += 1;
      rowB.draws += 1;
      rowA.points += 1;
      rowB.points += 1;
    } else if (m.winnerId === m.playerAId) {
      rowA.wins += 1;
      rowA.points += 3;
      rowB.losses += 1;
    } else if (m.winnerId === m.playerBId) {
      rowB.wins += 1;
      rowB.points += 3;
      rowA.losses += 1;
    }
  }

  const rows = Array.from(rowsMap.values());

  // Calcule les points de confrontation directe pour un sous-ensemble de joueurs ex-æquo
  const computeHeadToHeadPoints = (groupUids: Set<string>): Map<string, number> => {
    const h2h = new Map<string, number>();
    for (const uid of groupUids) h2h.set(uid, 0);
    for (const m of finishedMatches) {
      if (!groupUids.has(m.playerAId) || !groupUids.has(m.playerBId)) continue;
      if (m.resultType === 'draw' || m.winnerId === '') {
        h2h.set(m.playerAId, (h2h.get(m.playerAId) ?? 0) + 1);
        h2h.set(m.playerBId, (h2h.get(m.playerBId) ?? 0) + 1);
      } else if (m.winnerId === m.playerAId) {
        h2h.set(m.playerAId, (h2h.get(m.playerAId) ?? 0) + 3);
      } else if (m.winnerId === m.playerBId) {
        h2h.set(m.playerBId, (h2h.get(m.playerBId) ?? 0) + 3);
      }
    }
    return h2h;
  };

  // Groupe préalable par (points, wins) pour le départage direct
  const groupKeys = new Map<string, Set<string>>();
  for (const r of rows) {
    const key = `${r.points}:${r.wins}`;
    const set = groupKeys.get(key) ?? new Set<string>();
    set.add(r.uid);
    groupKeys.set(key, set);
  }

  const h2hByKey = new Map<string, Map<string, number>>();
  for (const [key, set] of groupKeys.entries()) {
    if (set.size > 1) {
      h2hByKey.set(key, computeHeadToHeadPoints(set));
    }
  }

  rows.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    const key = `${a.points}:${a.wins}`;
    const h2h = h2hByKey.get(key);
    if (h2h) {
      const ha = h2h.get(a.uid) ?? 0;
      const hb = h2h.get(b.uid) ?? 0;
      if (hb !== ha) return hb - ha;
    }
    return a.seed - b.seed;
  });

  return rows;
}

export interface DurationEstimate {
  rounds: number;
  maxRoundSeconds: number;
  maxTotalSeconds: number;
  typicalTotalSeconds: number;
  maxTotalMinutes: number;
  typicalTotalMinutes: number;
  concurrentMatches: number;
}

/**
 * Estime la durée d'un championnat selon n, le format et turnSeconds.
 */
export function estimateDuration(
  n: number,
  format: TournamentFormat,
  turnSeconds: number
): DurationEstimate {
  const safeN = Math.max(3, Math.min(20, Math.floor(n)));
  const rounds =
    format === 'knockout'
      ? Math.ceil(Math.log2(safeN))
      : safeN % 2 === 0
      ? safeN - 1
      : safeN;
  const maxRoundSeconds = (9 * turnSeconds + 60) * (format === 'knockout' ? 3 : 1);
  const maxTotalSeconds = rounds * maxRoundSeconds;
  const typicalTotalSeconds = Math.round(maxTotalSeconds * 0.4 + rounds * 20);
  const concurrentMatches = Math.floor(safeN / 2);

  return {
    rounds,
    maxRoundSeconds,
    maxTotalSeconds,
    typicalTotalSeconds,
    maxTotalMinutes: Math.max(1, Math.ceil(maxTotalSeconds / 60)),
    typicalTotalMinutes: Math.max(1, Math.round(typicalTotalSeconds / 60)),
    concurrentMatches,
  };
}

/**
 * Retourne le plus grand turnSeconds autorisé dont la durée maximale <= targetMinutes,
 * ou null si aucun ne convient ("Réduisez le nombre de joueurs").
 */
export function recommendTurnSeconds(
  n: number,
  format: TournamentFormat,
  targetMinutes: number
): TournamentTurnSeconds | null {
  const targetSeconds = targetMinutes * 60;
  for (let i = TOURNAMENT_TURN_OPTIONS.length - 1; i >= 0; i--) {
    const candidate = TOURNAMENT_TURN_OPTIONS[i];
    if (estimateDuration(n, format, candidate).maxTotalSeconds <= targetSeconds) {
      return candidate;
    }
  }
  return null;
}

/**
 * Estime les minutes restantes d'un championnat en cours.
 */
export function estimateRemainingMinutes(tournament: TournamentDocument): number {
  const remainingRounds = Math.max(
    1,
    tournament.totalRounds - Math.max(1, tournament.currentRound) + 1
  );
  const roundMax = (9 * tournament.turnSeconds + 60) * (tournament.format === 'knockout' ? 3 : 1);
  const typicalRemainingSec = Math.round(remainingRounds * (roundMax * 0.4 + 20));
  return Math.max(1, Math.round(typicalRemainingSec / 60));
}

export interface IntegrityCheckResult {
  valid: boolean;
  reason?: string;
}

/**
 * Recalcule l'ordre de tirage et la structure du tableau depuis shuffleSeed
 * pour détecter toute falsification.
 */
export function verifyTournamentIntegrity(
  tournament: TournamentDocument,
  matches: readonly TournamentMatch[]
): IntegrityCheckResult {
  if (tournament.status === 'registration' || tournament.status === 'cancelled') {
    return { valid: true };
  }
  if (!tournament.shuffleSeed || tournament.shuffleSeed < 1) {
    return { valid: false, reason: 'Graine de tirage absente ou invalide.' };
  }

  const expectedSeedOrder = shufflePlayers(tournament.players, tournament.shuffleSeed);
  if (expectedSeedOrder.length !== tournament.seedOrder.length) {
    return { valid: false, reason: 'Nombre de joueurs incohérent dans le tirage.' };
  }
  for (let i = 0; i < expectedSeedOrder.length; i++) {
    if (expectedSeedOrder[i] !== tournament.seedOrder[i]) {
      return { valid: false, reason: 'Ordre du tirage non conforme à la graine.' };
    }
  }

  const expected = generateTournamentMatches(expectedSeedOrder, tournament.format);
  if (
    expected.totalRounds !== tournament.totalRounds ||
    expected.totalMatches !== tournament.totalMatches
  ) {
    return { valid: false, reason: 'Nombre de tours ou de matchs non conforme.' };
  }

  if (matches.length !== expected.matches.length) {
    return { valid: false, reason: 'Structure des matchs incomplète.' };
  }

  const actualById = new Map(matches.map((m) => [m.id, m]));
  for (const exp of expected.matches) {
    const act = actualById.get(exp.id);
    if (!act) {
      return { valid: false, reason: `Match ${exp.id} manquant.` };
    }
    if (
      act.round !== exp.round ||
      act.slot !== exp.slot ||
      act.feederA !== exp.feederA ||
      act.feederB !== exp.feederB
    ) {
      return { valid: false, reason: `Structure du match ${exp.id} altérée.` };
    }
    if (exp.round === 1 || tournament.format === 'league') {
      if (
        act.playerAId !== exp.playerAId ||
        act.playerBId !== exp.playerBId ||
        act.seedA !== exp.seedA ||
        act.seedB !== exp.seedB
      ) {
        return { valid: false, reason: `Appariement initial du match ${exp.id} altéré.` };
      }
      if (exp.resultType === 'bye' && (act.resultType !== 'bye' || act.winnerId !== exp.winnerId)) {
        return { valid: false, reason: `Exemption (BYE) du match ${exp.id} altérée.` };
      }
    }
  }

  return { valid: true };
}

export type AdvanceAction =
  | {
      type: 'prune_unready';
      unreadyUids: string[];
    }
  | {
      type: 'fill_feeders';
      matchId: string;
      playerAId: string;
      seedA: number;
      playerBId: string;
      seedB: number;
    }
  | {
      type: 'resolve_bot_match';
      matchId: string;
      winnerId: string;
    }
  | {
      type: 'start_match';
      matchId: string;
      xId: string;
      oId: string;
      gameCode: string;
    }
  | {
      type: 'ensure_game';
      matchId: string;
      gameCode: string;
      xId: string;
      oId: string;
      isVsBot: boolean;
    }
  | {
      type: 'join_game';
      matchId: string;
      gameCode: string;
    }
  | {
      type: 'replay_draw';
      matchId: string;
      attempt: number;
      xId: string;
      oId: string;
      gameCode: string;
    }
  | {
      type: 'finish_match';
      matchId: string;
      winnerId: string;
      resultType: Exclude<TournamentMatchResultType, '' | 'bye' | 'auto'>;
    }
  | {
      type: 'advance_round';
      nextRound: number;
    }
  | {
      type: 'finish_tournament';
      championId: string;
      championName: string;
    };

export interface AdvanceInput {
  currentUid: string;
  tournament: TournamentDocument;
  entrants: readonly TournamentEntrant[];
  matches: readonly TournamentMatch[];
  gamesByCode: Readonly<Record<string, GameDocument | null | undefined>>;
  nowMs: number;
}

/**
 * Moteur d'arbitrage distribué pur, déterministe et idempotent.
 * N'exécute aucune écriture et ne dépend pas de Firebase.
 */
export function advance(input: AdvanceInput): AdvanceAction[] {
  const { currentUid, tournament, entrants, matches, gamesByCode, nowMs } = input;
  if (!currentUid || !tournament.players.includes(currentUid)) {
    return [];
  }

  const actions: AdvanceAction[] = [];

  if (tournament.status === 'registration') {
    const startAtMs = getTimestampMillis(tournament.startAt);
    if (startAtMs > 0 && nowMs >= startAtMs) {
      const unreadyUids = entrants
        .filter((e) => !e.isBot && !e.ready && tournament.players.includes(e.uid))
        .map((e) => e.uid);
      if (unreadyUids.length > 0) {
        actions.push({ type: 'prune_unready', unreadyUids });
      }
    }
    return actions;
  }

  if (tournament.status !== 'running') {
    return [];
  }

  if (!verifyTournamentIntegrity(tournament, matches).valid) {
    return [];
  }

  const matchesById = new Map<string, TournamentMatch>();
  for (const m of matches) {
    matchesById.set(m.id, m);
  }

  const seedByUid = new Map<string, number>();
  tournament.seedOrder.forEach((uid, idx) => seedByUid.set(uid, idx + 1));

  // 1. Remplir les tours suivants dès que les feeders sont terminés
  for (const m of matches) {
    if (m.status !== 'pending' || (!m.feederA && !m.feederB)) continue;
    const feederA = m.feederA ? matchesById.get(m.feederA) : undefined;
    const feederB = m.feederB ? matchesById.get(m.feederB) : undefined;

    const nextA =
      m.playerAId === '' && feederA?.status === 'finished' && feederA.winnerId !== ''
        ? feederA.winnerId
        : m.playerAId;
    const nextB =
      m.playerBId === '' && feederB?.status === 'finished' && feederB.winnerId !== ''
        ? feederB.winnerId
        : m.playerBId;

    if (nextA !== m.playerAId || nextB !== m.playerBId) {
      actions.push({
        type: 'fill_feeders',
        matchId: m.id,
        playerAId: nextA,
        seedA: nextA ? seedByUid.get(nextA) ?? m.seedA : m.seedA,
        playerBId: nextB,
        seedB: nextB ? seedByUid.get(nextB) ?? m.seedB : m.seedB,
      });
    }
  }

  // 2. Résoudre Bot vs Bot & démarrer les matchs prêts
  for (const m of matches) {
    if (m.status !== 'pending') continue;
    if (!m.playerAId || !m.playerBId || m.playerBId === 'BYE') continue;

    // Sécurité supplémentaire : ne jamais démarrer si un feeder n'est pas terminé
    if (m.feederA) {
      const fA = matchesById.get(m.feederA);
      if (!fA || fA.status !== 'finished') continue;
    }
    if (m.feederB) {
      const fB = matchesById.get(m.feederB);
      if (!fB || fB.status !== 'finished') continue;
    }

    const aIsBot = isBotUid(m.playerAId);
    const bIsBot = isBotUid(m.playerBId);

    if (aIsBot && bIsBot) {
      const winnerId = resolveBotVsBotWinner(
        tournament.shuffleSeed,
        m.id,
        m.playerAId,
        m.playerBId
      );
      actions.push({
        type: 'resolve_bot_match',
        matchId: m.id,
        winnerId,
      });
      continue;
    }

    let xId = m.playerAId;
    let oId = m.playerBId;
    if (aIsBot && !bIsBot) {
      xId = m.playerBId;
      oId = m.playerAId;
    }

    actions.push({
      type: 'start_match',
      matchId: m.id,
      xId,
      oId,
      gameCode: `T${tournament.code}_${m.id}_0`,
    });
  }

  // 3. Suivre et arbitrer les matchs en cours
  for (const m of matches) {
    if (m.status !== 'playing') continue;
    const game = gamesByCode[m.gameCode];
    const startedAtMs = getTimestampMillis(m.startedAt);

    if (game && game.status === 'finished') {
      if (game.winner === 'X' || game.winner === 'O') {
        const winnerId = game.winner === 'X' ? m.xId : m.oId;
        actions.push({
          type: 'finish_match',
          matchId: m.id,
          winnerId,
          resultType: 'win',
        });
      } else if (game.winner === 'draw') {
        if (tournament.format === 'league') {
          actions.push({
            type: 'finish_match',
            matchId: m.id,
            winnerId: '',
            resultType: 'draw',
          });
        } else if (m.attempt < 2) {
          const nextAttempt = m.attempt + 1;
          actions.push({
            type: 'replay_draw',
            matchId: m.id,
            attempt: nextAttempt,
            xId: m.oId,
            oId: m.xId,
            gameCode: `T${tournament.code}_${m.id}_${nextAttempt}`,
          });
        } else {
          const winnerId = m.seedA <= m.seedB ? m.playerAId : m.playerBId;
          actions.push({
            type: 'finish_match',
            matchId: m.id,
            winnerId,
            resultType: 'tiebreak',
          });
        }
      }
      continue;
    }

    // Forfait de départ (> 60 s sans partie ou partie encore en waiting)
    if (startedAtMs > 0 && nowMs - startedAtMs > 60_000) {
      if (!game) {
        const winnerId = m.seedA <= m.seedB ? m.playerAId : m.playerBId;
        actions.push({
          type: 'finish_match',
          matchId: m.id,
          winnerId,
          resultType: 'walkover',
        });
        continue;
      }
      if (game.status === 'waiting') {
        actions.push({
          type: 'finish_match',
          matchId: m.id,
          winnerId: m.xId,
          resultType: 'walkover',
        });
        continue;
      }
    }

    if (!game && currentUid === m.xId) {
      actions.push({
        type: 'ensure_game',
        matchId: m.id,
        gameCode: m.gameCode,
        xId: m.xId,
        oId: m.oId,
        isVsBot: isBotUid(m.oId),
      });
    } else if (
      game &&
      game.status === 'waiting' &&
      currentUid === m.oId &&
      !isBotUid(m.oId)
    ) {
      actions.push({
        type: 'join_game',
        matchId: m.id,
        gameCode: m.gameCode,
      });
    }
  }

  // 4. Mettre à jour le tour courant
  const unfinishedRounds = matches
    .filter((m) => m.status !== 'finished')
    .map((m) => m.round);
  if (unfinishedRounds.length > 0) {
    const lowestUnfinishedRound = Math.min(...unfinishedRounds);
    if (
      lowestUnfinishedRound > tournament.currentRound &&
      lowestUnfinishedRound <= tournament.totalRounds
    ) {
      actions.push({
        type: 'advance_round',
        nextRound: lowestUnfinishedRound,
      });
    }
  }

  // 5. Clôturer le championnat quand tous les matchs sont terminés
  const allMatchesFinished =
    matches.length > 0 &&
    matches.every((m) => m.status === 'finished') &&
    tournament.matchesFinished === tournament.totalMatches;

  if (allMatchesFinished) {
    let championId = '';
    if (tournament.format === 'knockout') {
      const finalMatch = matches.find(
        (m) => m.round === tournament.totalRounds && m.slot === 1
      );
      championId = finalMatch?.winnerId || '';
    } else {
      const standings = computeLeagueStandings(entrants, matches);
      championId = standings[0]?.uid || '';
    }

    if (championId) {
      const championEntrant = entrants.find((e) => e.uid === championId);
      const championName = championEntrant?.name || 'Champion';
      actions.push({
        type: 'finish_tournament',
        championId,
        championName,
      });
    }
  }

  return actions;
}
