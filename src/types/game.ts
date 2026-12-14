import type { Timestamp } from 'firebase/firestore';

export type CellValue = '' | 'X' | 'O';
export type PlayerSymbol = 'X' | 'O';
export type GameMode = 'ai' | 'multiplayer';
export type GameStatus = 'waiting' | 'playing' | 'finished';
export type GameWinner = '' | 'X' | 'O' | 'draw';
export type AiLevel = 'easy' | 'medium' | 'hard';
export type EndReason = '' | 'win' | 'draw' | 'abandon' | 'timeout';
export type EventType = 'move' | 'restore';
export type EventActor = 'human' | 'ai';
export type TurnSeconds = 0 | 5 | 10 | 15 | 20 | 30 | 45 | 60;
export type TournamentTurnSeconds = 5 | 10 | 15 | 20 | 30 | 45 | 60;
export type MessageKind = 'text' | 'reaction';
export type ReportReason = 'harcelement' | 'spam' | 'arnaque' | 'autre';
export type TournamentFormat = 'league' | 'knockout';
export type TournamentStatus = 'registration' | 'running' | 'finished' | 'cancelled';
export type TournamentMatchStatus = 'pending' | 'playing' | 'finished';
export type TournamentMatchResultType =
  | ''
  | 'win'
  | 'draw'
  | 'walkover'
  | 'tiebreak'
  | 'bye'
  | 'auto';

// Constantes alignées avec firebase-blueprint.json et firestore.rules
export const SCHEMA_LIMITS = {
  UID_MAX: 128,
  NAME_MAX: 30,
  TOURNAMENT_NAME_MAX: 40,
  EMAIL_MAX: 200,
  PHOTO_MAX: 500,
  COUNTRY_MAX: 2,
  CODE_MIN: 6,
  CODE_MAX: 64,
  MESSAGE_TEXT_MAX: 140,
  MESSAGE_INDEX_MAX: 100,
  TOURNAMENT_CHAT_INDEX_MAX: 150,
  TOURNAMENT_MIN_PLAYERS: 3,
  TOURNAMENT_MAX_PLAYERS: 20,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
} as const;

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  photoUrl: string;
  country: string;
  termsAcceptedAt?: Timestamp | Date;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface GameDocument {
  code: string;
  mode: GameMode;
  status: GameStatus;
  board: CellValue[];
  turn: PlayerSymbol;
  winner: GameWinner;
  winningLine: number[];
  moveCount: number;
  eventCount?: number;
  endReason?: EndReason;
  aiLevel?: AiLevel | '';
  branchOfGameId?: string;
  branchFromIndex?: number;
  turnSeconds?: TurnSeconds;
  tournamentId?: string;
  matchId?: string;
  playerXId: string;
  playerXName: string;
  playerXPhoto: string;
  playerXCountry?: string;
  playerOId: string;
  playerOName: string;
  playerOPhoto: string;
  playerOCountry?: string;
  participants: string[];
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface GameEvent {
  index: number;
  type: EventType;
  player: PlayerSymbol;
  cell: number;
  restoreToIndex: number;
  uid: string;
  actor: EventActor;
  prevHash: string;
  hash: string;
  createdAt?: Timestamp | Date;
}

export interface ChatMessage {
  id?: string;
  uid: string;
  kind: MessageKind;
  text: string;
  createdAt?: Timestamp | Date;
}

export interface GameContact {
  uid: string;
  whatsapp: string;
  createdAt?: Timestamp | Date;
}

export interface UserBlock {
  uid: string;
  createdAt?: Timestamp | Date;
}

export interface ReportDocument {
  reporterUid: string;
  reportedUid: string;
  gameId: string;
  messageId: string;
  reason: ReportReason;
  createdAt?: Timestamp | Date;
}

export interface TournamentDocument {
  code: string;
  name: string;
  creatorId: string;
  creatorName: string;
  format: TournamentFormat;
  maxPlayers: number;
  turnSeconds: TournamentTurnSeconds;
  openSpectate: boolean;
  status: TournamentStatus;
  players: string[];
  readyCount: number;
  shuffleSeed: number;
  seedOrder: string[];
  currentRound: number;
  totalRounds: number;
  totalMatches: number;
  matchesFinished: number;
  points: Record<string, number>;
  wins: Record<string, number>;
  championId: string;
  championName: string;
  startAt?: Timestamp | Date;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface TournamentEntrant {
  uid: string;
  name: string;
  photo: string;
  country: string;
  isBot: boolean;
  ready: boolean;
  seed: number;
  joinedAt?: Timestamp | Date;
}

export interface TournamentMatch {
  id: string;
  round: number;
  slot: number;
  playerAId: string;
  playerBId: string;
  seedA: number;
  seedB: number;
  feederA: string;
  feederB: string;
  xId: string;
  oId: string;
  gameCode: string;
  attempt: number;
  status: TournamentMatchStatus;
  winnerId: string;
  resultType: TournamentMatchResultType;
  startedAt?: Timestamp | Date;
}

export type LeaderboardTierId =
  | 'bronze'
  | 'argent'
  | 'or'
  | 'platine'
  | 'diamant'
  | 'maitre';

export interface LeaderboardEntry {
  uid: string;
  name: string;
  photo: string;
  country: string;
  rating: number;
  rated: number;
  wins: number;
  draws: number;
  losses: number;
  streak: number;
  bestStreak: number;
  titles: number;
  podiums: number;
  tournamentsPlayed: number;
  listed: boolean;
  visible: boolean;
  updatedAt?: Timestamp | Date;
}

export type RatedGameResult = 'win' | 'draw' | 'loss';

export interface RatedGameRecord {
  gameId: string;
  opponentId: string;
  result: RatedGameResult;
  delta: number;
  createdAt?: Timestamp | Date;
}

export interface RatedTournamentRecord {
  tid: string;
  place: number;
  bonus: number;
  createdAt?: Timestamp | Date;
}

export type AppView =
  | 'home'
  | 'ai_game'
  | 'multiplayer_game'
  | 'history'
  | 'game_detail'
  | 'stats'
  | 'leaderboard'
  | 'profile'
  | 'tournament';
