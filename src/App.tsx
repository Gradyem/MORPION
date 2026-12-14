/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { MotionConfig } from 'motion/react';
import { auth, getFriendlyErrorMessage, googleProvider } from './lib/firebase';
import {
  acceptUserTerms,
  createAiGame,
  createMultiplayerGame,
  fetchActiveGamesForResume,
  joinMultiplayerGame,
  sanitizeUserProfileInput,
  syncUserProfile,
  updateUserNameAndCountry,
} from './services/firestoreService';
import { useTheme } from './hooks/useTheme';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BottomTabBar, type PrimaryTab } from './components/BottomTabBar';
import { SkeletonBlock, SkeletonBoard } from './components/Skeleton';
import { LoginScreen } from './components/LoginScreen';
import { TermsScreen } from './components/TermsScreen';
import { NameCountrySheet } from './components/NameCountrySheet';
import { HomeScreen } from './components/HomeScreen';
import { ProfileView } from './components/ProfileView';
import { AiGameView } from './components/AiGameView';
import { MultiplayerGameView } from './components/MultiplayerGameView';
import { HistoryView } from './components/HistoryView';
import { GameDetailView } from './components/GameDetailView';
import { LeaderboardView } from './components/LeaderboardView';
import { TournamentCreateModal } from './components/TournamentCreateModal';
import { TournamentView } from './components/TournamentView';
import {
  createTournament,
  fetchTournament,
  joinTournament,
} from './services/tournamentService';
import { catchUpPlayerRatings } from './services/leaderboardService';
import type {
  AiLevel,
  AppView,
  GameDocument,
  TournamentFormat,
  TournamentTurnSeconds,
  TurnSeconds,
  UserProfile,
} from './types/game';

function getInitialInviteCode(): string {
  if (typeof window === 'undefined') return '';
  const raw = new URLSearchParams(window.location.search).get('code') || '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleaned.length === 6 ? cleaned : '';
}

function getInitialTournamentCode(): string {
  if (typeof window === 'undefined') return '';
  const raw = new URLSearchParams(window.location.search).get('tid') || '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleaned.length === 6 ? cleaned : '';
}

