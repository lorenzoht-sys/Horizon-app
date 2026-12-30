import { useMemo } from 'react';
import type { Bilan, NotesBilan } from '../../../types';
import { notesDuBilan } from '../../../lib/notesBilan';
import { Check } from 'lucide-react';

type BilanForm = Omit<Bilan, 'id'>;

interface Props {
  form: BilanForm;
  update: (patch: Partial<BilanForm>) => void;
}

// ─── Affichage note /5 ────────────────────────────────────────────────────────

const NOTE_COLORS: Record<number, string> = {
  1: '#EF4444', 2: '#F59E0B', 3: '#F59E0B', 4: '#3B6D11', 5: 'var(--color-teal)',
};
const NOTE_LABELS: Record<number, string> = {
  1: 'Très insuffisant', 2: 'Insuffisant', 3: 'Moyen', 4: 'Bien', 5: 'Excellent',
};
const NOTES_LABELS_TEST: Record<keyof NotesBilan, string> = {
  equilibre: 'Équilibre', force: 'Force MI', handGrip: 'Force mains',
  mobilite: 'Mobilité', souplesse: 'Souplesse', endurance: 'Endurance', memoire: 'Mémoire',
};

// Partage test par test (PartageParTest, 21/12/2026) : chaque test rempli a sa case.
import { EtatPartageBilan } from '../EtatPartageBeneficiaire';
import PartageParTest from '../PartageParTest';
import { testsRealises } from '../../../lib/partageBeneficiaire';
import { resultatTm6 } from '../../../lib/tm6';


function NoteBadge({ note }: { note: number }) {
  const color = NOTE_COLORS[note] ?? '#9CA3AF';
  return (
    <div className="flex items-center gap-2 flex-shrink-0">
      <div
        className="w-9 h-9 rounded-full flex items-center justify-center text-white font-extrabold text-base"
        style={{ background: color }}
      >
        {note}
      </div>
      <span className="text-xs font-semibold" style={{ color }}>{NOTE_LABELS[note]}</span>
    </div>
  );
}

// ─── Composant principal ──────────────────────────────────────────────────────

export default function Step_Resultats({ form, update }: Props) {
  const notes = useMemo(() => notesDuBilan(form), [form]);
  // Bilans interprétés avant le retrait de l'IA (30/12/2026) : le texte reste lisible et modifiable. Un nouveau bilan
  // s'interprète à l'étape suivante, dans les notes professionnelles.
  const interpretation = form.interpretationIA ?? null;
  const hasAnyNote = Object.values(notes).some(v => v !== undefined);
  // TMC en pas : pas de norme, donc pas de note /5, mais le résultat doit rester visible
  const tm6Res = resultatTm6(form.tm6);
  const tm6EnPasSaisi = tm6Res.type !== 'distance' && tm6Res.valeur != null;

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-heading font-semibold text-dark">Résultats</h2>

      {/* ── Tableau des notes /5 ── */}
      {tm6EnPasSaisi && (
        <div className="flex items-center justify-between bg-white border border-gray-100 rounded-xl px-4 py-3" data-testid="tm6-resultat-pas">
          <span className="text-sm font-medium text-gray-600">Endurance — TM6 ({tm6Res.modeLabel})</span>
          <span className="text-sm font-semibold text-dark">{tm6Res.texte} <span className="text-xs font-normal text-gray-400">· pas de norme en pas, non noté</span></span>
        </div>
      )}

      {hasAnyNote ? (
        <div>
          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Notes calculées automatiquement</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(Object.entries(notes) as [keyof NotesBilan, number | undefined][])
              .filter(([, v]) => v !== undefined)
              .map(([key, note]) => (
                <div key={key}
                  className="flex items-center justify-between bg-white border border-gray-100 rounded-xl px-4 py-3">
                  <span className="text-sm font-medium text-gray-600">{NOTES_LABELS_TEST[key]}</span>
                  <NoteBadge note={note!} />
                </div>
              ))}
          </div>
        </div>
      ) : tm6EnPasSaisi ? null : (
        <div className="bg-gray-50 rounded-xl p-4 text-sm text-gray-400 text-center">
          Aucun test renseigné — revenez à l'étape précédente pour saisir les résultats.
        </div>
      )}

      {/* ── Partage avec le bénéficiaire ── (sur tout test saisi, pas seulement ceux notés /5 :
          un bilan fait de MoCA, Berg ou EVA seuls se partage aussi, relecture de la PR #335) */}
      {testsRealises(form as Bilan).length > 0 && (
        <div>
          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">
            Partager avec le bénéficiaire
          </p>
          <p className="text-xs text-gray-400 mb-3">
            Décoché par défaut — cochez uniquement les résultats que vous choisissez de rendre visibles
            dans l'espace bénéficiaire. Vous continuez de voir toutes les valeurs ici, quel que soit ce choix.
          </p>
          <div className="mb-3">
            <EtatPartageBilan bilan={form as Bilan} />
          </div>
          <PartageParTest
            bilan={form as Bilan}
            accent="accent-primary"
            onChange={visibleBeneficiaire => update({ visibleBeneficiaire })}
          />
        </div>
      )}

      {/* ── Interprétation déjà enregistrée ── */}
      {interpretation && (
        <div className="space-y-4">
          {/* Points forts */}
          {interpretation.pointsForts.length > 0 && (
            <div className="bg-green-50 border border-green-200 rounded-xl p-4">
              <div className="flex items-center gap-2 font-bold text-green-800 text-sm mb-2">
                <Check size={15} /> Points forts
              </div>
              {interpretation.pointsForts.map((p, i) => (
                <p key={i} className="text-sm text-green-700 leading-relaxed">• {p}</p>
              ))}
            </div>
          )}

          {/* Points à travailler */}
          {interpretation.pointsATravail.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
              <div className="flex items-center gap-2 font-bold text-amber-800 text-sm mb-2">
                🎯 Points à travailler
              </div>
              {interpretation.pointsATravail.map((p, i) => (
                <p key={i} className="text-sm text-amber-700 leading-relaxed">• {p}</p>
              ))}
            </div>
          )}

          {/* Recommandations */}
          {interpretation.recommandations.length > 0 && (
            <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
              <div className="font-bold text-blue-800 text-sm mb-2">💡 Recommandations</div>
              {interpretation.recommandations.map((r, i) => (
                <p key={i} className="text-sm text-blue-700 leading-relaxed">{i + 1}. {r}</p>
              ))}
            </div>
          )}

          {/* Texte pro éditable */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Interprétation professionnelle <span className="text-gray-400 font-normal">(modifiable)</span>
            </label>
            <textarea
              value={interpretation.textePro}
              onChange={e => update({ interpretationIA: { ...interpretation, textePro: e.target.value } })}
              rows={5}
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary resize-none"
            />
            <p className="text-xs text-gray-400 mt-1">Ce texte va dans votre dossier professionnel.</p>
          </div>

          {/* Message client éditable */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Message pour le bénéficiaire <span className="text-gray-400 font-normal">(modifiable)</span>
            </label>
            <textarea
              value={interpretation.messageClient}
              onChange={e => update({
                interpretationIA: { ...interpretation, messageClient: e.target.value },
                messageClient: e.target.value,
              })}
              rows={3}
              className="w-full border border-secondary/40 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-secondary resize-none"
            />
            <p className="text-xs text-gray-400 mt-1">Ce message sera visible dans l'espace client du bénéficiaire.</p>
          </div>
        </div>
      )}
    </div>
  );
}
