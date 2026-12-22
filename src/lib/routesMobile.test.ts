import { describe, expect, it } from 'vitest';
import { URLS_MOBILE, ecranMobileDepuisUrl, estRouteInterfaceUnique, ongletDepuisUrl } from './routesMobile';

function ecran(url: string) {
  const u = new URL(url, 'https://horizon.test');
  return ecranMobileDepuisUrl(u.pathname, u.search);
}

describe('estRouteInterfaceUnique', () => {
  it('sert la fiche bénéficiaire par l’interface unique', () => {
    expect(estRouteInterfaceUnique('/participant/abc-123')).toBe(true);
    expect(estRouteInterfaceUnique('/participant/abc-123/')).toBe(true);
  });

  it('pas ses sous-écrans, ni les autres écrans', () => {
    for (const p of ['/', '/participant/abc/bilan/new', '/tournee']) {
      expect(estRouteInterfaceUnique(p)).toBe(false);
    }
  });

  it('sert aussi /archives (bénéficiaires archivés)', () => {
    expect(estRouteInterfaceUnique('/archives')).toBe(true);
    expect(estRouteInterfaceUnique('/archives/')).toBe(true);
  });

  it('sert aussi le détail d’un bilan existant, mais pas sa création', () => {
    expect(estRouteInterfaceUnique('/participant/abc/bilan/xyz')).toBe(true);
    expect(estRouteInterfaceUnique('/participant/abc/bilan/xyz/')).toBe(true);
    // /bilan/new (création) reste mobile-only, hors de ce chantier.
    expect(estRouteInterfaceUnique('/participant/abc/bilan/new')).toBe(false);
  });

  it('sert aussi le rapport d’évolution (comparaison de tous les bilans)', () => {
    expect(estRouteInterfaceUnique('/participant/abc/comparaison')).toBe(true);
    expect(estRouteInterfaceUnique('/participant/abc/comparaison/')).toBe(true);
  });

  it('sert aussi la création d’un contrat de suivi', () => {
    expect(estRouteInterfaceUnique('/participant/abc/contrat/nouveau')).toBe(true);
    expect(estRouteInterfaceUnique('/participant/abc/contrat/nouveau/')).toBe(true);
    // Les autres sous-écrans « contrat » restent desktop seulement.
    expect(estRouteInterfaceUnique('/participant/abc/contrat/c9')).toBe(false);
  });

  it('sert aussi la bibliothèque (exercices, modèles)', () => {
    expect(estRouteInterfaceUnique('/bibliotheque')).toBe(true);
    expect(estRouteInterfaceUnique('/bibliotheque/')).toBe(true);
  });

  it('sert le même formulaire bénéficiaire que l’ordinateur, en création et en modification', () => {
    expect(estRouteInterfaceUnique('/participants/nouveau')).toBe(true);
    expect(estRouteInterfaceUnique('/participants/p1/modifier')).toBe(true);
    expect(estRouteInterfaceUnique('/participants/p1')).toBe(false);
  });

  it('sert aussi les structures (liste + détail)', () => {
    expect(estRouteInterfaceUnique('/structures')).toBe(true);
    expect(estRouteInterfaceUnique('/structures/')).toBe(true);
    expect(estRouteInterfaceUnique('/structures/abc-123')).toBe(true);
    expect(estRouteInterfaceUnique('/structures/abc-123/')).toBe(true);
  });

  it('sert aussi les programmes d’un bénéficiaire, sans déborder sur le bilan en création', () => {
    expect(estRouteInterfaceUnique('/participant/abc/programme')).toBe(true);
    expect(estRouteInterfaceUnique('/participant/abc/programme/')).toBe(true);
    expect(estRouteInterfaceUnique('/participant/abc/programme/x')).toBe(false);
  });

  it('sert aussi la facturation (à valider + validées), cible de la notification du 1er du mois', () => {
    expect(estRouteInterfaceUnique('/factures')).toBe(true);
    expect(estRouteInterfaceUnique('/stats')).toBe(true);
    expect(estRouteInterfaceUnique('/stats/x')).toBe(false);
    expect(estRouteInterfaceUnique('/factures/')).toBe(true);
    expect(estRouteInterfaceUnique('/factures/a-valider')).toBe(true);
    expect(estRouteInterfaceUnique('/factures/a-valider/')).toBe(true);
    expect(estRouteInterfaceUnique('/factures/ca')).toBe(true);
    expect(estRouteInterfaceUnique('/factures/seances')).toBe(true);
    expect(estRouteInterfaceUnique('/factures/mois')).toBe(true);
    expect(estRouteInterfaceUnique('/factures/ca/')).toBe(true);
  });

  it('sert le profil de facturation, sous-page de Paramètres, sans changer /settings', () => {
    expect(estRouteInterfaceUnique('/settings/facturation')).toBe(true);
    expect(estRouteInterfaceUnique('/settings/facturation/')).toBe(true);
    expect(estRouteInterfaceUnique('/settings')).toBe(false);          // reste l'écran natif « parametres »
    expect(estRouteInterfaceUnique('/settings/autre')).toBe(false);
    expect(estRouteInterfaceUnique('/settings/facturation/x')).toBe(false);
  });

  it('ne sert que ces deux écrans de facturation, pas des routes voisines', () => {
    expect(estRouteInterfaceUnique('/factures/abc-123')).toBe(false);
    expect(estRouteInterfaceUnique('/factures/a-valider/x')).toBe(false);
    expect(estRouteInterfaceUnique('/factures/ca/x')).toBe(false);
    expect(estRouteInterfaceUnique('/facturation')).toBe(false);
    expect(estRouteInterfaceUnique('/facturesx')).toBe(false);
  });
});

