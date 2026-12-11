import { describe, expect, it } from 'vitest';
import type { AnamneseData, AntecedentMedical, GIRData, RgpdConsent, TraitementPatient } from '../types';
import { aidesMobiliteDepuis, calculerIMC, categorieIMC, computeCompletion, deplacer, formatIBAN, resumeAidesMobilite, sansEmoji, validerIBAN } from './formulaireBeneficiaire';

describe('IMC', () => {
  it('calcule au dixième et refuse les valeurs manquantes', () => {
    expect(calculerIMC(170, 70)).toBe(24.2);
    expect(calculerIMC(undefined, 70)).toBeNull();
    expect(calculerIMC(170, 0)).toBeNull();
  });

  it('suit les seuils OMS, sans le mot « morbide »', () => {
    expect(categorieIMC(18.4).label).toBe('Insuffisance pondérale');
    expect(categorieIMC(18.5).label).toBe('Corpulence normale');
    expect(categorieIMC(30).label).toBe('Obésité de classe I');
    expect(categorieIMC(35).label).toBe('Obésité de classe II');
    expect(categorieIMC(41).label).toBe('Obésité de classe III');
  });
});

describe('aides à la mobilité', () => {
  it('lit la nouvelle liste en priorité', () => {
    expect(aidesMobiliteDepuis({ aidesMobilite: ['Rollator', 'Canne simple'], aideMarche: 'Canne' })).toEqual(['Rollator', 'Canne simple']);
  });

  it("reprend l'ancien choix unique", () => {
    expect(aidesMobiliteDepuis({ aideMarche: 'Canne' })).toEqual(['Canne simple']);
    expect(aidesMobiliteDepuis({ aideMarche: 'Déambulateur' })).toEqual(['Déambulateur']);
    expect(aidesMobiliteDepuis({ aideMarche: 'Aucune' })).toEqual([]);
    expect(aidesMobiliteDepuis({ aideMarche: 'Autre' })).toEqual([]);
    expect(aidesMobiliteDepuis(undefined)).toEqual([]);
  });

  it('résume en texte pour les anciennes lectures', () => {
    expect(resumeAidesMobilite(['Rollator', 'Béquilles'], false)).toBe('Rollator, Béquilles');
    expect(resumeAidesMobilite([], true)).toBe('Aucune');
    expect(resumeAidesMobilite([], false)).toBeNull();
  });
});

