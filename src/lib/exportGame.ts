import type { GameDocument } from '../types/game';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function shareOrDownloadFile(file: File, title: string, text: string): Promise<'shared' | 'downloaded'> {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title,
        text,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
      // Repli vers le téléchargement navigateur si le partage échoue
    }
  }
  triggerDownload(file, file.name);
  return 'downloaded';
}

function getOutcomeLabel(game: GameDocument): string {
  if (game.status !== 'finished') {
    return `En cours · Tour de ${game.turn}`;
  }
  if (game.endReason === 'abandon') {
    const winnerName = game.winner === 'X' ? game.playerXName : game.playerOName || 'Joueur O';
    return `Abandon · Victoire ${winnerName} (${game.winner})`;
  }
  if (game.endReason === 'timeout') {
    const winnerName = game.winner === 'X' ? game.playerXName : game.playerOName || 'Joueur O';
    return `Inactivité · Victoire ${winnerName} (${game.winner})`;
  }
  if (game.winner === 'draw') {
    return 'Match nul (égalité)';
  }
  const winnerName = game.winner === 'X' ? game.playerXName : game.playerOName || 'Joueur O';
  return `Victoire de ${winnerName} (${game.winner})`;
}

/**
 * Génère une image PNG haute résolution du plateau final et déclenche le partage natif ou le téléchargement.
 */
export async function exportGameAsPng(game: GameDocument): Promise<'shared' | 'downloaded'> {
  const width = 720;
  const height = 900;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Impossible d’initialiser le canvas d’export.');
  }

  // Fond général clair épuré
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, height);

  // Carte principale
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(36, 36, width - 72, height - 72, 32);
  ctx.fill();
  ctx.stroke();

  // En-tête
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Morpion · Salle ${game.code}`, 72, 102);

  ctx.fillStyle = '#475569';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  const modeText = game.mode === 'ai' ? 'Contre l’IA Minimax' : 'Multijoueur en ligne';
  ctx.fillText(`${modeText} · ${game.moveCount} coup${game.moveCount > 1 ? 's' : ''}`, 72, 140);

  // Joueurs X & O
  ctx.fillStyle = '#2563eb';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(`X : ${game.playerXName.slice(0, 22)}`, 72, 192);

  ctx.fillStyle = '#e11d48';
  ctx.fillText(`O : ${(game.playerOName || 'En attente').slice(0, 22)}`, 380, 192);

  // Plateau 3x3 centré
  const boardSize = 516;
  const boardX = (width - boardSize) / 2;
  const boardY = 236;
  const gap = 14;
  const cellSize = (boardSize - gap * 4) / 3;

  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(boardX, boardY, boardSize, boardSize, 28);
  ctx.fill();

  for (let i = 0; i < 9; i++) {
    const row = Math.floor(i / 3);
    const col = i % 3;
    const cx = boardX + gap + col * (cellSize + gap);
    const cy = boardY + gap + row * (cellSize + gap);
    const isWinning = game.winningLine.includes(i);

    if (isWinning && game.winner === 'X') {
      ctx.fillStyle = '#eff6ff';
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 4;
    } else if (isWinning && game.winner === 'O') {
      ctx.fillStyle = '#fff1f2';
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 4;
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
    }

    ctx.beginPath();
    ctx.roundRect(cx, cy, cellSize, cellSize, 20);
    ctx.fill();
    ctx.stroke();

    const val = game.board[i];
    const pad = cellSize * 0.27;
    if (val === 'X') {
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + pad, cy + pad);
      ctx.lineTo(cx + cellSize - pad, cy + cellSize - pad);
      ctx.moveTo(cx + cellSize - pad, cy + pad);
      ctx.lineTo(cx + pad, cy + cellSize - pad);
      ctx.stroke();
    } else if (val === 'O') {
      ctx.strokeStyle = '#e11d48';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx + cellSize / 2, cy + cellSize / 2, cellSize * 0.25, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Résultat en bas de carte
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(getOutcomeLabel(game), width / 2, 814);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('Échec de la génération de l’image PNG.'));
    }, 'image/png');
  });

  const fileName = `morpion-${game.code}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  return shareOrDownloadFile(
    file,
    `Morpion · ${game.code}`,
    getOutcomeLabel(game)
  );
}