function MorpionApp() {
  const { theme, toggleTheme } = useTheme();

  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [view, setView] = useState<AppView>('home');
  const [activeGameCode, setActiveGameCode] = useState<string>('');
  const [activeTournamentCode, setActiveTournamentCode] = useState<string>('');
  const [detailGameCode, setDetailGameCode] = useState<string>('');
  const [aiLevel, setAiLevel] = useState<AiLevel>('hard');
  const [turnSeconds, setTurnSeconds] = useState<TurnSeconds>(0);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [resumeGames, setResumeGames] = useState<GameDocument[]>([]);
  const [showNameCountrySheet, setShowNameCountrySheet] = useState(false);
  const [showTournamentModal, setShowTournamentModal] = useState(false);
  const [nameCountryMandatory, setNameCountryMandatory] = useState(false);
  const [pendingMultiplayerAction, setPendingMultiplayerAction] = useState<
    (() => Promise<void>) | null
  >(null);

  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [pendingInviteCode, setPendingInviteCode] = useState<string>(getInitialInviteCode);
  const [pendingTournamentCode, setPendingTournamentCode] = useState<string>(
    getInitialTournamentCode
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        setProfileReady(false);
        const fallback = sanitizeUserProfileInput(firebaseUser);
        setUserProfile(fallback);
        try {
          const synced = await syncUserProfile(firebaseUser);
          setUserProfile(synced);
        } catch (err) {
          console.error('Erreur de synchronisation du profil utilisateur:', err);
        } finally {
          setProfileReady(true);
        }
      } else {
        setUserProfile(null);
        setResumeGames([]);
        setShowNameCountrySheet(false);
        setShowTournamentModal(false);
        setNameCountryMandatory(false);
        setPendingMultiplayerAction(null);
        setView('home');
        setActiveGameCode('');
        setActiveTournamentCode('');
        setDetailGameCode('');
        setProfileReady(true);
      }
      setAuthReady(true);
    });

    return unsubscribe;
  }, []);

  // Réinitialise le défilement en haut à chaque changement d'écran ou d'onglet
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [view, activeGameCode, detailGameCode, activeTournamentCode]);

  // Charge les parties actives pour le bandeau "Reprendre" à l'accueil
  useEffect(() => {
    if (!authReady || !profileReady || !user || !userProfile?.termsAcceptedAt) return;
    if (view !== 'home') return;

    let active = true;
    fetchActiveGamesForResume(user.uid)
      .then((list) => {
        if (active) setResumeGames(list);
      })
      .catch(() => {
        if (active) setResumeGames([]);
      });

    return () => {
      active = false;
    };
  }, [authReady, profileReady, user, userProfile?.termsAcceptedAt, view]);

  // Rattrapage automatique du classement Elo (7 derniers jours) à l'ouverture
  useEffect(() => {
    if (!authReady || !profileReady || !user || !userProfile?.termsAcceptedAt) return;
    void catchUpPlayerRatings(user, userProfile);
  }, [authReady, profileReady, user, userProfile?.termsAcceptedAt]);

  // Rejoint automatiquement le lien ?code=XXXXXX après acceptation des CGU et renseignement nom+pays
  useEffect(() => {
    if (!authReady || !profileReady || !user || !pendingInviteCode) return;
    if (!userProfile?.termsAcceptedAt) return;

    if (!userProfile.country) {
      setNameCountryMandatory(true);
      setShowNameCountrySheet(true);
      return;
    }

    const codeToJoin = pendingInviteCode;
    setPendingInviteCode('');
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', window.location.pathname);
    }

    let active = true;
    async function autoJoin() {
      setHomeError(null);
      setPendingMessage('Connexion à l’adversaire…');
      try {
        const res = await joinMultiplayerGame(user!, codeToJoin, userProfile);
        if (!active) return;
        if (res.ok) {
          setActiveGameCode(res.code);
          setView('multiplayer_game');
        } else {
          setHomeError(res.errorMessage || 'Impossible de rejoindre cette partie.');
        }
      } catch (err) {
        if (active) setHomeError(getFriendlyErrorMessage(err));
      } finally {
        if (active) setPendingMessage(null);
      }
    }
    void autoJoin();

    return () => {
      active = false;
    };
  }, [authReady, profileReady, user, userProfile, pendingInviteCode]);

  // Rejoint automatiquement le lien ?tid=XXXXXX après acceptation des CGU et renseignement nom+pays
  useEffect(() => {
    if (!authReady || !profileReady || !user || !pendingTournamentCode) return;
    if (!userProfile?.termsAcceptedAt) return;

    if (!userProfile.country) {
      setNameCountryMandatory(true);
      setShowNameCountrySheet(true);
      return;
    }

    const codeToOpen = pendingTournamentCode;
    setPendingTournamentCode('');
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', window.location.pathname);
    }

    let active = true;
    async function autoJoinTournament() {
      setHomeError(null);
      setPendingMessage('Connexion au championnat…');
      try {
        const res = await joinTournament({
          user: user!,
          profile: userProfile,
          code: codeToOpen,
        });
        if (!active) return;
        if (res.ok) {
          setActiveTournamentCode(res.code);
          setView('tournament');
        } else {
          const existing = await fetchTournament(codeToOpen);
          if (!active) return;
          if (
            existing &&
            (existing.openSpectate || existing.players.includes(user!.uid))
          ) {
            setActiveTournamentCode(existing.code);
            setView('tournament');
          } else {
            setHomeError(
              res.errorMessage || 'Impossible de rejoindre ce championnat.'
            );
          }
        }
      } catch (err) {
        if (active) setHomeError(getFriendlyErrorMessage(err));
      } finally {
        if (active) setPendingMessage(null);
      }
    }
    void autoJoinTournament();

    return () => {
      active = false;
    };
  }, [authReady, profileReady, user, userProfile, pendingTournamentCode]);

  async function handleGoogleSignIn() {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Connexion annulée. Veuillez réessayer.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('La fenêtre Google a été bloquée par votre navigateur.');
      } else {
        setAuthError('Impossible de vous connecter avec Google pour le moment.');
      }
    } finally {
      setIsSigningIn(false);
    }
  }

  async function handleSignOut() {
    await signOut(auth);
  }

  async function handleAcceptTerms() {
    if (!user) return;
    try {
      const updated = await acceptUserTerms(user, userProfile);
      setUserProfile(updated);
      if (!updated.country) {
        setNameCountryMandatory(Boolean(pendingInviteCode || pendingTournamentCode));
        setShowNameCountrySheet(true);
      }
    } catch (err) {
      throw new Error(getFriendlyErrorMessage(err));
    }
  }

  async function handleSaveOnboardingProfile(name: string, country: string) {
    if (!user) return;
    try {
      const updated = await updateUserNameAndCountry({
        uid: user.uid,
        name,
        country,
      });
      const nextProfile: UserProfile = {
        ...(userProfile || sanitizeUserProfileInput(user)),
        name: updated.name,
        country: updated.country,
      };
      setUserProfile(nextProfile);
      setShowNameCountrySheet(false);
      setNameCountryMandatory(false);

      const action = pendingMultiplayerAction;
      setPendingMultiplayerAction(null);
      if (action) {
        await action();
      }
    } catch (err) {
      throw new Error(getFriendlyErrorMessage(err));
    }
  }

  async function handleStartAiGame(level: AiLevel) {
    if (!user) return;
    setHomeError(null);
    setPendingMessage('Création de la partie…');
    try {
      const created = await createAiGame(user, level, turnSeconds, userProfile);
      setActiveGameCode(created.code);
      setView('ai_game');
    } catch (err) {
      throw new Error(getFriendlyErrorMessage(err));
    } finally {
      setPendingMessage(null);
    }
  }

  async function executeCreateMultiplayer(profileOverride?: UserProfile | null) {
    if (!user) return;
    setHomeError(null);
    setPendingMessage('Création de la partie…');
    try {
      const code = await createMultiplayerGame(
        user,
        turnSeconds,
        profileOverride ?? userProfile
      );
      setActiveGameCode(code);
      setView('multiplayer_game');
    } catch (err) {
      throw new Error(getFriendlyErrorMessage(err));
    } finally {
      setPendingMessage(null);
    }
  }

  async function handleCreateMultiplayer() {
    if (!user) return;
    if (!userProfile?.country) {
      setPendingMultiplayerAction(() => async () => {
        const fresh = await syncUserProfile(user).catch(() => userProfile);
        await executeCreateMultiplayer(fresh);
      });
      setNameCountryMandatory(true);
      setShowNameCountrySheet(true);
      return;
    }
    await executeCreateMultiplayer();
  }

  async function handleJoinWithCode(code: string): Promise<string | null> {
    if (!user) return 'Vous devez être connecté.';
    if (!userProfile?.country) {
      setPendingMultiplayerAction(() => async () => {
        const fresh = await syncUserProfile(user).catch(() => userProfile);
        setPendingMessage('Connexion à l’adversaire…');
        try {
          const res = await joinMultiplayerGame(user, code, fresh);
          if (res.ok) {
            setActiveGameCode(res.code);
            setView('multiplayer_game');
          } else {
            setHomeError(res.errorMessage || 'Impossible de rejoindre cette partie.');
          }
        } catch (err) {
          setHomeError(getFriendlyErrorMessage(err));
        } finally {
          setPendingMessage(null);
        }
      });
      setNameCountryMandatory(true);
      setShowNameCountrySheet(true);
      return null;
    }

    setHomeError(null);
    try {
      const res = await joinMultiplayerGame(user, code, userProfile);
      if (!res.ok) {
        return res.errorMessage || 'Impossible de rejoindre cette partie.';
      }
      setActiveGameCode(res.code);
      setView('multiplayer_game');
      return null;
    } catch (err) {
      return getFriendlyErrorMessage(err);
    }
  }

  function handleResumeGame(game: GameDocument) {
    setActiveGameCode(game.code);
    if (game.mode === 'ai') {
      setView('ai_game');
    } else {
      setView('multiplayer_game');
    }
  }

  function handleOpenDetail(code: string) {
    setDetailGameCode(code);
    setView('game_detail');
  }

  function handleOpenTournamentModal() {
    if (!user) return;
    setHomeError(null);
    if (!userProfile?.country) {
      setPendingMultiplayerAction(() => async () => {
        setShowTournamentModal(true);
      });
      setNameCountryMandatory(true);
      setShowNameCountrySheet(true);
      return;
    }
    setShowTournamentModal(true);
  }

  async function handleCreateTournamentSubmit(params: {
    name: string;
    format: TournamentFormat;
    maxPlayers: number;
    turnSeconds: TournamentTurnSeconds;
    openSpectate: boolean;
    startAtDate: Date | null;
  }): Promise<string | null> {
    if (!user) return 'Vous devez être connecté.';
    try {
      const code = await createTournament({
        user,
        profile: userProfile,
        ...params,
      });
      setShowTournamentModal(false);
      setActiveTournamentCode(code);
      setView('tournament');
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : getFriendlyErrorMessage(err);
    }
  }

  async function handleJoinTournamentSubmit(code: string): Promise<string | null> {
    if (!user) return 'Vous devez être connecté.';
    try {
      const res = await joinTournament({
        user,
        profile: userProfile,
        code,
      });
      if (res.ok) {
        setShowTournamentModal(false);
        setActiveTournamentCode(res.code);
        setView('tournament');
        return null;
      }
      const existing = await fetchTournament(code);
      if (existing && (existing.openSpectate || existing.players.includes(user.uid))) {
        setShowTournamentModal(false);
        setActiveTournamentCode(existing.code);
        setView('tournament');
        return null;
      }
      return res.errorMessage || 'Impossible de rejoindre ce championnat.';
    } catch (err) {
      return getFriendlyErrorMessage(err);
    }
  }

  if (!authReady || (user && !profileReady)) {
    return (
      <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] safe-top safe-bottom">
        <header className="max-w-lg mx-auto px-4 pt-6 pb-4 flex items-center justify-between">
          <SkeletonBlock className="h-8 w-28 rounded-full" />
          <SkeletonBlock className="h-9 w-9 rounded-full" />
        </header>
        <main className="max-w-lg mx-auto px-4 space-y-4">
          <SkeletonBoard />
          <SkeletonBlock className="h-14 w-full rounded-[16px]" />
          <SkeletonBlock className="h-14 w-full rounded-[16px]" />
        </main>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginScreen
        onSignIn={handleGoogleSignIn}
        isSigningIn={isSigningIn}
        errorMessage={authError}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  const resolvedProfile: UserProfile = userProfile || sanitizeUserProfileInput(user);

  if (!resolvedProfile.termsAcceptedAt) {
    return (
      <TermsScreen
        onAccept={handleAcceptTerms}
        onSignOut={handleSignOut}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (view === 'ai_game' && activeGameCode) {
    return (
      <AiGameView
        user={user}
        gameCode={activeGameCode}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        onBackHome={() => setView('home')}
        onRematch={handleStartAiGame}
        onOpenDetail={handleOpenDetail}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (view === 'multiplayer_game' && activeGameCode) {
    return (
      <MultiplayerGameView
        user={user}
        userCountry={resolvedProfile.country}
        userProfile={resolvedProfile}
        gameCode={activeGameCode}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        onBackHome={() => setView('home')}
        onCreateNewRoom={handleCreateMultiplayer}
        onOpenDetail={handleOpenDetail}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (view === 'game_detail' && detailGameCode) {
    return (
      <GameDetailView
        user={user}
        gameCode={detailGameCode}
        onBackHistory={() => setView('history')}
        onBackHome={() => setView('home')}
        onResumeGame={handleResumeGame}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (view === 'tournament' && activeTournamentCode) {
    return (
      <TournamentView
        user={user}
        userProfile={resolvedProfile}
        tournamentCode={activeTournamentCode}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        onBackHome={() => {
          setActiveTournamentCode('');
          setView('home');
        }}
        onOpenDetail={handleOpenDetail}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  const activePrimaryTab: PrimaryTab =
    view === 'leaderboard'
      ? 'leaderboard'
      : view === 'history'
      ? 'history'
      : view === 'profile' || view === 'stats'
      ? 'profile'
      : 'home';

  const handleSelectPrimaryTab = (tab: PrimaryTab) => {
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
    setPendingMessage(null);
    setView(tab);
  };

  return (
    <>
      {activePrimaryTab === 'profile' ? (
        <ProfileView
          profile={resolvedProfile}
          onProfileUpdated={setUserProfile}
          onBackHome={() => setView('home')}
          onSignOut={handleSignOut}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      ) : activePrimaryTab === 'history' ? (
        <HistoryView
          uid={user.uid}
          onBackHome={() => setView('home')}
          onResumeGame={handleResumeGame}
          onOpenDetail={handleOpenDetail}
          onPlayDefaultAi={() => void handleStartAiGame(aiLevel)}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      ) : activePrimaryTab === 'leaderboard' ? (
        <LeaderboardView
          profile={resolvedProfile}
          onBackHome={() => setView('home')}
          onOpenProfile={() => setView('profile')}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      ) : (
        <HomeScreen
          userName={resolvedProfile.name}
          userPhoto={resolvedProfile.photoUrl}
          userCountry={resolvedProfile.country}
          aiLevel={aiLevel}
          onChangeAiLevel={setAiLevel}
          turnSeconds={turnSeconds}
          onChangeTurnSeconds={setTurnSeconds}
          resumeGame={resumeGames[0] ?? null}
          onResumeGame={handleResumeGame}
          onPlayAi={handleStartAiGame}
          onCreateMultiplayer={handleCreateMultiplayer}
          onJoinWithCode={handleJoinWithCode}
          onOpenTournament={handleOpenTournamentModal}
          onOpenLeaderboard={() => setView('leaderboard')}
          onOpenHistory={() => setView('history')}
          onOpenStats={() => setView('profile')}
          onOpenProfile={() => setView('profile')}
          onSignOut={handleSignOut}
          pendingMessage={pendingMessage}
          onCancelPending={() => {
            setPendingMessage(null);
            setView('home');
          }}
          externalError={homeError}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      )}

      <BottomTabBar
        activeTab={activePrimaryTab}
        onSelectTab={handleSelectPrimaryTab}
      />

      <TournamentCreateModal
        open={showTournamentModal}
        defaultCreatorName={resolvedProfile.name}
        onClose={() => setShowTournamentModal(false)}
        onCreateTournament={handleCreateTournamentSubmit}
        onJoinTournament={handleJoinTournamentSubmit}
      />

      <NameCountrySheet
        open={showNameCountrySheet}
        initialName={resolvedProfile.name}
        initialCountry={resolvedProfile.country}
        mandatory={nameCountryMandatory}
        subtitle={
          nameCountryMandatory
            ? 'Obligatoire avant de jouer une partie multijoueur.'
            : 'Complétez votre nom et votre pays pour personnaliser votre profil.'
        }
        onSave={handleSaveOnboardingProfile}
        onClose={
          nameCountryMandatory
            ? undefined
            : () => {
                setShowNameCountrySheet(false);
                setPendingMultiplayerAction(null);
              }
        }
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <MorpionApp />
      </MotionConfig>
    </ErrorBoundary>
  );
}
