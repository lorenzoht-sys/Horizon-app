import { View, Text, Image, StyleSheet } from '@react-pdf/renderer';
import type { LogoDocument } from '../../utils/logoDocuments';

export interface PdfPraticienSettings {
  prenom: string;
  nom: string;
  titre?: string;
  email: string;
  telephone: string;
  societe?: string;
  /** Image enregistrée dans « Mon profil ». L'export la transforme en `logo`, seul imprimé (exportPDF.ts). */
  logoPraticien?: string;
  logo?: LogoDocument | null;
}

const DARK = '#0D2B2B';
const LOGO_H = '/logo-horizon.png';

const S = StyleSheet.create({
  header: {
    backgroundColor: DARK,
    paddingVertical: 12,
    paddingHorizontal: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hLogoBox: { width: 78, height: 32 },
  hLogoFond: { backgroundColor: 'white', borderRadius: 4, padding: 3 },
  hLogo: { width: '100%', height: '100%', objectFit: 'contain' },
  hCenter: { flex: 1, paddingHorizontal: 14, alignItems: 'center' },
  hTitle: { color: 'white', fontSize: 12, fontFamily: 'Helvetica-Bold' },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: DARK,
    paddingVertical: 8,
    paddingHorizontal: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fLogoBox: { width: 44, height: 22 },
  fContact: { color: 'white', fontSize: 8, textAlign: 'center' },
  fPage: { color: 'white', fontSize: 9, minWidth: 28, textAlign: 'right' },
});

export function LogoHorizon() {
  return <View style={S.hLogoBox}><Image src={LOGO_H} style={S.hLogo} /></View>;
}

/** Logo du praticien, sur fond blanc quand il se perdrait dans le bandeau foncé. Sans logo, celui d'Horizon. */
export function LogoPraticien({ logo }: { logo?: LogoDocument | null }) {
  if (!logo) return <LogoHorizon />;
  return (
    <View style={logo.fondBlanc ? [S.hLogoBox, S.hLogoFond] : S.hLogoBox}>
      <Image src={logo.src} style={S.hLogo} />
    </View>
  );
}

export function PdfHeader({ settings, title }: { settings: PdfPraticienSettings; title: string }) {
  return (
    <View style={S.header}>
      <LogoHorizon />
      <View style={S.hCenter}>
        <Text style={S.hTitle}>{title}</Text>
      </View>
      <LogoPraticien logo={settings.logo} />
    </View>
  );
}

export function PdfFooter({ settings }: { settings: PdfPraticienSettings }) {
  return (
    <View style={S.footer} fixed>
      <View style={S.fLogoBox}><Image src={LOGO_H} style={S.hLogo} /></View>
      <Text style={S.fContact}>{[settings.telephone, settings.email].filter(Boolean).join('  ·  ')}</Text>
      <Text style={S.fPage} render={({ pageNumber, totalPages }) => `${pageNumber}/${totalPages}`} />
    </View>
  );
}
