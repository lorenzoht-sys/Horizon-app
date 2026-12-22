import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import BadgeSeancesRestantes from '../../components/ui/BadgeSeancesRestantes';
import { calculerStatutSeancesSemaine } from '../../utils/horaires';
import { filtrerBeneficiaires, libelleFiltreZones } from '../../lib/agendaV2';
import type { Contrat, Participant, Seance, ZoneGeographique } from '../../types';

// Colonne bénéficiaires — équivalent de la colonne de PlanningGrilleView.tsx
// (non exportée séparément là-bas, donc réécrite ici avec la même logique :
// recherche, contrat actif, BadgeSeancesRestantes).

interface Props {
  participantsActifs: Participant[];
  zones: ZoneGeographique[];
  zoneDePatient: (participantId: string) => ZoneGeographique | undefined;
  contratActifDeParticipant: (participantId: string) => Contrat | undefined;
  seances: Seance[];
  participantSelectionneId: string | null;
  setParticipantSelectionneId: (id: string | null) => void;
  setBeneficiaireGlisse: (participant: Participant | null) => void;
}

export default function ColonneBeneficiaires({
  participantsActifs, zones, zoneDePatient, contratActifDeParticipant, seances,
  participantSelectionneId, setParticipantSelectionneId, setBeneficiaireGlisse,
}: Props) {
  const [search, setSearch] = useState('');
  // Filtre par zone (multi-sélection) — aucune case cochée = toutes les
  // zones affichées (comportement par défaut, pas de filtrage).
  const [zonesFiltreIds, setZonesFiltreIds] = useState<Set<string>>(new Set());
  const [zoneDropdownOuvert, setZoneDropdownOuvert] = useState(false);
  const zoneDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!zoneDropdownOuvert) return;
    function handleClickDehors(e: MouseEvent) {
      if (zoneDropdownRef.current && !zoneDropdownRef.current.contains(e.target as Node)) {
        setZoneDropdownOuvert(false);
      }
    }
    document.addEventListener('mousedown', handleClickDehors);
    return () => document.removeEventListener('mousedown', handleClickDehors);
  }, [zoneDropdownOuvert]);

  function toggleZoneFiltre(zoneId: string) {
    setZonesFiltreIds(prev => {
      const next = new Set(prev);
      if (next.has(zoneId)) next.delete(zoneId); else next.add(zoneId);
      return next;
    });
  }

  const patientsFiltres = useMemo(
    () => filtrerBeneficiaires(participantsActifs, search, zonesFiltreIds, zoneDePatient),
    [participantsActifs, search, zonesFiltreIds, zoneDePatient],
  );

  return (
    <div className="w-60 flex-shrink-0 flex flex-col gap-3">
      <input
        type="text" placeholder="Rechercher un bénéficiaire…" value={search}
        onChange={e => setSearch(e.target.value)}
        className="border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />

      {/* Filtre par zone — multi-sélection, zones telles que définies par
          le praticien dans l'onglet Zones (useZones), pas de liste figée.
          Aucune case cochée = toutes les zones (comportement par défaut). */}
      <div className="relative" ref={zoneDropdownRef}>
        <button
          type="button"
          onClick={() => setZoneDropdownOuvert(o => !o)}
          className="w-full flex items-center justify-between gap-2 border border-gray-200 rounded-xl px-3 py-2 text-sm text-left hover:border-primary/40 transition-colors focus:outline-none focus:border-primary"
        >
          <span className="truncate text-gray-700">
            {libelleFiltreZones(zonesFiltreIds.size)}
          </span>
          <ChevronDown size={14} className={`flex-shrink-0 text-gray-400 transition-transform ${zoneDropdownOuvert ? 'rotate-180' : ''}`} />
        </button>
        {zoneDropdownOuvert && (
          <div className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-xl shadow-lg p-2 space-y-0.5 max-h-56 overflow-y-auto">
            {zones.length === 0 ? (
              <p className="text-xs text-gray-400 px-2 py-1.5">Aucune zone définie (onglet Zones).</p>
            ) : zones.map(z => (
              <label key={z.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 cursor-pointer text-sm">
                <input
                  type="checkbox"
                  checked={zonesFiltreIds.has(z.id)}
                  onChange={() => toggleZoneFiltre(z.id)}
                  className="w-3.5 h-3.5 accent-primary flex-shrink-0"
                />
                <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: z.couleur }} />
                <span className="flex-1 truncate text-dark">{z.nom}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      <p className="text-[11px] text-gray-400 px-1">
        Cliquez sur une personne pour voir ses disponibilités. Glissez-la sur le calendrier pour planifier une séance de son contrat.
      </p>
      <div className="space-y-1.5 overflow-y-auto" style={{ maxHeight: 600 }}>
        {patientsFiltres.map(p => {
          const contratActifP = contratActifDeParticipant(p.id) ?? null;
          const aContrat = contratActifP !== null;
          const statutSeances = calculerStatutSeancesSemaine(contratActifP, seances);
          const selectionne = participantSelectionneId === p.id;
          return (
            <div key={p.id}
              draggable={aContrat}
              onDragStart={e => {
                // Requis pour que le glisser-déposer HTML5 natif soit
                // valide côté navigateur (voir l'en-tête d'AgendaV2Page.tsx) —
                // sans setData/effectAllowed, le dépôt échoue toujours,
                // même si la cible gère bien dragover/preventDefault.
                e.dataTransfer.effectAllowed = 'copy';
                e.dataTransfer.setData('text/plain', `${p.prenom} ${p.nom}`);
                setBeneficiaireGlisse(p);
              }}
              onDragEnd={() => setBeneficiaireGlisse(null)}
              onClick={() => setParticipantSelectionneId(selectionne ? null : p.id)}
              className={`rounded-xl px-3 py-2.5 border transition-colors select-none ${
                aContrat ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
              } ${
                selectionne ? 'border-primary bg-primary/5' : 'border-gray-200 bg-white hover:border-primary/40 hover:bg-gray-50'
              } ${aContrat ? '' : 'opacity-60'}`}>
              <p className="text-sm font-medium text-dark truncate">{p.prenom} {p.nom}</p>
              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                <p className={`text-xs ${aContrat ? 'text-green-600' : 'text-gray-400'}`}>
                  {aContrat ? 'Contrat actif' : 'Sans contrat'}
                </p>
                <BadgeSeancesRestantes statut={statutSeances} />
              </div>
            </div>
          );
        })}
        {patientsFiltres.length === 0 && (
          participantsActifs.length === 0
            ? <Link to="/participants/nouveau" className="block text-center text-sm font-semibold text-primary-dark border border-dashed border-gray-300 rounded-xl py-3 hover:bg-gray-50">+ Ajouter un bénéficiaire</Link>
            : <p className="text-xs text-gray-400 text-center py-4">Aucun bénéficiaire trouvé</p>
        )}
      </div>
    </div>
  );
}
