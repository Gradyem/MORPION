export interface CountryOption {
  code: string;
  name: string;
  dialCode: string;
}

export const COUNTRIES: readonly CountryOption[] = [
  { code: 'AF', name: 'Afghanistan', dialCode: '+93' },
  { code: 'ZA', name: 'Afrique du Sud', dialCode: '+27' },
  { code: 'AL', name: 'Albanie', dialCode: '+355' },
  { code: 'DZ', name: 'Algérie', dialCode: '+213' },
  { code: 'DE', name: 'Allemagne', dialCode: '+49' },
  { code: 'AD', name: 'Andorre', dialCode: '+376' },
  { code: 'AO', name: 'Angola', dialCode: '+244' },
  { code: 'SA', name: 'Arabie saoudite', dialCode: '+966' },
  { code: 'AR', name: 'Argentine', dialCode: '+54' },
  { code: 'AM', name: 'Arménie', dialCode: '+374' },
  { code: 'AU', name: 'Australie', dialCode: '+61' },
  { code: 'AT', name: 'Autriche', dialCode: '+43' },
  { code: 'BE', name: 'Belgique', dialCode: '+32' },
  { code: 'BJ', name: 'Bénin', dialCode: '+229' },
  { code: 'BR', name: 'Brésil', dialCode: '+55' },
  { code: 'BG', name: 'Bulgarie', dialCode: '+359' },
  { code: 'BF', name: 'Burkina Faso', dialCode: '+226' },
  { code: 'BI', name: 'Burundi', dialCode: '+257' },
  { code: 'CM', name: 'Cameroun', dialCode: '+237' },
  { code: 'CA', name: 'Canada', dialCode: '+1' },
  { code: 'CV', name: 'Cap-Vert', dialCode: '+238' },
  { code: 'CF', name: 'Centrafrique', dialCode: '+236' },
  { code: 'CL', name: 'Chili', dialCode: '+56' },
  { code: 'CN', name: 'Chine', dialCode: '+86' },
  { code: 'CY', name: 'Chypre', dialCode: '+357' },
  { code: 'CO', name: 'Colombie', dialCode: '+57' },
  { code: 'KM', name: 'Comores', dialCode: '+269' },
  { code: 'CG', name: 'Congo', dialCode: '+242' },
  { code: 'CD', name: 'Congo (RDC)', dialCode: '+243' },
  { code: 'KR', name: 'Corée du Sud', dialCode: '+82' },
  { code: 'CI', name: 'Côte d’Ivoire', dialCode: '+225' },
  { code: 'HR', name: 'Croatie', dialCode: '+385' },
  { code: 'DK', name: 'Danemark', dialCode: '+45' },
  { code: 'DJ', name: 'Djibouti', dialCode: '+253' },
  { code: 'EG', name: 'Égypte', dialCode: '+20' },
  { code: 'AE', name: 'Émirats arabes unis', dialCode: '+971' },
  { code: 'ES', name: 'Espagne', dialCode: '+34' },
  { code: 'EE', name: 'Estonie', dialCode: '+372' },
  { code: 'US', name: 'États-Unis', dialCode: '+1' },
  { code: 'ET', name: 'Éthiopie', dialCode: '+251' },
  { code: 'FI', name: 'Finlande', dialCode: '+358' },
  { code: 'FR', name: 'France', dialCode: '+33' },
  { code: 'GA', name: 'Gabon', dialCode: '+241' },
  { code: 'GH', name: 'Ghana', dialCode: '+233' },
  { code: 'GR', name: 'Grèce', dialCode: '+30' },
  { code: 'GN', name: 'Guinée', dialCode: '+224' },
  { code: 'HT', name: 'Haïti', dialCode: '+509' },
  { code: 'HU', name: 'Hongrie', dialCode: '+36' },
  { code: 'IN', name: 'Inde', dialCode: '+91' },
  { code: 'ID', name: 'Indonésie', dialCode: '+62' },
  { code: 'IE', name: 'Irlande', dialCode: '+353' },
  { code: 'IS', name: 'Islande', dialCode: '+354' },
  { code: 'IL', name: 'Israël', dialCode: '+972' },
  { code: 'IT', name: 'Italie', dialCode: '+39' },
  { code: 'JP', name: 'Japon', dialCode: '+81' },
  { code: 'KE', name: 'Kenya', dialCode: '+254' },
  { code: 'LB', name: 'Liban', dialCode: '+961' },
  { code: 'LU', name: 'Luxembourg', dialCode: '+352' },
  { code: 'MG', name: 'Madagascar', dialCode: '+261' },
  { code: 'MY', name: 'Malaisie', dialCode: '+60' },
  { code: 'ML', name: 'Mali', dialCode: '+223' },
  { code: 'MA', name: 'Maroc', dialCode: '+212' },
  { code: 'MU', name: 'Maurice', dialCode: '+230' },
  { code: 'MR', name: 'Mauritanie', dialCode: '+222' },
  { code: 'MX', name: 'Mexique', dialCode: '+52' },
  { code: 'MC', name: 'Monaco', dialCode: '+377' },
  { code: 'NE', name: 'Niger', dialCode: '+227' },
  { code: 'NG', name: 'Nigeria', dialCode: '+234' },
  { code: 'NO', name: 'Norvège', dialCode: '+47' },
  { code: 'NZ', name: 'Nouvelle-Zélande', dialCode: '+64' },
  { code: 'NL', name: 'Pays-Bas', dialCode: '+31' },
  { code: 'PE', name: 'Pérou', dialCode: '+51' },
  { code: 'PH', name: 'Philippines', dialCode: '+63' },
  { code: 'PL', name: 'Pologne', dialCode: '+48' },
  { code: 'PT', name: 'Portugal', dialCode: '+351' },
  { code: 'QA', name: 'Qatar', dialCode: '+974' },
  { code: 'RO', name: 'Roumanie', dialCode: '+40' },
  { code: 'GB', name: 'Royaume-Uni', dialCode: '+44' },
  { code: 'RW', name: 'Rwanda', dialCode: '+250' },
  { code: 'SN', name: 'Sénégal', dialCode: '+221' },
  { code: 'SG', name: 'Singapour', dialCode: '+65' },
  { code: 'SE', name: 'Suède', dialCode: '+46' },
  { code: 'CH', name: 'Suisse', dialCode: '+41' },
  { code: 'TD', name: 'Tchad', dialCode: '+235' },
  { code: 'CZ', name: 'Tchéquie', dialCode: '+420' },
  { code: 'TH', name: 'Thaïlande', dialCode: '+66' },
  { code: 'TG', name: 'Togo', dialCode: '+228' },
  { code: 'TN', name: 'Tunisie', dialCode: '+216' },
  { code: 'TR', name: 'Turquie', dialCode: '+90' },
  { code: 'UA', name: 'Ukraine', dialCode: '+380' },
  { code: 'VN', name: 'Viêt Nam', dialCode: '+84' },
];

