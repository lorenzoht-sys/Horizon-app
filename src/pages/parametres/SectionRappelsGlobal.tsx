import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useRappelPreferences, type RappelPreferences } from '../../hooks/useRappelPreferences';
import { BOUTON_PRINCIPAL, CaseReglage, Section, inputClass } from './communs';

// ── Rappels automatiques (réglages globaux) ─────────────────────────────────────

export function SectionRappelsGlobal() {
  const { prefs, loading, enregistrer } = useRappelPreferences();
  const [local, setLocal] = useState<RappelPreferences>(prefs);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loading) setLocal(prefs);
  }, [loading, prefs]);

  async function handleSave() {
    setSaving(true);
    const ok = await enregistrer(local);
    setSaving(false);
    toast[ok ? 'success' : 'error'](ok ? 'Préférences de rappels enregistrées' : "Erreur lors de l'enregistrement");
  }

  const modifie = JSON.stringify(local) !== JSON.stringify(prefs);

  return (
    <Section titre="Rappels envoyés aux bénéficiaires" aide="Des notifications gratuites, pour tous. Vous pouvez les changer pour une personne dans sa fiche, onglet « Rappels ».">
      {loading ? <p className="m-0 text-sm text-gray-500">Chargement…</p> : (<>
        <CaseReglage coche={local.rappelJourSeanceActif} onChange={v => setLocal(l => ({ ...l, rappelJourSeanceActif: v }))}
          titre="La veille au soir" aide="Si une séance est prévue le lendemain." />
        {local.rappelJourSeanceActif && (
          <label className="flex items-center gap-3 pl-8 text-sm text-gray-700">À
            <input type="time" value={local.rappelJourSeanceHeure} aria-label="Heure du rappel de la veille"
              onChange={e => setLocal(l => ({ ...l, rappelJourSeanceHeure: e.target.value }))} className={`${inputClass()} max-w-[130px]`} />
          </label>
        )}
        <CaseReglage coche={local.rappelSeanceActif} onChange={v => setLocal(l => ({ ...l, rappelSeanceActif: v }))}
          titre="Juste avant la séance" />
        {local.rappelSeanceActif && (
          <label className="flex items-center gap-3 pl-8 text-sm text-gray-700">
            <input type="number" min={1} max={48} value={local.rappelSeanceDelaiHeures} aria-label="Heures avant la séance"
              onChange={e => setLocal(l => ({ ...l, rappelSeanceDelaiHeures: Number(e.target.value) }))} className={`${inputClass()} max-w-[90px]`} />
            {local.rappelSeanceDelaiHeures > 1 ? 'heures avant' : 'heure avant'}
          </label>
        )}
        <button type="button" onClick={handleSave} disabled={saving || !modifie} className={BOUTON_PRINCIPAL}>
          {saving ? 'Enregistrement…' : 'Enregistrer les rappels'}
        </button>
      </>)}
    </Section>
  );
}
