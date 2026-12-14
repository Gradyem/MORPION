import { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { COUNTRIES, countryCodeToFlag } from '../lib/countries';
import { triggerHaptic } from '../lib/haptics';

interface NameCountrySheetProps {
  open: boolean;
  initialName: string;
  initialCountry: string;
  mandatory?: boolean;
  subtitle?: string;
  onSave: (name: string, country: string) => Promise<void>;
  onClose?: () => void;
}

export function NameCountrySheet({
  open,
  initialName,
  initialCountry,
  mandatory = false,
  subtitle = 'Visible par vos adversaires en multijoueur.',
  onSave,
  onClose,
}: NameCountrySheetProps) {
  const [name, setName] = useState(initialName.slice(0, 30));
  const [country, setCountry] = useState(initialCountry || '');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredCountries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q)
    );
  }, [search]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const trimmedName = name.trim();
    if (trimmedName.length < 1 || trimmedName.length > 30) {
      setErrorMsg('Le nom doit contenir entre 1 et 30 caractères.');
      return;
    }
    if (!country) {
      setErrorMsg('Veuillez sélectionner votre pays.');
      return;
    }
    triggerHaptic(10);
    setErrorMsg(null);
    setSaving(true);
    try {
      await onSave(trimmedName, country);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible de mettre à jour votre profil.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!mandatory && !saving && onClose) onClose();
      }}
      dismissible={!mandatory && !saving && Boolean(onClose)}
      title="Nom et pays"
      subtitle={subtitle}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-[var(--ios-label-secondary)]">
            <label htmlFor="profile-name-input">Votre nom</label>
            <span className="font-mono tabular-nums">
              {name.trim().length}/30
            </span>
          </div>
          <input
            id="profile-name-input"
            type="text"
            maxLength={30}
            value={name}
            onChange={(e) => {
              setErrorMsg(null);
              setName(e.target.value);
            }}
            placeholder="Ex. Camille"
            className="w-full h-12 px-4 rounded-[14px] border border-[var(--ios-separator)] bg-[var(--ios-bg)] focus:border-[var(--ios-accent)] outline-none text-sm font-semibold text-[var(--ios-label)]"
          />
        </div>

        <div className="space-y-2">
          <label
            htmlFor="country-search-input"
            className="block text-xs font-semibold text-[var(--ios-label-secondary)]"
          >
            Pays {country ? `· ${countryCodeToFlag(country)}` : ''}
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--ios-label-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="country-search-input"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un pays…"
              className="w-full h-11 pl-10 pr-4 rounded-[14px] border border-[var(--ios-separator)] bg-[var(--ios-bg)] focus:border-[var(--ios-accent)] outline-none text-sm text-[var(--ios-label)]"
            />
          </div>

          <div className="max-h-[210px] overflow-y-auto rounded-[16px] border border-[var(--ios-separator)] divide-y divide-[var(--ios-separator)] bg-[var(--ios-bg)]">
            {filteredCountries.length === 0 ? (
              <p className="p-4 text-xs text-center text-[var(--ios-label-secondary)]">
                Aucun pays trouvé.
              </p>
            ) : (
              filteredCountries.map((c) => {
                const active = country === c.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      setErrorMsg(null);
                      setCountry(c.code);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-2 flex items-center justify-between gap-3 text-left text-sm cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--ios-accent)]/12 text-[var(--ios-accent)] font-semibold'
                        : 'text-[var(--ios-label)] hover:bg-[var(--ios-card-secondary)]/60'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="text-lg shrink-0" aria-hidden="true">
                        {countryCodeToFlag(c.code)}
                      </span>
                      <span className="truncate">{c.name}</span>
                    </span>
                    {active && (
                      <Check className="w-4 h-4 text-[var(--ios-accent)] shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {errorMsg && (
          <p
            role="alert"
            className="text-xs text-[var(--ios-danger)] font-semibold text-center"
          >
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={saving || name.trim().length < 1 || !country}
          className="w-full min-h-[50px] px-5 rounded-[16px] bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-45 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer transition-opacity"
        >
          {saving ? (
            <>
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full bg-white animate-pulse"
              />
              <span>Enregistrement…</span>
            </>
          ) : (
            <span>Enregistrer</span>
          )}
        </button>
      </form>
    </BottomSheet>
  );
}
