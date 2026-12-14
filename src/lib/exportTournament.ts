import { countryCodeToFlag } from './countries';
import type { TournamentDocument, TournamentEntrant } from '../types/game';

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

/**
 * Génère une carte PNG de champion de championnat (champion, drapeau, nom, code)
 * et déclenche navigator.share si disponible, sinon le téléchargement.
 */
export async function exportChampionCardAsPng(
  tournament: TournamentDocument,
  championEntrant?: TournamentEntrant | null
): Promise<'shared' | 'downloaded'> {
  const width = 720;
  const height = 840;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Impossible d’initialiser le canvas d’export.');
  }

  // Fond dégradé festif sobre
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Carte centrale
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(40, 40, width - 80, height - 80, 36);
  ctx.fill();

  // Bandeau supérieur doré
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.roundRect(40, 40, width - 80, 170, [36, 36, 0, 0]);
  ctx.fill();

  // Trophée stylisé en texte + libellé
  ctx.textAlign = 'center';
  ctx.fillStyle = '#b45309';
  ctx.font = 'bold 54px system-ui, -apple-system, sans-serif';
  ctx.fillText('🏆', width / 2, 122);

  ctx.fillStyle = '#92400e';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('CHAMPIONNAT DE MORPION', width / 2, 176);

  // Nom du championnat & format
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(tournament.name.slice(0, 32), width / 2, 272);

  const formatLabel =
    tournament.format === 'league' ? 'Ligue · Tous contre tous' : 'Élimination directe';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 21px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `${formatLabel} · ${tournament.players.length} joueurs`,
    width / 2,
    312
  );

  // Médaillon champion
  ctx.fillStyle = '#eff6ff';
  ctx.strokeStyle = '#3b82f6';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(width / 2, 446, 74, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const championName = tournament.championName || championEntrant?.name || 'Champion';
  const initials = championName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'CH';

  ctx.fillStyle = '#1d4ed8';
  ctx.font = 'bold 44px system-ui, -apple-system, sans-serif';
  ctx.fillText(initials, width / 2, 462);

  const flag = championEntrant?.country ? countryCodeToFlag(championEntrant.country) : '';
  const displayChampion = `${flag ? `${flag} ` : ''}${championName}`.slice(0, 28);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 38px system-ui, -apple-system, sans-serif';
  ctx.fillText(displayChampion, width / 2, 578);

  ctx.fillStyle = '#059669';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('Vainqueur officiel', width / 2, 620);

  // Code du championnat
  ctx.fillStyle = '#f1f5f9';
  ctx.beginPath();
  ctx.roundRect(180, 668, width - 360, 74, 20);
  ctx.fill();

  ctx.fillStyle = '#475569';
  ctx.font = '600 16px system-ui, -apple-system, sans-serif';
  ctx.fillText('CODE DU CHAMPIONNAT', width / 2, 694);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 30px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(tournament.code, width / 2, 728);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((res) => {
      if (res) resolve(res);
      else reject(new Error('Échec de la génération de l’image PNG.'));
    }, 'image/png');
  });

  const fileName = `championnat-${tournament.code}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });
  const title = `Championnat ${tournament.name}`;
  const text = `${displayChampion} remporte le championnat ${tournament.name} (${tournament.code}) !`;

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({ files: [file], title, text });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  triggerDownload(file, fileName);
  return 'downloaded';
}
