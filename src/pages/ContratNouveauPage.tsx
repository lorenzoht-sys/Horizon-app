import { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useDossier, useParticipants } from '../hooks/useParticipants';
import { useContrats } from '../hooks/useContrats';
import { fermerEtCreerNouvelleVersion } from '../hooks/useTarifsContrat';
import { useAgenda } from '../hooks/useAgenda';
import PageWrapper from '../components/layout/PageWrapper';
import { ArrowLeft, Check } from 'lucide-react';
import { toast } from 'sonner';
import { calculerNbSeancesEstime, calculerDateFinParFrequence, CYCLE_SEMAINES } from '../utils/horaires';
import { usePlacement } from '../hooks/usePlacement';
import { heuresParJour } from '../lib/rythmeContrat';
import AvertissementsPlacement from '../components/contrat/AvertissementsPlacement';
import ChoixRythme, { type JoursVariables } from '../components/contrat/ChoixRythme';
import { frequenceContrat } from '../lib/frequenceContrat';
import ChoixPayeurNouveauContrat from '../components/contrat/ChoixPayeurNouveauContrat';
import { usePayeurNouveauContrat } from '../hooks/usePayeurNouveauContrat';
import type { PeriodiciteContrat } from '../types';
import { validerNouveauContrat } from '../utils/contratValidation';
import { getOrganisation, trouverOptionFrequence } from '../lib/anamnese';
import { getTrousRecurrents } from '../lib/analyse-tournee';
import { aujourdhui, ajouterMois, ajouterAns } from '../lib/dates';
import { JOURS_SEANCE, seancesNouveauContrat, trierJours, versSeancesAgenda, type Horaire, type JourSeance } from '../lib/seancesNouveauContrat';
import { contratAPoursuivre, contratsEnContinuite, lienPoursuivreContrat } from '../lib/prolongationContrat';

const JOURS_DISPO_LIST = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;

const HEURE_DEFAUT = '09:00';

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

type ModePeriode = 'duree' | 'seances';