describe('ecranMobileDepuisUrl', () => {
  it('onglet Bénéficiaires : actifs, archivés, structures (retour de Pierre du 02/12/2026)', () => {
    expect(ecran(URLS_MOBILE.beneficiairesArchives)).toEqual({ ecran: 'beneficiaires', vue: 'archives' });
    expect(ecran(URLS_MOBILE.beneficiairesStructures)).toEqual({ ecran: 'beneficiaires', vue: 'structures' });
    expect(ecran('/?onglet=beneficiaires&vue=nimporte')).toEqual({ ecran: 'beneficiaires' });
    expect(ongletDepuisUrl('/', '?onglet=beneficiaires&vue=structures')).toBe('beneficiaires');
    // Pages ouvertes depuis « Plus » : c'est « Plus » qui s'allume.
    for (const p of ['/stats', '/factures', '/factures/a-valider', '/bibliotheque', '/settings/facturation']) {
      expect(ongletDepuisUrl(p, '')).toBe('plus');
    }
  });

  it('onglets de la barre du bas', () => {
    expect(ecran('/')).toEqual({ ecran: 'accueil' });
    expect(ecran(URLS_MOBILE.beneficiaires)).toEqual({ ecran: 'beneficiaires' });
    expect(ecran(URLS_MOBILE.saisie)).toEqual({ ecran: 'saisie' });
    expect(ecran(URLS_MOBILE.plus)).toEqual({ ecran: 'plus' });
    expect(ecran('/tournee')).toEqual({ ecran: 'agenda', date: null });
    expect(ecran(URLS_MOBILE.assistant)).toEqual({ ecran: 'assistant', beneficiaireId: null });
  });

  it('/agenda : écran natif mobile (sous-chantier 1), distinct de /agenda-v2 (desktop seulement)', () => {
    expect(ecran(URLS_MOBILE.agenda)).toEqual({ ecran: 'agenda', date: null });
    // Adresse de l'ordinateur ouverte sur le téléphone : l'agenda, pas « Bientôt en version mobile » (22/12/2026).
    expect(ecran('/agenda-v2')).toEqual({ ecran: 'agenda', date: null });
  });

  it('/agenda?date=AAAA-MM-JJ : jour à ouvrir (lien de la notification « absence signalée »)', () => {
    expect(ecran(URLS_MOBILE.agendaJour('2026-10-07'))).toEqual({ ecran: 'agenda', date: '2026-10-07' });
    expect(URLS_MOBILE.agendaJour('2026-10-07')).toBe('/agenda?date=2026-10-07');
    expect(ongletDepuisUrl('/agenda', '?date=2026-10-07')).toBe('agenda');
  });

  it('/agenda?date= illisible ou inexistante : aujourd\'hui, comme sans paramètre', () => {
    for (const d of ['', '2026-10', '07-10-2026', '2026-02-31', '2026-13-01', 'demain']) {
      expect(ecran(`/agenda?date=${d}`)).toEqual({ ecran: 'agenda', date: null });
    }
    expect(ecran('/agenda?date=2028-02-29')).toEqual({ ecran: 'agenda', date: '2028-02-29' });
  });

  it('les URL construites pointent vers le bon écran (aller-retour)', () => {
    expect(ecran(URLS_MOBILE.assistantAvec('p1'))).toEqual({ ecran: 'assistant', beneficiaireId: 'p1' });
    expect(ecran(URLS_MOBILE.parametres)).toEqual({ ecran: 'parametres' });
    expect(ecran(URLS_MOBILE.nouveauBilan('p1'))).toEqual({ ecran: 'nouveauBilan', participantId: 'p1' });
    expect(ecran(URLS_MOBILE.choixBeneficiaireBilan)).toEqual({ ecran: 'nouveauBilan', participantId: null });
  });

  it('les URL mobiles sont celles des écrans desktop équivalents', () => {
    expect(URLS_MOBILE.fiche('p1')).toBe('/participant/p1');
    expect(URLS_MOBILE.nouveauBilan('p1')).toBe('/participant/p1/bilan/new');
    expect(URLS_MOBILE.modifierBeneficiaire('p1')).toBe('/participants/p1/modifier');
  });

  it('écrans desktop seulement : écran « bientôt en version mobile », avec un retour sensé', () => {
    expect(ecran('/participant/p1/programme')).toEqual({ ecran: 'paysage', retour: '/participant/p1' });
    expect(ecran('/participant/p1/bilan/b9/edit')).toEqual({ ecran: 'paysage', retour: '/participant/p1' });
    for (const p of ['/zones', '/admin/comptes']) {
      expect(ecran(p)).toEqual({ ecran: 'paysage', retour: URLS_MOBILE.plus });
    }
  });

  it('agenda ouvert sur une séance ou sur une création, avec l’écran de retour (2026-11-24)', () => {
    expect(ecran(URLS_MOBILE.agendaSeance('s1'))).toEqual({ ecran: 'agenda', date: null, seanceId: 's1', retour: 'accueil' });
    expect(ecran(URLS_MOBILE.nouvelleSeance)).toEqual({ ecran: 'agenda', date: null, creation: 'seance', retour: 'saisie' });
    expect(ecran('/agenda?seance=s1&retour=ailleurs')).toEqual({ ecran: 'agenda', date: null, seanceId: 's1' });
  });

  it('URL inconnue : accueil', () => {
    expect(ecran('/nimporte/quoi')).toEqual({ ecran: 'accueil' });
    expect(ecran('/?onglet=inconnu')).toEqual({ ecran: 'accueil' });
  });
});

