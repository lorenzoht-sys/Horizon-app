import { describe, it, expect } from 'vitest';
import { corrigerTermes, rangerDictee } from './rangerDictee';

// Sorties réelles du moteur (clevercloud/dictee) pour une dictée inventée, lue par deux voix de synthèse.
const CALME = "Séance de ce matin avec Camille, 45 minutes. On a fait 3 séries de 10 levers de chaise, puis 2 séries de 8 montées sur la pointe des pieds. Ensuite l'équilibre Yone-Poddle, 30 secondes de chaque côté, avec appui sur la table. Elle était plutôt fatiguée, mais de bonne humeur. Elle signale une douleur au genou droit à 3 sur 10, surtout en descendant l'escalier. Attention, elle a changé de traitement pour la tension la semaine dernière. Globalement, elle progresse. Le time open go est passé à 11 secondes. La prochaine fois, prévoir les élastiques et refaire le test de marche de 6 minutes.";
const VOITURE = "Séance de ce matin avec Camille. 45 minutes. On a fait 3 séries de 10 levaires de chaise. Puis 2 séries de 8 montées sur la pointe des pieds. Ensuite l'équilibre Yoni-Podel. 30 secondes de chaque côté avec appui sur la table. Attention ! Elle a changé de traitement pour la tension la semaine dernière. La prochaine fois... prévoir les élastiques.";
const CONNUS = ['Lever de chaise', 'Montée sur la pointe des pieds', 'Équilibre unipodal', 'Marche nordique'];

