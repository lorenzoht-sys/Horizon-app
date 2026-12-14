import type { CSSProperties } from 'react';
import { Calendar, dateFnsLocalizer, Views } from 'react-big-calendar';
import * as DragAndDropAddon from 'react-big-calendar/lib/addons/dragAndDrop';
import type { DragFromOutsideItemArgs, EventInteractionArgs } from 'react-big-calendar/lib/addons/dragAndDrop';
import { format, parse, startOfWeek, getDay } from 'date-fns';
import { fr } from 'date-fns/locale';
import type { CalEvent } from '../../lib/agendaCommun';
import { styleEvenementCalendrier } from '../../lib/agendaV2';
import type { Participant } from '../../types';

// Légende, boutons de création et calendrier react-big-calendar de l'agenda
// desktop, sortis d'AgendaV2Page.tsx en décembre 2026 (lots Q-11/Q-71) sans
// changement. Les feuilles de style de react-big-calendar restent importées
// par la page, à leur place d'origine.

// L'import profond 'react-big-calendar/lib/addons/dragAndDrop' est un module
// CommonJS : selon les bundlers, l'interop ESM place la fonction réelle sur
// .default (dev) ou double-imbriquée sur .default.default (build de prod
// observé sur ce projet, esbuild/Rolldown) — on résout les deux cas plutôt
// que de dépendre d'un seul niveau d'interop.
const withDragAndDrop = (() => {
  const ns: { default: unknown } = DragAndDropAddon;
  const candidate = ns.default as { default?: unknown } | undefined;
  if (typeof candidate === 'function') return candidate as typeof DragAndDropAddon.default;
  if (typeof candidate?.default === 'function') return candidate.default as typeof DragAndDropAddon.default;
  throw new Error("Impossible de résoudre l'export par défaut de react-big-calendar/addons/dragAndDrop");
})();

const DnDCalendar = withDragAndDrop<CalEvent>(Calendar);

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: (date: Date) => startOfWeek(date, { weekStartsOn: 1 }),
  getDay,
  locales: { fr },
});

interface Props {
  events: CalEvent[];
  participantSelectionne: Participant | null;
  categories: { id: string; couleur: string }[];
  onNouvelleSeance: () => void;
  onNouveauCoursCollectif: () => void;
  onNouvelEvenement: () => void;
  onSelectEvent: (event: CalEvent) => void;
  onDropFromOutside: (args: DragFromOutsideItemArgs) => void;
  dragFromOutsideItem: () => CalEvent;
  onEventDrop: (args: EventInteractionArgs<CalEvent>) => void;
  onSelectSlot: (slotInfo: { start: Date }) => void;
  slotPropGetter: (date: Date) => { style?: CSSProperties };
}

export default function CalendrierAgenda({
  events, participantSelectionne, categories, onNouvelleSeance, onNouveauCoursCollectif, onNouvelEvenement,
  onSelectEvent, onDropFromOutside, dragFromOutsideItem, onEventDrop, onSelectSlot, slotPropGetter,
}: Props) {
  return (
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-3">
          {/* Légende couleurs — identique à AgendaPage.tsx */}
          <div className="flex flex-wrap gap-3 text-xs text-gray-500">
            {[
              { couleur: '#1A5F9E', label: "Aujourd'hui" },
              { couleur: '#5B9BD5', label: 'Planifiée' },
              { couleur: '#3B6D11', label: 'Réalisée' },
              { couleur: '#EF4444', label: 'Annulée' },
              { couleur: '#8B5CF6', label: 'Bilan' },
            ].map(({ couleur, label }) => (
              <div key={label} className="flex items-center gap-1.5">
                <div className="w-3 h-3 rounded-sm flex-shrink-0" style={{ backgroundColor: couleur }} />
                {label}
              </div>
            ))}
            <div className="flex items-center gap-1.5">
              <div className="w-3 h-3 rounded-sm flex-shrink-0" style={{ backgroundColor: 'rgba(13, 148, 136, 0.16)', border: '1px solid rgba(13, 148, 136, 0.4)' }} />
              Dispo bénéficiaire sélectionné
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-3 h-3 rounded-sm flex-shrink-0" style={{ background: 'repeating-linear-gradient(45deg,#fee2e2,#fee2e2 3px,#fef2f2 3px,#fef2f2 9px)' }} />
              Mes indisponibilités
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-3 h-3 rounded-sm flex-shrink-0" style={{ backgroundColor: '#0d9488' }} />
              Séance du bénéficiaire sélectionné
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-3 h-3 rounded-sm flex-shrink-0" style={{ backgroundColor: '#6B7280', border: '1px dashed rgba(0,0,0,0.45)' }} />
              Événement d'agenda — couleur libre, bordure en tirets (ni une séance ni un vrai bénéficiaire)
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-3 h-3 rounded-sm flex-shrink-0" style={{ backgroundColor: '#DB2777' }} />
              Cours collectif
            </div>
          </div>

          <div className="flex-shrink-0 flex gap-2">
            <button
              type="button"
              onClick={onNouvelleSeance}
              className="bg-primary text-white text-xs font-semibold rounded-xl px-3 py-2 hover:bg-dark transition-colors"
            >
              + Nouvelle séance
            </button>
            <button
              type="button"
              onClick={onNouveauCoursCollectif}
              className="text-white text-xs font-semibold rounded-xl px-3 py-2 hover:opacity-90 transition-opacity"
              style={{ backgroundColor: '#DB2777' }}
            >
              + Nouveau cours collectif
            </button>
            <button
              type="button"
              onClick={onNouvelEvenement}
              className="bg-dark text-white text-xs font-semibold rounded-xl px-3 py-2 hover:opacity-90 transition-opacity"
            >
              + Ajouter un événement
            </button>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm" style={{ height: 660 }}>
          <DnDCalendar
            localizer={localizer}
            events={events}
            defaultView={Views.WEEK}
            views={[Views.MONTH, Views.WEEK, Views.DAY]}
            culture="fr"
            messages={{
              next: 'Suivant', previous: 'Précédent', today: "Aujourd'hui",
              month: 'Mois', week: 'Semaine', day: 'Jour',
              showMore: (n: number) => `+${n} de plus`,
            }}
            eventPropGetter={(event: CalEvent) => styleEvenementCalendrier(event, participantSelectionne, categories)}
            onSelectEvent={onSelectEvent}
            onDropFromOutside={onDropFromOutside}
            dragFromOutsideItem={dragFromOutsideItem}
            onEventDrop={onEventDrop}
            draggableAccessor={(event: CalEvent) => event.kind === 'seance'}
            resizable={false}
            // Clic (ou clic-glisser) sur un créneau vide → création manuelle
            // (bouton "Nouvelle séance"), avec date/heure pré-remplies —
            // équivalent de handleSelectSlot dans l'ancien /agenda. Chemin
            // indépendant du glisser-déposer externe (onDropFromOutside),
            // qui reste réservé aux bénéficiaires sous contrat actif.
            selectable
            onSelectSlot={onSelectSlot}
            slotPropGetter={slotPropGetter}
            step={15}
            timeslots={4}
            min={new Date(0, 0, 0, 7, 0)}
            max={new Date(0, 0, 0, 21, 0)}
            formats={{
              dayHeaderFormat: (date: Date) => date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }),
            }}
            popup
          />
        </div>
      </div>
  );
}