describe('carte des bénéficiaires (onglet de la barre depuis le 2026-11-24)', () => {
  it('est servie par l’interface unique et allume l’onglet Carte', () => {
    expect(estRouteInterfaceUnique('/map')).toBe(true);
    expect(ongletDepuisUrl('/map', '')).toBe('carte');
  });
});

describe('ongletDepuisUrl', () => {
  it('met en évidence l’onglet de l’écran, et « Bénéfic. » sur la fiche', () => {
    expect(ongletDepuisUrl('/', '')).toBe('accueil');
    expect(ongletDepuisUrl('/', '?onglet=plus')).toBe('plus');
    expect(ongletDepuisUrl('/agenda', '')).toBe('agenda');
    expect(ongletDepuisUrl('/participant/p1', '')).toBe('beneficiaires');
    expect(ongletDepuisUrl('/archives', '')).toBe('beneficiaires');
    expect(ongletDepuisUrl('/participant/p1/bilan/b9', '')).toBe('beneficiaires');
    expect(ongletDepuisUrl('/participant/p1/comparaison', '')).toBe('beneficiaires');
    expect(ongletDepuisUrl('/participant/p1/contrat/nouveau', '')).toBe('beneficiaires');
    expect(ongletDepuisUrl('/participants/nouveau', '')).toBe('beneficiaires');
    // /agenda est l'onglet « Agenda » de la barre du bas (il remplace Tournée).
    expect(ongletDepuisUrl('/agenda', '?date=2026-10-07')).toBe('agenda');
  });
});