describe('deplacer', () => {
  it('échange avec le voisin et ignore les bords', () => {
    expect(deplacer(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(deplacer(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(deplacer(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(deplacer(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });
});

describe('sansEmoji', () => {
  it("retire l'émoji de tête", () => {
    expect(sansEmoji("⚖️ Améliorer l'équilibre")).toBe("Améliorer l'équilibre");
    expect(sansEmoji('Objectif libre')).toBe('Objectif libre');
  });
});

// ─── Lot Q-20 : logique sortie de ParticipantForm.tsx, figée telle quelle ────
// Ces tests décrivent le comportement existant au moment de l'extraction
// (décembre 2026), pas un comportement souhaité : les écarts douteux sont
// marqués « BUG SUSPECT » et laissés en l'état.

describe('validerIBAN', () => {
  // IBAN d'exemple publics (documentation bancaire), aucune donnée réelle.
  const FR_VALIDE = 'FR7630006000011234567890189';

  it('accepte un IBAN FR valide, compact ou avec espaces', () => {
    expect(validerIBAN(FR_VALIDE)).toBe(true);
    expect(validerIBAN('FR76 3000 6000 0112 3456 7890 189')).toBe(true);
    expect(validerIBAN(' FR76\t3000 6000 0112 3456 7890 189 ')).toBe(true);
  });

  it('accepte les minuscules', () => {
    expect(validerIBAN(FR_VALIDE.toLowerCase())).toBe(true);
    expect(validerIBAN('fr76 3000 6000 0112 3456 7890 189')).toBe(true);
  });

  it('refuse une clé fausse ou un chiffre altéré', () => {
    expect(validerIBAN('FR7730006000011234567890189')).toBe(false);
    expect(validerIBAN('FR7630006000011234567890188')).toBe(false);
  });

  it('refuse vide, trop court, trop long', () => {
    expect(validerIBAN('')).toBe(false);
    expect(validerIBAN('   ')).toBe(false);
    expect(validerIBAN('FR76300060000')).toBe(false); // 13 caractères
    expect(validerIBAN('FR76' + '1'.repeat(31))).toBe(false); // 35 caractères
  });

  it('refuse un format inattendu (pays numérique, clé alphabétique, ponctuation)', () => {
    expect(validerIBAN('1276300060000112345678901')).toBe(false);
    expect(validerIBAN('FRAB30006000011234567890189')).toBe(false);
    expect(validerIBAN('FR76-3000-6000-0112-3456-7890-189')).toBe(false);
  });

  it("accepte les autres pays (contrôle mod 97 générique, lettres dans le BBAN)", () => {
    expect(validerIBAN('DE89370400440532013000')).toBe(true);
    expect(validerIBAN('GB82WEST12345698765432')).toBe(true);
    expect(validerIBAN('BE68539007547034')).toBe(true); // 16 caractères
    expect(validerIBAN('GB82WEST12345698765433')).toBe(false);
  });

  it('ne vérifie pas la longueur propre au pays', () => {
    // BUG SUSPECT : un IBAN « FR » de 15 caractères (au lieu de 27) passe dès
    // que la clé mod 97 tombe juste. Seules les bornes 14-34 sont contrôlées.
    expect(validerIBAN('FR9112345678901')).toBe(true);
  });
});

describe('formatIBAN', () => {
  it('regroupe par 4 sans espace final', () => {
    expect(formatIBAN('FR7630006000011234567890189')).toBe('FR76 3000 6000 0112 3456 7890 189');
    expect(formatIBAN('FR763000')).toBe('FR76 3000');
  });

  it('réécrit une saisie déjà espacée de façon irrégulière', () => {
    expect(formatIBAN('FR 763 0006000 01')).toBe('FR76 3000 6000 01');
    expect(formatIBAN('  FR76\n3000  ')).toBe('FR76 3000');
  });

  it('ne change pas la casse et ne filtre aucun caractère', () => {
    expect(formatIBAN('fr76-3000')).toBe('fr76 -300 0');
  });

  it('vide ou court', () => {
    expect(formatIBAN('')).toBe('');
    expect(formatIBAN('   ')).toBe('');
    expect(formatIBAN('FR7')).toBe('FR7');
  });
});

describe('computeCompletion', () => {
  type ProfilActivite = Parameters<typeof computeCompletion>[5];

  const RGPD_NON: RgpdConsent = {
    consentementDate: '', consentementObtenu: false,
    droitAcces: false, droitRectification: false, droitEffacement: false,
    methodeConsentement: 'oral_note',
  };
  const RGPD_OUI: RgpdConsent = { ...RGPD_NON, consentementDate: '2026-12-11', consentementObtenu: true };
  const PROFIL_VIDE: ProfilActivite = { objectifsPatient: [], activitesSouhaitees: [] };

  const CHAMPS_TEXTE = [
    'prenom', 'nom', 'dateNaissance', 'dateCreation', 'email', 'telephone',
    'nomNaissance', 'villeNaissance', 'codePostalNaissance',
    'adresseRue', 'adresseCodePostal', 'adresseVille',
    'taille', 'poids', 'iban', 'bic', 'allergies',
  ];
  const formVide = (): Record<string, string> => Object.fromEntries(CHAMPS_TEXTE.map(c => [c, '']));
  const formComplet = (): Record<string, string> => Object.fromEntries(CHAMPS_TEXTE.map(c => [c, 'x']));

  // GIR présent mais niveau non encore déterminé : `niveau: number | null`
  // dans GIRData, cas distinct d'un GIR absent.
  const GIR_SANS_NIVEAU: GIRData = { mode: 'direct', niveau: null, methode: 'direct', variables: {} };

  const TRAITEMENT: TraitementPatient = { id: 't1', nom: 'x' };
  const ANTECEDENT: AntecedentMedical = { id: 'a1', type: 'autre' };

  const ANAMNESE_COMPLETE: AnamneseData = {
    douleurQuotidienne: 0,
    fatigueQuotidienne: 0,
    contreIndications: 'non',
    chutes: { aChutes: 'non' },
    autonomie: { situationVie: 'Seul(e)', aideADomicile: 'non', aideMarche: 'Aucune', gir: { ...GIR_SANS_NIVEAU, niveau: 6 } },
    habitudesVie: {
      nombreRepas: '3', hydratation: '1 à 1,5L', qualiteSommeil: 3, heuresSommeil: 7,
      niveauAppetit: 3, variationPoids: 'non', tabagisme: 'non',
    },
    activitePhysique: { activitesActuelles: ['Marche'], activitesPrecedentes: [{ nom: 'Natation' }] },
    sedentariteScore: 0,
    fatigueScore: 0,
    cognition: { plaintesMemoire: 'non', suiviPsy: 'non', origineDemarche: 'Autre' },
    organisation: { joursDisponibles: ['Lun'], creneauxParJour: { Lun: [] } },
  };

  it('formulaire vide : 0 / 45', () => {
    expect(computeCompletion(formVide(), {}, [], [], RGPD_NON, PROFIL_VIDE)).toEqual({ filled: 0, total: 45 });
  });

  it('formulaire complet : 45 / 45, les zéros et « non » comptent comme remplis', () => {
    const r = computeCompletion(
      formComplet(), ANAMNESE_COMPLETE, [TRAITEMENT], [ANTECEDENT],
      RGPD_OUI, { objectifsPatient: ['x'], activitesSouhaitees: [] },
    );
    expect(r).toEqual({ filled: 45, total: 45 });
  });

  it('formulaire partiel : identité de base + nouvelle fiche (date de création préremplie)', () => {
    // Le composant préremplit dateCreation à la date du jour : une fiche
    // « vierge » affiche donc déjà 1 / 45. Le GIR sans niveau ne compte pas.
    const form = { ...formVide(), prenom: 'A', nom: 'B', dateCreation: '2026-12-11' };
    const anamnese: AnamneseData = { douleurQuotidienne: 4, autonomie: { gir: GIR_SANS_NIVEAU } };
    expect(computeCompletion(form, anamnese, [], [], RGPD_OUI, PROFIL_VIDE)).toEqual({ filled: 5, total: 45 });
  });

  it('le total ne dépend pas des données', () => {
    const { total } = computeCompletion({}, {}, [], [], RGPD_NON, PROFIL_VIDE);
    expect(total).toBe(45);
  });

  it('champ texte absent (undefined) = non rempli', () => {
    expect(computeCompletion({}, {}, [], [], RGPD_NON, PROFIL_VIDE).filled).toBe(0);
  });

  it("compte un champ texte fait d'espaces comme rempli", () => {
    // BUG SUSPECT : '   ' n'est ni '' ni null, il compte comme rempli.
    expect(computeCompletion({ ...formVide(), prenom: '   ' }, {}, [], [], RGPD_NON, PROFIL_VIDE).filled).toBe(1);
  });

  it('listes vides, objets vides et valeurs null ne comptent pas', () => {
    const anamnese: AnamneseData = {
      douleurQuotidienne: null,
      contreIndications: null,
      chutes: { aChutes: null },
      autonomie: { gir: null },
      activitePhysique: { activitesActuelles: [], activitesPrecedentes: [] },
      organisation: { joursDisponibles: [], creneauxParJour: {} },
    };
    expect(computeCompletion(formVide(), anamnese, [], [], RGPD_NON, PROFIL_VIDE).filled).toBe(0);
  });

  it('un créneau déclaré sans plage compte comme rempli (seules les clés sont lues)', () => {
    const anamnese: AnamneseData = { organisation: { creneauxParJour: { Lun: [] } } };
    expect(computeCompletion(formVide(), anamnese, [], [], RGPD_NON, PROFIL_VIDE).filled).toBe(1);
  });

  it("ne lit que objectifsPatient dans le profil d'activité", () => {
    // activitesSouhaitees et modeDeplacementHabituel sont reçus mais ignorés.
    const profil: ProfilActivite = { objectifsPatient: [], activitesSouhaitees: ['Marche'], modeDeplacementHabituel: 'voiture' };
    expect(computeCompletion(formVide(), {}, [], [], RGPD_NON, profil).filled).toBe(0);
    expect(computeCompletion(formVide(), {}, [], [], RGPD_NON, { ...PROFIL_VIDE, objectifsPatient: [''] }).filled).toBe(1);
  });

  it("l'ancienne aide à la marche compte, la nouvelle liste seule non", () => {
    // aidesMobilite n'est pas lu : c'est aideMarche (réécrit par
    // resumeAidesMobilite à chaque saisie) qui porte la complétion.
    const avecListe: AnamneseData = { autonomie: { aidesMobilite: ['Rollator'] } };
    const avecAncien: AnamneseData = { autonomie: { aideMarche: 'Rollator' } };
    expect(computeCompletion(formVide(), avecListe, [], [], RGPD_NON, PROFIL_VIDE).filled).toBe(0);
    expect(computeCompletion(formVide(), avecAncien, [], [], RGPD_NON, PROFIL_VIDE).filled).toBe(1);
  });
});
