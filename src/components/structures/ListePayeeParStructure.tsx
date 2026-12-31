import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { useContratsDeStructure } from '../../hooks/useContratsDeStructure';

/** Étapes 2 et 3 : pour qui la structure paie, puis où trouver ses factures. */
export default function ListePayeeParStructure({ structureId, rattaches, nomDe }: {
  structureId: string;
  rattaches: string[];
  nomDe: (participantId: string) => string;
}) {
  const { lignes, erreur, fairePayer } = useContratsDeStructure(structureId, rattaches);
  const [enCours, setEnCours] = useState<string | null>(null);
  if (erreur) return <p role="alert" className="mt-4 text-sm text-red">Les contrats n’ont pas pu être chargés. Rechargez la page.</p>;
  if (!lignes) return null;
  const nbPayes = lignes.filter(l => l.etat === 'payee').length;

  async function choisir(contratId: string, nom: string) {
    setEnCours(contratId);
    const e = await fairePayer(contratId);
    setEnCours(null);
    if (e) toast.error(e); else toast.success(`Les factures de ${nom} seront adressées à la structure`);
  }

  const lien = 'inline-flex items-center min-h-9 text-xs font-semibold text-primary underline';
  return (
    <div className="mt-4 pt-4 border-t border-gray-100" data-testid="payes-par-structure">
      <div className="text-xs font-semibold text-gray-600">2. Pour qui elle paie</div>
      {lignes.length === 0 ? (
        <p className="text-sm text-gray-600 mt-1">Aucun bénéficiaire rattaché. Ouvrez la fiche d’un bénéficiaire, onglet Contrats, puis « Changer qui paie ».</p>
      ) : (
        <ul className="m-0 p-0 list-none divide-y divide-gray-100">
          {lignes.map(l => {
            const nom = nomDe(l.participantId);
            return (
              <li key={l.contratId ?? l.participantId} className="py-2.5" data-testid="ligne-payee-par-structure">
                <div className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-dark break-words">{nom}</div>
                    <div className="text-xs text-gray-500">{l.detail}</div>
                  </div>
                  {l.etat === 'payee' && <CheckCircle2 size={18} className="text-primary shrink-0 mt-0.5" aria-label="Payé par la structure" />}
                </div>
                {l.etat === 'a_choisir' && l.contratId ? (
                  <button type="button" disabled={enCours !== null} onClick={() => void choisir(l.contratId!, nom)} data-testid="structure-paie"
                    className="mt-1.5 w-full min-h-10 px-3 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-dark disabled:opacity-50">
                    {enCours === l.contratId ? 'Enregistrement…' : 'Cette structure paie ses séances'}
                  </button>
                ) : l.etat === 'sans_contrat' ? (
                  <Link to={`/participant/${l.participantId}/contrat/nouveau?structure=${structureId}`} className={lien}>Créer son contrat</Link>
                ) : (
                  <Link to={`/participant/${l.participantId}?onglet=contrats`} className={lien}>Changer dans son contrat</Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {nbPayes > 0 && (
        <div className="mt-2 pt-4 border-t border-gray-100">
          <div className="text-xs font-semibold text-gray-600">3. Ses factures</div>
          <p className="text-sm text-gray-600 mt-1 mb-2">Horizon les prépare avec les séances réalisées. À partir du 1er du mois suivant, vous les validez puis les envoyez.</p>
          <Link to={`/factures/mois?structure=${structureId}`} data-testid="voir-factures-structure"
            className="flex items-center justify-center min-h-10 px-3 rounded-lg border border-primary text-primary text-sm font-semibold hover:bg-primary/5">Voir ses factures du mois</Link>
        </div>
      )}
    </div>
  );
}