export default function ContratNouveauPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { participant, loading: chargementParticipants } = useDossier(id);
  const { participants } = useParticipants();
  const { creerContrat, contrats, contratsCharges } = useContrats();
  // Le bénéficiaire a déjà un contrat : la question se pose AVANT le formulaire. L'avertissement était tout en bas,
  // une fois tout rempli, et Pierre recréait un contrat au lieu de prolonger (20/12 et 23/12/2026).
  const [autreContrat, setAutreContrat] = useState(false);
  const existant = id && contratsCharges ? contratAPoursuivre(contrats, id) : undefined;

  // Qui paie (31/12/2026) : un nouveau contrat repartait toujours avec le bénéficiaire, même si une structure payait le précédent.
  const [params] = useSearchParams();
  const payeur = usePayeurNouveauContrat({ precedentId: existant?.id, structureDemandee: params.get('structure') ?? undefined, structureRattachee: participant?.structureId, pret: contratsCharges && Boolean(participant) });

  const { seances, seancesChargees, bulkCreerSeances } = useAgenda();
  const bilanInitial = participant?.bilans.find(b => b.type === 'initial');

  // Disponibilités : fiche patient (organisation des séances), avec repli sur l'ancien bilan initial.
  const organisation = participant ? getOrganisation(participant, bilanInitial) : null;
  const creneauxParJour: Record<string, { debut: string; fin: string }[]> = organisation?.creneauxParJour ?? {};
  const joursDispoLabels = JOURS_DISPO_LIST.filter(j => (organisation?.joursDisponibles ?? []).includes(j));

  const [mode, setMode] = useState<ModePeriode>('duree');
  const [periodicite, setPeriodicite] = useState<PeriodiciteContrat>('semaine');
  // Jours de séance, obligatoires. Persistés sur contrats.jours_fixe : repli du renouvellement automatique
  // (api/_lib/renouvellementContrats.ts) quand l'agenda ne dit rien de net.
  const [joursSelectionnes, setJoursSelectionnes] = useState<JourSeance[]>([]);
  const [variables, setVariables] = useState<JoursVariables>({ actif: false, nb: 1, duree: 45 });
  const souhait = organisation ? trouverOptionFrequence(organisation.nbSeancesSemaine, organisation.periodicite) : undefined;
  // Avant le choix des jours, l'estimation s'appuie sur le souhait noté sur la fiche.
  const nbSeancesSemaine = variables.actif ? (periodicite === 'semaine' ? variables.nb : 1) : joursSelectionnes.length || souhait?.nbSeancesSemaine || 1;
  // Taux hebdomadaire effectif — dilué pour un cycle de 2/3 semaines (1 séance
  // toutes les 2 semaines = 0.5/semaine) ; utilisé pour les estimations de
  // durée/nombre de séances, qui raisonnent en taux par semaine.
  const tauxHebdo = nbSeancesSemaine / CYCLE_SEMAINES[periodicite];
  // Heure et durée choisies pour chaque jour. Sans choix : la disponibilité de ce jour-là, sinon 9 h (voir horaireDe).
  const [horairesSaisis, setHorairesSaisis] = useState<Partial<Record<JourSeance, Partial<Horaire>>>>({});
  const [dureeParDefaut, setDureeParDefaut] = useState(45);
  // Séances placées dans l'agenda avec le contrat. Se décoche pour les placer soi-même.
  const [placerSeances, setPlacerSeances] = useState(true);
  const [enCours, setEnCours] = useState(false);
  const [contratId] = useState(() => uuidv4());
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
  // Préremplit le retour et les durées depuis les préférences saisies sur la fiche patient.
  useEffect(() => {
    if (!organisation) return;
    if (organisation.periodicite) setPeriodicite(organisation.periodicite);

    const duree = organisation.dureesSeances?.[0] ?? parseInt(String(organisation.dureeSeance ?? ''), 10);
    if (duree) { setDureeParDefaut(duree); setVariables(v => ({ ...v, duree })); }
    if (organisation.nbSeancesSemaine) setVariables(v => ({ ...v, nb: Math.min(4, organisation.nbSeancesSemaine ?? 1) }));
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

  const jours = variables.actif ? [] : trierJours(joursSelectionnes);
  function horaireDe(jour: JourSeance): Horaire {
    const creneau = creneauxParJour[JOURS_SEANCE.find(j => j.key === jour)?.label ?? '']?.[0];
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
  const placement = usePlacement(seancesPrevues, seances);
  const seancesAPlacer = placement.retenues;

  const enContinuite = id ? contratsEnContinuite(contrats, id, dateDebut, dateFinEffective) : [];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!participant) return;
    if (!dateDebut) {
      toast.error('Remplissez tous les champs obligatoires');
      return;
    }

    const erreurValidation = validerNouveauContrat({
      modeDuree: mode,
      dureeIndeterminee,
      dateFin,
      joursFixe: jours,
      joursVariables: variables.actif,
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

    if (!payeur.choix || (payeur.choix.type === 'structure' && payeur.choix.reglement === 'facture' && !payeur.choix.structureId)) {
      payeur.signalerManque();
      toast.error('Indiquez qui paie les séances');
      return;
    }

    setEnCours(true);
    try {
      const horaires = jours.map(horaireDe);
      const contrat = await creerContrat({
        id: contratId,
        participantId: participant.id,
        dateDebut,
        dateFin: dateFinEffective,
        joursFixe: jours,
        nbSeancesSemaine,
        periodicite,
        heureDebut: horaires[0]?.heureDebut ?? '',
        heuresSeances: heuresParJour(horaires.map(h => h.heureDebut)),
        dureesSeances: variables.actif ? Array<number>(nbSeancesSemaine).fill(variables.duree) : horaires.map(h => h.dureeMinutes),
        statut: 'actif',
        notes: notes || undefined,
        dureeIndeterminee: dureeIndeterminee || undefined,
      });

      if (!(await payeur.enregistrer(contrat.id))) toast.warning('Contrat créé, mais le payeur n\'a pas été enregistré : choisissez-le dans l\'onglet Contrats.');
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

  // Rien avant d'avoir lu les contrats : le formulaire apparaissait, puis laissait place à la question.
  if (!contratsCharges) return <PageWrapper><div className="text-center py-20 text-gray-500">Chargement…</div></PageWrapper>;

  if (existant && !autreContrat) {
    const jour = (d: string) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    const enPause = existant.statut === 'suspendu';
    return (
      <PageWrapper>
        <Link to={`/participant/${id}`} className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-primary mb-6 transition-colors">
          <ArrowLeft size={15} />
          Retour au profil
        </Link>
        <h1 className="font-heading font-bold text-dark text-2xl">{participant.prenom} a déjà un contrat</h1>
        <p className="text-gray-600 text-sm mt-1 mb-6">
          {enPause ? 'Il est en pause.'
            : existant.statut === 'termine' ? `Il s’est terminé le ${jour(existant.dateFin)}.`
            : existant.statut === 'a_venir' ? `Il commence le ${jour(existant.dateDebut)}.`
            : existant.dureeIndeterminee ? 'Il est en cours, sans date de fin.' : `Il est en cours, jusqu’au ${jour(existant.dateFin)}.`}
        </p>
        <div className="max-w-xl flex flex-col gap-3">
          <Link to={lienPoursuivreContrat(existant)} className="block rounded-2xl border-2 border-primary bg-white p-5 hover:bg-primary/5 transition-colors">
            <span className="block font-semibold text-dark">{enPause ? 'Reprendre ce contrat' : 'Continuer ce contrat'}</span>
            <span className="block text-sm text-gray-600 mt-1">{enPause
              ? 'Les séances reviennent dans l’agenda à la date de votre choix.'
              : 'Changez sa date de fin ou son tarif. Les séances s’ajoutent à l’agenda au même rythme, avec une seule facture par mois.'}</span>
          </Link>
          {existant.statut === 'actif' && existant.dateFin > aujourdhui() && (
            <Link to={`${lienPoursuivreContrat(existant)}&jours=1`} className="block rounded-2xl border border-gray-200 bg-white p-5 hover:bg-gray-50 transition-colors">
              <span className="block font-semibold text-dark">Changer les jours ou les heures</span>
              <span className="block text-sm text-gray-600 mt-1">À partir d’une date. Le contrat et les séances déjà faites ne bougent pas.</span>
            </Link>
          )}
          <button type="button" onClick={() => setAutreContrat(true)} className="text-left rounded-2xl border border-gray-200 bg-white p-5 hover:bg-gray-50 transition-colors">
            <span className="block font-semibold text-dark">Créer un autre contrat</span>
            <span className="block text-sm text-gray-600 mt-1">{existant.statut === 'termine'
              ? 'Pour repartir sur un nouveau cadre : durée, jours et tarif sont à ressaisir.'
              : 'Pour une prestation différente. Il aura sa propre facture chaque mois, en plus de celle du premier.'}</span>
          </button>
        </div>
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
              Créneaux libres près de chez cette personne
            </div>
            <p className="text-sm text-blue-800 mb-2">
              Vous intervenez déjà vers <span className="font-semibold">{participant.adresseVille}</span>, et vous êtes libre chaque semaine :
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

          {/* Jusqu'au 22/12/2026, la durée se demandait deux fois (« Définir la durée par », puis « Durée du
              suivi ») : une seule question, trois réponses. */}
          <div>
            <label htmlFor="contrat-date-debut" className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Date de début *</label>
            <input
              id="contrat-date-debut"
              type="date"
              value={dateDebut}
              onChange={e => setDateDebut(e.target.value)}
              required
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Le suivi s’arrête *</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="group" aria-label="Fin du suivi">
              {([
                { cle: 'date', titre: 'À une date', detail: 'Par exemple dans 3 mois', actif: mode === 'duree' && !dureeIndeterminee, choisir: () => { setMode('duree'); setDureeIndeterminee(false); } },
                { cle: 'nombre', titre: 'Après un nombre de séances', detail: 'Selon la prescription', actif: mode === 'seances', choisir: () => { setMode('seances'); setDureeIndeterminee(false); } },
                { cle: 'jamais', titre: 'Sans date de fin', detail: 'Tant que vous ne l’arrêtez pas', actif: mode === 'duree' && dureeIndeterminee, choisir: () => { setMode('duree'); setDureeIndeterminee(true); } },
              ]).map(o => (
                <button
                  key={o.cle}
                  type="button"
                  aria-pressed={o.actif}
                  onClick={o.choisir}
                  className="text-left px-4 py-2.5 rounded-xl border-2 transition-colors"
                  style={{ borderColor: o.actif ? '#1A5F9E' : '#E2EEF9', background: o.actif ? '#E6F1FB' : 'white' }}
                >
                  <div className="text-sm font-semibold" style={{ color: o.actif ? '#1A5F9E' : '#374151' }}>{o.titre}</div>
                  <div className="text-xs text-gray-500 mt-0.5">{o.detail}</div>
                </button>
              ))}
            </div>

            {mode === 'duree' && !dureeIndeterminee && (
              <input
                type="date"
                aria-label="Date de fin"
                value={dateFin}
                onChange={e => setDateFin(e.target.value)}
                required
                className="mt-2 w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary"
              />
            )}
            {mode === 'seances' && (
              <input
                type="number"
                aria-label="Nombre de séances prescrites"
                min={1}
                max={500}
                value={nbSeancesPrescrites}
                onChange={e => setNbSeancesPrescrites(Math.max(1, Number(e.target.value)))}
                required
                className="mt-2 w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary"
              />
            )}
            <div className="mt-2 text-xs text-gray-500">
              {mode === 'seances'
                ? `Fin prévue : ${dateFinEffective ? new Date(dateFinEffective + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}`
                : dureeIndeterminee
                  ? variables.actif ? 'Le contrat se prolonge tout seul.' : 'Un an de séances est placé d’abord, puis prolongé automatiquement.'
                  : nbSeances > 0 ? `Environ ${nbSeances} séance${nbSeances > 1 ? 's' : ''} sur cette période.` : null}
            </div>
          </div>

          <div>
            {souhait && <p className="text-sm text-gray-600 mb-3">Souhait noté sur la fiche : <strong>{souhait.label}</strong>.</p>}
            <ChoixRythme periodicite={periodicite} jours={jours} horaireDe={horaireDe} variables={variables} onVariables={setVariables}
              onPeriodicite={setPeriodicite} onJours={setJoursSelectionnes} onHoraire={changerHoraire} />
            {!variables.actif && <label className="flex items-start gap-2.5 cursor-pointer mt-4">
              <input type="checkbox" checked={placerSeances} onChange={e => setPlacerSeances(e.target.checked)} className="w-4 h-4 mt-0.5 accent-primary" />
              <span className="text-sm text-gray-700">
                Placer les séances dans l'agenda
                <span className="block text-xs text-gray-500 mt-0.5">Chacune se déplace ou s'annule ensuite, comme d'habitude.</span>
              </span>
            </label>}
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

          <ChoixPayeurNouveauContrat payeur={payeur} structureRattachee={participant.structureId} />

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
              📅 <strong>{frequenceContrat({ nbSeancesSemaine, periodicite })}</strong>
              {placerSeances && jours.length > 0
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
                ? jours.map(j => { const h = horaireDe(j); return `${JOURS_SEANCE.find(o => o.key === j)?.nom.toLowerCase()} ${h.heureDebut} (${h.dureeMinutes} min)`; }).join(', ')
                : variables.actif ? `Jours variables (${variables.duree} min), séances à placer dans l’agenda` : 'Aucun jour choisi'}
            </div>
          </div>

          {enContinuite.length > 0 && (
            <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 space-y-2 text-sm">
              <p className="text-dark">
                {participant?.prenom ?? 'Ce bénéficiaire'} a déjà un contrat jusqu'au{' '}
                <strong>{new Date(enContinuite[0].dateFin + 'T12:00').toLocaleDateString('fr-FR')}</strong>.
                Un second contrat sur le même mois donne <strong>deux factures</strong> pour ce mois.
              </p>
            </div>
          )}

          <AvertissementsPlacement placement={placement} />

          <div className="flex gap-3 pt-2">
            <button
              type="submit"
              disabled={enCours || !pret}
              className="flex-1 flex items-center justify-center gap-2 bg-primary text-white rounded-xl py-3 font-semibold text-sm hover:bg-dark transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Check size={16} />
              {enCours ? 'Création…' : !pret ? 'Lecture de votre agenda…' : placerSeances && !variables.actif ? 'Créer le contrat et placer les séances' : 'Créer le contrat'}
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
