import { useStructuresPayeuses } from '../../hooks/useStructuresPayeuses';
import type { usePayeurNouveauContrat } from '../../hooks/usePayeurNouveauContrat';
import { MODES_PAIEMENT, lirePayeur, modePaiement, resumePayeur } from '../../lib/payeurContrat';

/** « Qui paie les séances ? » dans le formulaire de contrat. Les cas rares (proche, CESU) restent dans l'onglet Contrats. */
export default function ChoixPayeurNouveauContrat({ payeur, structureRattachee }: {
  payeur: ReturnType<typeof usePayeurNouveauContrat>;
  structureRattachee?: string;
}) {
  const { choix, precedent, manque, choisir } = payeur;
  const { structures } = useStructuresPayeuses();
  const mode = choix && modePaiement(choix);
  const modePrecedent = precedent && modePaiement(precedent);
  // Proche, CESU, relevé, autre logiciel : repris du contrat précédent, sans les ressaisir.
  const reprise = precedent && modePrecedent !== 'beneficiaire' && modePrecedent !== 'structure' ? precedent : null;
  const structureParDefaut = structures?.find(s => s.id === structureRattachee)?.id ?? (structures?.length === 1 ? structures[0].id : '');

  const options = [
    ...(reprise ? [{
      cle: 'reprise', titre: 'Comme le contrat précédent', actif: mode === modePrecedent, choisir: () => choisir(reprise),
      detail: modePrecedent === 'proche' ? resumePayeur(reprise) : MODES_PAIEMENT.find(m => m.valeur === modePrecedent)?.titre ?? '',
    }] : []),
    { cle: 'beneficiaire', titre: 'Le bénéficiaire', detail: 'La facture est à son nom', actif: mode === 'beneficiaire', choisir: () => choisir(lirePayeur(null)) },
    ...(structures?.length ? [{
      cle: 'structure', titre: 'Une structure', detail: 'La facture lui est adressée', actif: mode === 'structure',
      choisir: () => choisir({ ...lirePayeur(null), type: 'structure', structureId: structureParDefaut }),
    }] : []),
  ];

  return (
    <div data-testid="payeur-nouveau-contrat">
      <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Qui paie les séances ? *</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="group" aria-label="Qui paie les séances">
        {options.map(o => (
          <button key={o.cle} type="button" aria-pressed={o.actif} onClick={o.choisir} data-testid={`nouveau-payeur-${o.cle}`}
            className="text-left px-4 py-2.5 rounded-xl border-2 transition-colors"
            style={{ borderColor: o.actif ? '#1A5F9E' : '#E2EEF9', background: o.actif ? '#E6F1FB' : 'white' }}>
            <div className="text-sm font-semibold" style={{ color: o.actif ? '#1A5F9E' : '#374151' }}>{o.titre}</div>
            <div className="text-xs text-gray-500 mt-0.5 break-words">{o.detail}</div>
          </button>
        ))}
      </div>
      {mode === 'structure' && choix && structures && (
        <select aria-label="Structure qui paie" value={choix.structureId} onChange={e => choisir({ ...choix, structureId: e.target.value })}
          className="mt-2 w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm bg-white focus:outline-none focus:border-primary">
          <option value="">Choisissez la structure</option>
          {structures.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
        </select>
      )}
      {manque && <p role="alert" className="text-sm text-red mt-2">Répondez à cette question : elle décide à qui part la facture.</p>}
      <p className="text-xs text-gray-500 mt-2">Un proche, un CESU ou un autre logiciel ? Vous le choisirez dans l’onglet Contrats, une fois le contrat créé.</p>
    </div>
  );
}