describe('rangerDictee', () => {
  it('range une dictée complète', () => {
    const r = rangerDictee(CALME, CONNUS);
    expect(r.dureeMinutes).toBe(45);
    expect(r.exercices).toEqual([
      { nom: 'Lever de chaise', series: 3, repetitions: 10, dureeSecondes: null, commentaire: '' },
      { nom: 'Montée sur la pointe des pieds', series: 2, repetitions: 8, dureeSecondes: null, commentaire: '' },
      { nom: 'Équilibre unipodal', series: null, repetitions: null, dureeSecondes: 30, commentaire: 'de chaque côté, avec appui sur la table' },
    ]);
    expect(r.douleurs).toContain('genou droit à 3 sur 10');
    expect(r.attention).toContain('changé de traitement');
    expect(r.progression).toBe('en progrès');
    expect(r.prochaineFois).toContain('prévoir les élastiques');
    expect(r.observations).toContain('Timed Up and Go est passé à 11 secondes');
  });

  it('« fatiguée mais de bonne humeur » : ne tranche pas, garde la phrase', () => {
    const r = rangerDictee(CALME);
    expect(r.humeur).toBeNull();
    expect(r.observations).toContain('plutôt fatiguée, mais de bonne humeur');
    expect(rangerDictee('Elle était fatiguée.').humeur).toBe('fatigué');
    expect(rangerDictee('Il n\'était pas du tout fatigué.').humeur).toBeNull();
  });

  it('phrases hachées par le bruit : la durée seule et l\'hésitation sont comprises', () => {
    const r = rangerDictee(VOITURE, CONNUS);
    expect(r.dureeMinutes).toBe(45);
    expect(r.exercices.slice(0, 2).map(e => [e.nom, e.series, e.repetitions])).toEqual([['Lever de chaise', 3, 10], ['Montée sur la pointe des pieds', 2, 8]]);
    expect(r.prochaineFois).toBe('La prochaine fois, prévoir les élastiques.');
  });

  it('ne perd aucun mot important, où qu\'il soit rangé', () => {
    for (const texte of [CALME, VOITURE, 'Il a parlé de ses vacances. On a marché dans le parc, 20 minutes, sans pause. Il a oublié ses lunettes.', 'Trois séries de squats, il tremble beaucoup sur la dernière et je préfère qu\'on ralentisse un peu la semaine suivante.']) {
      const tout = JSON.stringify(rangerDictee(texte)).toLowerCase();
      const mots = corrigerTermes(texte).toLowerCase().match(/\p{L}{5,}/gu)!.filter(m => !/^(séance|séries?|secondes?|minutes?|ensuite|trois|quarante|cinquante)$/.test(m));
      expect(mots.filter(m => !tout.includes(m)), texte).toEqual([]);
    }
  });

  it('« pas de douleur » n\'allume pas l\'alerte douleur', () => {
    const r = rangerDictee('Aucune douleur aujourd\'hui. Il ne progresse pas.');
    expect(r.douleurs).toBe('');
    expect(r.progression).toBeNull();
    expect(r.observations).toContain('Aucune douleur');
  });

  it('nombres en lettres', () => {
    expect(rangerDictee('Séance de quarante-cinq minutes. Deux séries de douze squats.')).toMatchObject({ dureeMinutes: 45, exercices: [{ nom: 'Squats', series: 2, repetitions: 12 }] });
    expect(rangerDictee('Marche pendant vingt et une minutes avec les bâtons.').exercices[0]).toMatchObject({ dureeSecondes: 1260 });
  });

  it('un exercice inconnu garde les mots du praticien, un nom différent n\'est pas remplacé', () => {
    expect(rangerDictee('2 séries de 10 tirages élastique.', CONNUS).exercices[0].nom).toBe('Tirages élastique');
    expect(rangerDictee('Marche arrière pendant 40 secondes.', CONNUS).exercices[0].nom).toBe('Marche arrière');
  });

  it('tournures parlées : « 3 fois 10 », séries en secondes, séance d\'une heure', () => {
    const r = rangerDictee('Séance d\'une heure. On a commencé par 10 minutes de vélo, puis 3 fois 10 squats avec les élastiques jaunes. Après on a fait du gainage 3 séries de 30 secondes. Elle a fait ses levers de chaise, 12 répétitions, sans les mains.', ['Squats']);
    expect(r.dureeMinutes).toBe(60);
    expect(r.exercices).toEqual([
      { nom: 'Vélo', series: null, repetitions: null, dureeSecondes: 600, commentaire: '' },
      { nom: 'Squats avec les élastiques jaunes', series: 3, repetitions: 10, dureeSecondes: null, commentaire: '' },
      { nom: 'Gainage', series: 3, repetitions: null, dureeSecondes: 30, commentaire: '' },
      { nom: 'Levers de chaise', series: null, repetitions: 12, dureeSecondes: null, commentaire: 'sans les mains' },
    ]);
    expect(rangerDictee('Séance d\'une heure et demie.')).toMatchObject({ dureeMinutes: null, observations: 'Séance d\'une heure et demie.' });
  });

  it('un résultat, un délai ou une nuit de sommeil n\'est pas un exercice', () => {
    const r = rangerDictee('Il s\'est arrêté à 40 secondes. Il a dormi 5 heures. Le TUG est à 12 secondes.');
    expect(r.exercices).toEqual([]);
    expect(r.observations).toContain('arrêté à 40 secondes');
  });

  it('dictée vide ou sans rien de reconnu', () => {
    expect(rangerDictee('  ')).toMatchObject({ exercices: [], observations: '', dureeMinutes: null });
    expect(rangerDictee('Bonjour, tout va bien.').observations).toBe('Bonjour, tout va bien.');
  });
});

describe('corrigerTermes', () => {
  it('rétablit les termes écorchés relevés dans les essais, sans toucher au reste', () => {
    for (const t of ['équilibre Yone-Poddle', 'équilibre Yone Podle', 'équilibre Yoni-Podel', 'équilibre yonipode']) expect(corrigerTermes(t)).toBe('équilibre unipodal');
    for (const t of ['time open go', 'Tend Up and Go', 'Tide Up and Go', 'Tend-Up-And-Go', 'Tend Up & Go']) expect(corrigerTermes(`Le ${t} est passé`)).toBe('Le Timed Up and Go est passé');
    expect(corrigerTermes('une douleur au genou 3, à 3 sur 10')).toBe('une douleur au genou droit (à vérifier), à 3 sur 10');
    const autre = 'Il travaille son équilibre pieds joints et marche tout au long du couloir.';
    expect(corrigerTermes(autre)).toBe(autre);
  });
});