/**
 * Construit l'emoji drapeau à partir d'un code ISO 3166-1 alpha-2 (2 lettres).
 */
export function countryCodeToFlag(code?: string | null): string {
  if (!code) return '';
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean)) return '';
  const first = 0x1f1e6 + (clean.charCodeAt(0) - 65);
  const second = 0x1f1e6 + (clean.charCodeAt(1) - 65);
  return String.fromCodePoint(first, second);
}

export function getCountryByCode(code?: string | null): CountryOption | null {
  if (!code) return null;
  const clean = code.trim().toUpperCase();
  return COUNTRIES.find((c) => c.code === clean) ?? null;
}

export function getDialCodeForCountry(code?: string | null): string {
  return getCountryByCode(code)?.dialCode ?? '+33';
}

export interface WhatsAppValidationResult {
  valid: boolean;
  formatted: string;
  error?: string;
}

/**
 * Nettoie et valide un numéro WhatsApp au format E.164 (^\+[0-9]{7,15}$).
 */
export function validateWhatsAppNumber(raw: string): WhatsAppValidationResult {
  const compact = raw.replace(/[\s().-]+/g, '').trim();
  if (!/^\+[0-9]{7,15}$/.test(compact)) {
    return {
      valid: false,
      formatted: compact,
      error: 'Entrez un numéro valide au format international (ex. +33612345678).',
    };
  }
  return {
    valid: true,
    formatted: compact,
  };
}
