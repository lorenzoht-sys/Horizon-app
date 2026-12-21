import { useState } from 'react';
import { Pencil } from 'lucide-react';
import type { Bilan, Participant } from '../../types';
import { sousLignePathologie } from '../../lib/profilSanteActivites';
import { formatMomentsTraitement, getAntecedentCategories, getAntecedentIcon, getAntecedentTitre, getAntecedentSousLigne, getTraitementsActifs, getTraitementsArretes } from '../../lib/anamnese';

// ── CarteSante ────────────────────────────────────────────────────────────────

export function CarteSante({ participant, bilanInitial, onModifier }: {
  participant: Participant;
  bilanInitial: Bilan | null;
  onModifier: () => void;
}) {
  const [showArretes, setShowArretes] = useState(false);
  const profil = bilanInitial?.profilEnrichi;

  const traitementsActifs = getTraitementsActifs(participant.traitements);
  const traitementsArretes = getTraitementsArretes(participant.traitements);
  const antecedents = participant.antecedentsMedicauxStructures ?? [];
  const contactsSante = participant.anamnese?.autonomie?.contactsSante ?? [];
  const anamnese = participant.anamnese;
  const cognition = anamnese?.cognition;
  const pathologies = (anamnese?.pathologiesActuelles ?? []).filter(p => typeof p?.nom === 'string' && p.nom.trim() !== '');
  const familiaux = (anamnese?.antecedentsFamiliaux ?? []).filter(a => typeof a?.pathologie === 'string' && a.pathologie.trim() !== '');

  const lignes = ([
    participant.pathologie && { icon: 'Pathologie', texte: participant.pathologie },
    participant.antecedentsMedicaux && { icon: 'Antécédents', texte: participant.antecedentsMedicaux },
    participant.antecedentsChirurgicaux && { icon: 'Chirurgie', texte: participant.antecedentsChirurgicaux },
    participant.allergies && { icon: 'Allergies', texte: participant.allergies },
    // Douleur et fatigue du formulaire (25/11/2026) : saisies à l'étape
    // « Profil de santé » mais jamais affichées ; repli sur le bilan initial.
    anamnese?.douleurQuotidienne != null
      ? { icon: 'Douleur', texte: `${anamnese.douleurQuotidienne}/10 au quotidien` }
      : profil?.douleursNiveau != null && { icon: 'Douleur', texte: `${profil.douleursNiveau}/10 habituellement` },
    anamnese?.fatigueQuotidienne != null && { icon: 'Fatigue', texte: `${anamnese.fatigueQuotidienne}/10 au quotidien` },
    profil?.douleursLocalisation && { icon: 'Où', texte: profil.douleursLocalisation },
    profil?.chutes12mois != null && { icon: 'Chutes', texte: `${profil.chutes12mois} sur les 12 derniers mois` },
    profil?.objectifsPersonnels && { icon: 'Son objectif', texte: `« ${profil.objectifsPersonnels} »` },
    cognition?.plaintesMemoire === 'oui' && {
      icon: 'Mémoire',
      texte: ['plaintes mémoire', cognition.plaintesMemoireDepuisQuand, cognition.plaintesMemoireSignalePar && `signalées par : ${cognition.plaintesMemoireSignalePar.toLowerCase()}`].filter(Boolean).join(' · '),
    },
    cognition?.suiviPsy === 'oui' && {
      icon: 'Suivi psy',
      texte: [cognition.suiviPsyQui, cognition.suiviPsyFrequence?.toLowerCase()].filter(Boolean).join(' · ') || 'oui',
    },
  ] as ({ icon: string; texte: string } | false)[]).filter((l): l is { icon: string; texte: string } => Boolean(l));

  const hasContent = lignes.length > 0 || traitementsActifs.length > 0 || traitementsArretes.length > 0 || antecedents.length > 0 || contactsSante.length > 0
    || pathologies.length > 0 || familiaux.length > 0;
  if (!hasContent) return null;

  return (
    <div className="carte-fiche bg-white rounded-[18px] p-4 sm:p-5 shadow-sm" style={{ border: '1px solid #E2EEEE' }}>
      <div className="flex items-center justify-between mb-3">
        <div className="titre-fiche text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--color-ink-2)' }}>Profil de santé</div>
        <button
          onClick={onModifier}
          className="text-[12px] font-semibold hover:text-primary flex items-center gap-1 transition-colors"
          style={{ color: 'var(--color-ink-2)' }}
        >
          <Pencil size={12} aria-hidden="true" /> Modifier
        </button>
      </div>

      {/* Infos textuelles */}
      {lignes.length > 0 && (
        <div className="space-y-2 mb-4">
          {lignes.map((l, i) => (
            // Libellé écrit au lieu d'un émoji (23/11/2026) : plus lisible, et pareil sur tous les téléphones.
            <div key={i} className="ligne-fiche flex gap-2 text-[13px] leading-relaxed" style={{ color: '#3D4C5A' }}>
              <span className="flex-shrink-0 font-bold" style={{ color: 'var(--color-ink)' }}>{l.icon}</span>
              <span>{l.texte}</span>
            </div>
          ))}
        </div>
      )}

      {/* Pathologies actuelles (21/12/2026) : les précautions sont ce que l'enseignant doit avoir
          sous les yeux avant la séance, d'où leur mise en avant. */}
      {pathologies.length > 0 && (
        <div className="mb-3" data-testid="fiche-pathologies-actuelles">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gray-400 mb-2">Pathologies actuelles</div>
          <div className="space-y-2">
            {pathologies.map(p => (
              <div key={p.id}>
                <div className="text-[13px] font-medium text-gray-700">{p.nom}</div>
                {sousLignePathologie(p) && <p className="text-[12px] text-gray-500 mt-0.5">{sousLignePathologie(p)}</p>}
                {p.precautions && <p className="text-[12px] mt-0.5" style={{ color: '#B45309' }}>Précautions : {p.precautions}</p>}
                {p.limitations && <p className="text-[12px] text-gray-500 mt-0.5">Limitations : {p.limitations}</p>}
                {p.retentissement && <p className="text-[12px] text-gray-500 mt-0.5">Au quotidien : {p.retentissement}</p>}
                {p.observations && <p className="text-[12px] text-gray-400 mt-0.5 italic">{p.observations}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Traitements structurés */}
      {(traitementsActifs.length > 0 || traitementsArretes.length > 0) && (
        <div className="mt-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gray-400 mb-2">Traitements en cours</div>
          {traitementsActifs.length > 0 ? (
            <div className="space-y-1.5 mb-2">
              {traitementsActifs.map(t => (
                <div key={t.id} className="flex items-center gap-2 text-[13px] flex-wrap">
                  <span className="emoji-fiche flex-shrink-0">💊</span>
                  <span className="font-medium text-gray-700">{t.nom || '—'}</span>
                  {t.dose && <span className="text-gray-400">· {t.dose}</span>}
                  {t.frequence && <span className="text-gray-400">· {t.frequence}</span>}
                  {(t.moments?.length ?? 0) > 0 && <span className="text-gray-400">· {formatMomentsTraitement(t.moments)}</span>}
                  {t.effetSecondaire && <span className="text-gray-400 text-[12px]">— {t.effetSecondaire}</span>}
                  <span className="emoji-fiche ml-auto text-[10px] font-semibold text-green-600 bg-green-50 border border-green-200 px-1.5 py-0.5 rounded-full whitespace-nowrap">En cours ✅</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-gray-400 italic mb-2">Aucun traitement en cours</p>
          )}

          {traitementsArretes.length > 0 && (
            <div>
              <button
                onClick={() => setShowArretes(!showArretes)}
                className="flex items-center gap-1.5 text-[12px] text-gray-400 hover:text-gray-600 font-medium mb-1.5"
              >
                {showArretes ? '▼' : '▶'} Traitements arrêtés ({traitementsArretes.length})
              </button>
              {showArretes && (
                <div className="space-y-1 border border-gray-100 rounded-lg p-2">
                  {traitementsArretes.map(t => (
                    <div key={t.id} className="flex items-center gap-2 text-[12px] text-gray-400">
                      <span className="emoji-fiche">💊</span>
                      <span className="line-through">{t.nom}</span>
                      {t.dose && <span>· {t.dose}</span>}
                      <span className="ml-auto text-[10px] bg-gray-100 border border-gray-200 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                        Arrêté le {new Date((t.date_fin ?? '') + 'T12:00').toLocaleDateString('fr-FR')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Antécédents structurés */}
      {antecedents.length > 0 && (
        <div className="mt-3">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gray-400 mb-2">Antécédents</div>
          <div className="space-y-2">
            {antecedents.map(a => (
              <div key={a.id}>
                <div className="flex items-center gap-2 text-[13px]">
                  <span className="emoji-fiche flex-shrink-0">{getAntecedentIcon(a)}</span>
                  <span className="font-medium text-gray-700">{getAntecedentTitre(a)}</span>
                  {a.douleur === 'oui' && (
                    <span className="text-[10px] text-orange-600 bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded-full">Douleur liée</span>
                  )}
                </div>
                {(a.typesAssocies?.length ?? 0) > 0 && (
                  <p className="text-[12px] text-gray-500 ml-5 mt-0.5">{getAntecedentCategories(a).join(' · ')}</p>
                )}
                {getAntecedentSousLigne(a) && (
                  <p className="text-[12px] text-gray-400 ml-5 mt-0.5">{getAntecedentSousLigne(a)}</p>
                )}
                {a.notes && (
                  <p className="text-[12px] text-gray-400 ml-5 mt-0.5 italic">{a.notes}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {familiaux.length > 0 && (
        <div className="mt-3" data-testid="fiche-antecedents-familiaux">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gray-400 mb-2">Antécédents familiaux</div>
          <div className="space-y-1">
            {familiaux.map(a => (
              <p key={a.id} className="text-[13px] text-gray-700">
                {a.pathologie}{a.lien && <span className="text-gray-400"> · {a.lien.toLowerCase()}</span>}
                {a.precisions && <span className="text-gray-400"> · {a.precisions}</span>}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Contacts professionnels — saisis dans l'anamnèse (ContactsSanteForm,
          ParticipantForm.tsx), jamais réaffichés nulle part avant ce bug 06.
          `prenom`/`notes` optionnels : un contact plus ancien sans ces clés
          affiche simplement `nom` seul, sans notes. */}
      {contactsSante.length > 0 && (
        <div className="mt-3">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gray-400 mb-2">Contacts professionnels</div>
          <div className="space-y-2">
            {contactsSante.map((c, i) => (
              <div key={i}>
                <div className="flex items-center gap-2 text-[13px] flex-wrap">
                  <span className="emoji-fiche flex-shrink-0">🩺</span>
                  <span className="font-medium text-gray-700">{[c.prenom, c.nom].filter(Boolean).join(' ') || '—'}</span>
                  {c.profession && <span className="text-gray-400">· {c.profession}</span>}
                  {c.telephone && (
                    <a href={`tel:${c.telephone}`} className="lien-fiche text-gray-500 hover:text-gray-800 transition-colors">
                      <span className="emoji-fiche">📞 </span>{c.telephone}
                    </a>
                  )}
                  {c.email && (
                    <a href={`mailto:${c.email}`} className="lien-fiche text-gray-500 hover:text-gray-800 transition-colors">
                      <span className="emoji-fiche">✉️ </span>{c.email}
                    </a>
                  )}
                </div>
                {c.notes && (
                  <p className="text-[12px] text-gray-400 ml-5 mt-0.5 italic">{c.notes}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
