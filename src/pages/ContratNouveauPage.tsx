import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useDossier, useParticipants } from '../hooks/useParticipants';
import { useContrats } from '../hooks/useContrats';
import { fermerEtCreerNouvelleVersion } from '../hooks/useTarifsContrat';
import { useAgenda } from '../hooks/useAgenda';
import PageWrapper from '../components/layout/PageWrapper';
import { ArrowLeft, Check, Calendar, Hash } from 'lucide-react';
import { toast } from 'sonner';
import { calculerNbSeancesEstime, calculerDateFinParFrequence, trouveChevauchements, CYCLE_SEMAINES } from '../utils/horaires';
import { validerNouveauContrat } from '../utils/contratValidation';
import { getOrganisation, OPTIONS_FREQUENCE, trouverOptionFrequence, type OptionFrequence } from '../lib/anamnese';
import { getTrousRecurrents } from '../lib/analyse-tournee';
import { aujourdhui, ajouterMois, ajouterAns } from '../lib/dates';
import { seancesNouveauContrat, trierJours, versSeancesAgenda, type Horaire, type JourSeance } from '../lib/seancesNouveauContrat';
import { contratsEnContinuite } from '../lib/prolongationContrat';

const JOURS_DISPO_LIST = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;
const FREQUENCE_DEFAUT = OPTIONS_FREQUENCE[1]; // 2 séances/semaine

const HEURE_DEFAUT = '09:00';
const DUREES = [30, 45, 60, 90, 120];

// Jours de séance : clé persistée (contrats.jours_fixe) + libellé affiché.
const JOURS_SEANCE_OPTIONS: { key: JourSeance; label: string; nom: string }[] = [
  { key: 'lun', label: 'Lun', nom: 'Lundi' }, { key: 'mar', label: 'Mar', nom: 'Mardi' }, { key: 'mer', label: 'Mer', nom: 'Mercredi' },
  { key: 'jeu', label: 'Jeu', nom: 'Jeudi' }, { key: 'ven', label: 'Ven', nom: 'Vendredi' }, { key: 'sam', label: 'Sam', nom: 'Samedi' },
  { key: 'dim', label: 'Dim', nom: 'Dimanche' },
];

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

type ModePeriode = 'duree' | 'seances';

export default function ContratNouveauPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { participant, loading: chargementParticipants } = useDossier(id);
  const { participants } = useParticipants();
  const { creerContrat, contrats, contratsCharges } = useContrats();
  // Second contrat dans la continuité d'un autre : deux factures le même mois (retour de Pierre du
  // 20/12/2026). On avertit et on propose de prolonger l'existant ; créer reste possible, sur confirmation.
  const [secondContratConfirme, setSecondContratConfirme] = useState(false);

  const { seances, seancesChargees, bulkCreerSeances } = useAgenda();
  const bilanInitial = participant?.bilans.find(b => b.type === 'initial');

  // Disponibilités : fiche patient (organisation des séances), avec repli sur l'ancien bilan initial.
  const organisation = participant ? getOrganisation(participant, bilanInitial) : null;
  const creneauxParJour: Record<string, { debut: string; fin: string }[]> = organisation?.creneauxParJour ?? {};
  const joursDispoLabels = JOURS_DISPO_LIST.filter(j => (organisation?.joursDisponibles ?? []).includes(j));

  const [mode, setMode] = useState<ModePeriode>('duree');
  const [frequence, setFrequence] = useState<OptionFrequence>(FREQUENCE_DEFAUT);
  const nbSeancesSemaine = frequence.nbSeancesSemaine;
  const periodicite = frequence.periodicite;
  // Taux hebdomadaire effectif — dilué pour un cycle de 2/3 semaines (1 séance
  // toutes les 2 semaines = 0.5/semaine) ; utilisé pour les estimations de
  // durée/nombre de séances, qui raisonnent en taux par semaine.
  const tauxHebdo = nbSeancesSemaine / CYCLE_SEMAINES[periodicite];
  // Heure et durée choisies pour chaque jour. Sans choix : la disponibilité de ce jour-là, sinon 9 h (voir horaireDe).
  const [horairesSaisis, setHorairesSaisis] = useState<Partial<Record<JourSeance, Partial<Horaire>>>>({});
  const [dureeParDefaut, setDureeParDefaut] = useState(45);
  // Séances placées dans l'agenda avec le contrat. Se décoche pour les placer soi-même.
  const [placerSeances, setPlacerSeances] = useState(true);
  const [placerConflits, setPlacerConflits] = useState(false);
  const [enCours, setEnCours] = useState(false);
  // Rien ne se crée avant d'avoir lu l'agenda et les contrats : sur une connexion lente, un second contrat passait
  // sans l'avertissement (deux factures le même mois), et une séance pouvait en recouvrir une autre (22/12/2026).
  const pret = seancesChargees && contratsCharges;
  // Dates par défaut en calendrier pur (20/12/2026) : le début valait la veille entre minuit et
  // 1 h (2 h l'été), et « dans 3 mois » depuis le 30/11 tombait le 02/03 au lieu du 28/02.
  const [dateDebut, setDateDebut] = useState(() => aujourdhui());
  const [dateFin, setDateFin] = useState(() => ajouterMois(aujourdhui(), 3));
  const [dureeIndeterminee, setDureeIndeterminee] = useState(false);
  const [nbSeancesPrescrites, setNbSeancesPrescrites] = useState(12);
  const [notes, setNotes] = useState('');
  // Tarif saisi avec le contrat, valable dès son début (2026-11-19) : un contrat créé sans tarif
  // laissait ses premières séances sans facture (factures d'octobre manquantes).
  const [tarifSeance, setTarifSeance] = useState('');
  const [fraisDeplacement, setFraisDeplacement] = useState('0');
  // Jours de séance — obligatoire, même longueur que nbSeancesSemaine (voir
  // validerNouveauContrat). Persisté sur contrats.jours_fixe : source
  // exclusive du motif hebdomadaire pour le renouvellement automatique
  // (api/_lib/renouvellementContrats.ts), jamais déduit des séances générées.
  const [joursSelectionnes, setJoursSelectionnes] = useState<JourSeance[]>([]);

  function toggleJour(jour: JourSeance) {
    setJoursSelectionnes(prev => prev.includes(jour) ? prev.filter(j => j !== jour) : [...prev, jour]);
  }

  // Préremplit la fréquence et les durées depuis les préférences saisies sur la fiche patient.
  useEffect(() => {
    if (!organisation) return;
    const match = trouverOptionFrequence(organisation.nbSeancesSemaine, organisation.periodicite);
    if (match) setFrequence(match);

    const duree = organisation.dureesSeances?.[0] ?? parseInt(String(organisation.dureeSeance ?? ''), 10);
    if (duree) setDureeParDefaut(duree);
  }, [organisation]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pour "durée indéterminée", générer 1 an de séances par défaut — cohérent
  // avec le cycle de renouvellement automatique (api/cron/rappels.ts, tâche « renouvellement »,
  // MARGE_RENOUVELLEMENT_JOURS) qui prolonge date_fin d'un an à chaque passage.
  const dateFinPourGeneration = (() => {
    if (mode !== 'duree' || !dureeIndeterminee) return dateFin;
    // Même calcul que le renouvellement automatique (calculerNouvelleDateFin).
    return ajouterAns(dateDebut, 1);
  })();

  const nbSeances = mode === 'duree'
    ? (dateDebut && dateFinPourGeneration ? calculerNbSeancesEstime(dateDebut, dateFinPourGeneration, tauxHebdo) : 0)
    : nbSeancesPrescrites;

  const dateFinEffective = mode === 'seances'
    ? calculerDateFinParFrequence(dateDebut, tauxHebdo, nbSeancesPrescrites)
    : dateFinPourGeneration;

  const jours = trierJours(joursSelectionnes);
  function horaireDe(jour: JourSeance): Horaire {
    const creneau = creneauxParJour[JOURS_SEANCE_OPTIONS.find(j => j.key === jour)?.label ?? '']?.[0];
    return { heureDebut: creneau?.debut ?? HEURE_DEFAUT, dureeMinutes: dureeParDefaut, ...horairesSaisis[jour] };
  }
  const changerHoraire = (jour: JourSeance, h: Partial<Horaire>) =>
    setHorairesSaisis(prev => ({ ...prev, [jour]: { ...prev[jour], ...h } }));

  // Ce qui sera réellement placé : les nombres affichés et les séances créées viennent du même calcul.
  const seancesPrevues = placerSeances && dateDebut && dateFinEffective ? seancesNouveauContrat({
    jours, horaires: Object.fromEntries(jours.map(j => [j, horaireDe(j)])),
    dateDebut, dateFin: dateFinEffective, periodicite, aujourdhui: aujourdhui(),
    maximum: mode === 'seances' ? nbSeancesPrescrites : undefined,
  }) : [];
  const conflits = trouveChevauchements(seances, seancesPrevues);
  const datesEnConflit = new Set(conflits.map(c => c.creneau.date));
  const seancesAPlacer = placerConflits ? seancesPrevues : seancesPrevues.filter(s => !datesEnConflit.has(s.date));

  const enContinuite = id ? contratsEnContinuite(contrats, id, dateDebut, dateFinEffective) : [];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!participant) return;
    if (enContinuite.length > 0 && !secondContratConfirme) {
      toast.error('Ce bénéficiaire a déjà un contrat sur cette période : prolongez-le, ou confirmez la création d\'un second contrat.');
      return;
    }
    if (!dateDebut) {
      toast.error('Remplissez tous les champs obligatoires');
      return;
    }

    const erreurValidation = validerNouveauContrat({
      modeDuree: mode,
      dureeIndeterminee,
      dateFin,
      joursFixe: joursSelectionnes,
      nbSeancesSemaine,
    });
    if (erreurValidation) {
      toast.error(erreurValidation);
      return;
    }
    const tarif = parseFloat(tarifSeance.replace(',', '.'));
    const frais = fraisDeplacement.trim() === '' ? 0 : parseFloat(fraisDeplacement.replace(',', '.'));
    if (!Number.isFinite(tarif) || tarif <= 0) {
      toast.error('Indiquez le tarif par séance : sans tarif, les séances ne peuvent pas être facturées');
      return;
    }
    if (!Number.isFinite(frais) || frais < 0) {
      toast.error('Frais de déplacement invalides');
      return;
    }

    setEnCours(true);
    try {
      const horaires = jours.map(horaireDe);
      const contrat = await creerContrat({
        participantId: participant.id,
        dateDebut,
        dateFin: dateFinEffective,
        joursFixe: jours,
        nbSeancesSemaine,
        periodicite,
        // Le contrat ne garde qu'une heure, celle du premier jour ; les autres se lisent dans l'agenda (rythmeContrat.ts).
        heureDebut: horaires[0].heureDebut,
        dureesSeances: horaires.map(h => h.dureeMinutes),
        statut: 'actif',
        notes: notes || undefined,
        dureeIndeterminee: dureeIndeterminee || undefined,
      });

      const tarifEnregistre = await fermerEtCreerNouvelleVersion(contrat.id, null, tarif, frais, dateDebut);
      if (!tarifEnregistre) toast.warning('Contrat créé, mais le tarif n\'a pas été enregistré : ajoutez-le dans l\'onglet Contrats.');
      if (seancesAPlacer.length > 0) {
        try {
          // Les conflits viennent d'être montrés et tranchés à l'écran : pas de second contrôle ici.
          const placees = await bulkCreerSeances(versSeancesAgenda(seancesAPlacer, contrat, participant), { ignorerChevauchements: true });
          toast.success(`Contrat créé, ${pluriel(placees.length, 'séance')} dans l'agenda.`);
        } catch (err) {
          console.error('Contrat créé, séances non placées :', err);
          toast.warning('Contrat créé, mais les séances n\'ont pas pu être placées : ajoutez-les depuis l\'agenda.');
        }
      } else {
        toast.success('Contrat créé.');
      }
      navigate(`/participant/${participant.id}`);
    } catch (err) {
      console.error('Erreur création contrat:', err);
      toast.error('Le contrat n\'a pas pu être créé. Réessayez dans un instant.');
    } finally {
      setEnCours(false);
    }
  }

  // Créneaux libres récurrents dans la zone du nouveau patient (rayon 5 km, repli ville)
  // Calcul léger (quelques centaines de séances) : sans useMemo, que React
  // Compiler refusait de conserver.
  const creneauxSuggeres = getTrousRecurrents(seances, participants, participant?.adresseVille ?? '', participant?.coordonnees);

  if (!participant) {
    return (
      <PageWrapper>
        <div className="text-center py-20 text-gray-400">{chargementParticipants ? 'Chargement…' : 'Participant introuvable'}</div>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper>
      <Link
        to={`/participant/${id}`}
        className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-primary mb-6 transition-colors"
      >
        <ArrowLeft size={15} />
        Retour au profil
      </Link>

      <div className="mb-6">
        <h1 className="font-heading font-bold text-dark text-2xl">Nouveau contrat de suivi</h1>
        <p className="text-gray-500 text-sm mt-1">{participant.prenom} {participant.nom}</p>
      </div>

      <div className="max-w-xl">
        {/* Disponibilités du bénéficiaire, si elles sont connues : un repère pour choisir les jours. L'encadré orange
            qui les exigeait est retiré (22/12/2026) : il renvoyait au planificateur de tournée, qui n'existe plus. */}
        {joursDispoLabels.length > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-2xl px-5 py-4 mb-6">
            <div className="text-xs font-semibold text-blue-700 uppercase tracking-wide mb-1">
              Disponibilités du bénéficiaire
            </div>
            <div className="text-sm text-blue-800">
              Ce bénéficiaire est disponible :{' '}
              {joursDispoLabels.map(j =>
                (creneauxParJour[j]?.length ?? 0) > 0
                  ? `${j.toLowerCase()} ${creneauxParJour[j].map(c => `${c.debut}-${c.fin}`).join(', ')}`
                  : j.toLowerCase()
              ).join(', ')}
            </div>
            {organisation?.contraintes && (
              <div className="text-xs text-blue-600 mt-1 italic">"{organisation.contraintes}"</div>
            )}
          </div>
        )}

        {/* Suggestion de créneaux — uniquement si des trous récurrents existent dans la même ville */}
        {creneauxSuggeres.length > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-2xl px-5 py-4 mb-6">
            <div className="text-xs font-semibold text-blue-700 uppercase tracking-wide mb-1.5">
              💡 Créneaux disponibles dans votre planning
            </div>
            <p className="text-sm text-blue-800 mb-2">
              Ce bénéficiaire habite <span className="font-semibold">{participant.adresseVille}</span>. Dans votre planning actuel, vous avez des trous récurrents dans cette zone :
            </p>
            <ul className="space-y-0.5">
              {creneauxSuggeres.map((c, i) => (
                <li key={i} className="text-sm text-blue-700">
                  · <span className="font-medium">{c.nomJour} {c.heureDebut}–{c.heureFin}</span>
                  <span className="text-blue-500"> ({c.dureeMinutes} min libres)</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-blue-500 mt-2">Ces créneaux pourraient correspondre aux disponibilités du bénéficiaire.</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 space-y-6">

          {/* Mode durée vs nombre de séances */}
          <div>
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
              Définir la durée par
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('duree')}
                className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border-2 text-sm font-semibold transition-colors"
                style={{
                  borderColor: mode === 'duree' ? '#1A5F9E' : '#E2EEF9',
                  background: mode === 'duree' ? '#E6F1FB' : 'white',
                  color: mode === 'duree' ? '#1A5F9E' : '#4A6080',
                }}
              >
                <Calendar size={15} />
                Date de fin
              </button>
              <button
                type="button"
                onClick={() => setMode('seances')}
                className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border-2 text-sm font-semibold transition-colors"
                style={{
                  borderColor: mode === 'seances' ? '#1A5F9E' : '#E2EEF9',
                  background: mode === 'seances' ? '#E6F1FB' : 'white',
                  color: mode === 'seances' ? '#1A5F9E' : '#4A6080',
                }}
              >
                <Hash size={15} />
                Nombre de séances
              </button>
            </div>
          </div>

          {/* Période */}
          <div>
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Période</div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-gray-500 mb-1.5">Date de début *</label>
                <input
                  type="date"
                  value={dateDebut}
                  onChange={e => setDateDebut(e.target.value)}
                  required
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary"
                />
              </div>

              {mode === 'seances' && (
                <div>
                  <label className="block text-xs text-gray-500 mb-1.5">
                    Séances prescrites *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={nbSeancesPrescrites}
                    onChange={e => setNbSeancesPrescrites(Math.max(1, Number(e.target.value)))}
                    required
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary"
                  />
                  <div className="text-xs text-gray-400 mt-1">
                    Fin : {dateFinEffective
                      ? new Date(dateFinEffective + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
                      : '—'}
                  </div>
                </div>
              )}
            </div>

            {mode === 'duree' && nbSeances > 0 && (
              <div className="mt-2 text-xs text-primary font-medium">
                → {nbSeances} séances sur cette période
              </div>
            )}
          </div>

          {/* Durée du suivi — deux choix mutuellement exclusifs (jamais une
              case à cocher à côté d'un champ toujours visible) : aucun état
              ambigu n'est représentable. */}
          {mode === 'duree' && (
            <div>
              <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Durée du suivi *</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDureeIndeterminee(true)}
                  className="text-left px-4 py-2.5 rounded-xl border-2 transition-colors"
                  style={{
                    borderColor: dureeIndeterminee ? '#1A5F9E' : '#E2EEF9',
                    background: dureeIndeterminee ? '#E6F1FB' : 'white',
                  }}
                >
                  <div className="text-sm font-semibold" style={{ color: dureeIndeterminee ? '#1A5F9E' : '#374151' }}>
                    Sans date de fin
                  </div>
                  <div className="text-xs text-gray-400 mt-0.5">
                    Les séances continuent tant que le suivi n'est pas arrêté
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setDureeIndeterminee(false)}
                  className="text-left px-4 py-2.5 rounded-xl border-2 transition-colors"
                  style={{
                    borderColor: !dureeIndeterminee ? '#1A5F9E' : '#E2EEF9',
                    background: !dureeIndeterminee ? '#E6F1FB' : 'white',
                  }}
                >
                  <div className="text-sm font-semibold" style={{ color: !dureeIndeterminee ? '#1A5F9E' : '#374151' }}>
                    Jusqu'à une date précise
                  </div>
                  <div className="text-xs text-gray-400 mt-0.5">
                    Les séances s'arrêtent à la date choisie
                  </div>
                </button>
              </div>

              {dureeIndeterminee ? (
                <div className="text-xs text-gray-400 mt-2">
                  1 an de séances générées initialement — renouvelé automatiquement ensuite
                </div>
              ) : (
                <input
                  type="date"
                  value={dateFin}
                  onChange={e => setDateFin(e.target.value)}
                  required
                  className="mt-2 w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary"
                />
              )}
            </div>
          )}

          {/* Fréquence */}
          <div>
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
              Fréquence *
            </div>
            <div className="grid grid-cols-2 gap-2">
              {OPTIONS_FREQUENCE.map(opt => {
                const selected = frequence.key === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setFrequence(opt)}
                    className="px-4 py-2.5 rounded-xl text-sm font-semibold border-2 transition-colors text-left"
                    style={{
                      borderColor: selected ? '#2BBFBF' : '#D1D5DB',
                      background: selected ? '#2BBFBF' : 'white',
                      color: selected ? 'white' : '#374151',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Jours de séance — obligatoire, même longueur que la fréquence
              choisie (voir validerNouveauContrat). Persisté sur
              contrats.jours_fixe : seule source du motif hebdomadaire pour
              le renouvellement automatique (api/_lib/renouvellementContrats.ts). */}
          <div>
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
              Jours de séance *
            </div>
            <div className="flex flex-wrap gap-2">
              {JOURS_SEANCE_OPTIONS.map(j => {
                const selected = joursSelectionnes.includes(j.key);
                return (
                  <button
                    key={j.key}
                    type="button"
                    onClick={() => toggleJour(j.key)}
                    className="px-3.5 py-2 rounded-xl text-sm font-semibold border-2 transition-colors"
                    style={{
                      borderColor: selected ? '#2BBFBF' : '#D1D5DB',
                      background: selected ? '#2BBFBF' : 'white',
                      color: selected ? 'white' : '#374151',
                    }}
                  >
                    {j.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs mt-2" style={{ color: joursSelectionnes.length === nbSeancesSemaine ? '#9CA3AF' : '#B45309' }}>
              {joursSelectionnes.length} / {nbSeancesSemaine} jour{nbSeancesSemaine > 1 ? 's' : ''} sélectionné{joursSelectionnes.length > 1 ? 's' : ''}
              {joursSelectionnes.length !== nbSeancesSemaine && ` — sélectionnez exactement ${nbSeancesSemaine} jour${nbSeancesSemaine > 1 ? 's' : ''} (fréquence choisie)`}
            </p>
          </div>

          {/* Horaire de chaque jour : une séance peut être plus longue, ou à une autre heure, qu'une autre */}
          <div>
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Horaires</div>
            {jours.length === 0 ? (
              <p className="text-sm text-gray-500">Choisissez les jours ci-dessus pour régler l'heure de chacun.</p>
            ) : (
              <div className="space-y-2">
                {jours.map(jour => {
                  const h = horaireDe(jour);
                  const nom = JOURS_SEANCE_OPTIONS.find(j => j.key === jour)?.nom ?? jour;
                  return (
                    <div key={jour} className="grid grid-cols-[4.75rem_1fr_6.25rem] items-center gap-2">
                      <span className="text-sm font-semibold text-dark">{nom}</span>
                      <input type="time" required aria-label={`Heure du ${nom.toLowerCase()}`} value={h.heureDebut}
                        onChange={e => changerHoraire(jour, { heureDebut: e.target.value })}
                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-primary" />
                      <select aria-label={`Durée du ${nom.toLowerCase()}`} value={h.dureeMinutes}
                        onChange={e => changerHoraire(jour, { dureeMinutes: Number(e.target.value) })}
                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-primary">
                        {[...new Set([...DUREES, h.dureeMinutes])].sort((a, b) => a - b).map(d => <option key={d} value={d}>{d} min</option>)}
                      </select>
                    </div>
                  );
                })}
              </div>
            )}
            <label className="flex items-start gap-2.5 cursor-pointer mt-4">
              <input type="checkbox" checked={placerSeances} onChange={e => setPlacerSeances(e.target.checked)} className="w-4 h-4 mt-0.5 accent-primary" />
              <span className="text-sm text-gray-700">
                Placer les séances dans l'agenda
                <span className="block text-xs text-gray-500 mt-0.5">Chacune se déplace ou s'annule ensuite, comme d'habitude.</span>
              </span>
            </label>
          </div>

          {/* Tarif */}
          <div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs text-gray-500 mb-1.5">Tarif par séance (€) *</span>
                <input type="number" min={0} step="0.01" inputMode="decimal" required
                  data-testid="contrat-tarif-seance"
                  value={tarifSeance} onChange={e => setTarifSeance(e.target.value)} placeholder="45"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary" />
              </label>
              <label className="block">
                <span className="block text-xs text-gray-500 mb-1.5">Frais de déplacement (€)</span>
                <input type="number" min={0} step="0.01" inputMode="decimal"
                  data-testid="contrat-frais-deplacement"
                  value={fraisDeplacement} onChange={e => setFraisDeplacement(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary" />
              </label>
            </div>
            <p className="text-xs text-gray-400 mt-1.5">Appliqué dès le début du contrat. Modifiable ensuite dans l'onglet Contrats.</p>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs text-gray-500 mb-1.5">Notes (optionnel)</label>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={2}
              placeholder="Ex : 24 séances prescrites par le Dr Martin (2×/semaine)…"
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary resize-none"
            />
          </div>

          {/* Récapitulatif */}
          <div className="bg-primary/5 border border-primary/10 rounded-xl p-4 space-y-1 text-sm">
            <div className="font-semibold text-dark mb-2">Récapitulatif</div>
            <div className="text-gray-700">
              📅 <strong>{frequence.label}</strong>
              {placerSeances && jours.length === nbSeancesSemaine
                ? ` — ${pluriel(seancesAPlacer.length, 'séance')} dans l'agenda`
                : nbSeances > 0 && ` — environ ${nbSeances} séances sur la période`}
            </div>
            <div className="text-gray-600">
              📆 {mode === 'duree' && dureeIndeterminee
                ? `Depuis le ${new Date(dateDebut + 'T12:00').toLocaleDateString('fr-FR')} · sans date de fin`
                : `Du ${new Date(dateDebut + 'T12:00').toLocaleDateString('fr-FR')} au ${new Date(dateFinEffective + 'T12:00').toLocaleDateString('fr-FR')}`}
            </div>
            <div className="text-gray-600">
              🗓 {jours.length > 0
                ? jours.map(j => { const h = horaireDe(j); return `${JOURS_SEANCE_OPTIONS.find(o => o.key === j)?.nom.toLowerCase()} ${h.heureDebut} (${h.dureeMinutes} min)`; }).join(', ')
                : 'Aucun jour choisi'}
            </div>
          </div>

          {enContinuite.length > 0 && (
            <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 space-y-2 text-sm">
              <p className="text-dark">
                {participant?.prenom ?? 'Ce bénéficiaire'} a déjà un contrat jusqu'au{' '}
                <strong>{new Date(enContinuite[0].dateFin + 'T12:00').toLocaleDateString('fr-FR')}</strong>.
                Un second contrat sur le même mois donne <strong>deux factures</strong> pour ce mois.
              </p>
              <p className="text-gray-600 text-xs">
                Pour continuer le suivi (nouvelle durée, nouveau tarif, autre fréquence), prolongez plutôt le contrat existant : bouton « Prolonger » dans l'onglet Contrats.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Link to={`/participant/${id}?onglet=contrats`} className="text-xs font-semibold text-primary hover:underline">
                  Prolonger le contrat existant
                </Link>
                <label className="flex items-center gap-2 text-xs text-gray-700">
                  <input type="checkbox" checked={secondContratConfirme} onChange={e => setSecondContratConfirme(e.target.checked)} />
                  Créer quand même un second contrat
                </label>
              </div>
            </div>
          )}

          {conflits.length > 0 && (
            <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 space-y-2 text-sm">
              <p className="text-dark">
                <strong>{pluriel(conflits.length, 'séance')}</strong> {conflits.length > 1 ? 'tombent' : 'tombe'} en même temps qu'un autre rendez-vous
                (la première : {new Date(conflits[0].creneau.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} à {conflits[0].existante.heureDebut.slice(0, 5)}).
                {placerConflits ? ' Vous les placez quand même.' : ` ${conflits.length > 1 ? 'Elles ne seront pas placées' : 'Elle ne sera pas placée'}.`}
              </p>
              <label className="flex items-center gap-2 text-xs text-gray-700">
                <input type="checkbox" checked={placerConflits} onChange={e => setPlacerConflits(e.target.checked)} />
                Les placer quand même
              </label>
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="submit"
              disabled={enCours || !pret}
              className="flex-1 flex items-center justify-center gap-2 bg-primary text-white rounded-xl py-3 font-semibold text-sm hover:bg-dark transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Check size={16} />
              {enCours ? 'Création…' : !pret ? 'Lecture de votre agenda…' : placerSeances ? 'Créer le contrat et placer les séances' : 'Créer le contrat'}
            </button>
            <Link
              to={`/participant/${id}`}
              className="px-5 border border-gray-200 rounded-xl text-gray-600 hover:bg-gray-50 transition-colors text-sm flex items-center"
            >
              Annuler
            </Link>
          </div>
        </form>
      </div>
    </PageWrapper>
  );
}
