import { useEffect, useRef, useState } from 'react';
import { CalendarOff, CalendarPlus, ChevronDown, Handshake, Plus, Users } from 'lucide-react';

// Entrée unique de création de l'agenda (22/12/2026, demande de Pierre : « un seul bouton »).
// Trois boutons côte à côte obligeaient à connaître la différence entre séance, cours et événement
// avant de cliquer. Le menu l'explique ; les formulaires ne changent pas.
export default function MenuAjouter({ onSeance, onCoursCollectif, onAutre, onAbsence }: {
  onSeance: () => void;
  onCoursCollectif: () => void;
  onAutre: () => void;
  onAbsence: () => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const racine = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    const clic = (e: MouseEvent) => { if (!racine.current?.contains(e.target as Node)) setOuvert(false); };
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') setOuvert(false); };
    document.addEventListener('mousedown', clic);
    document.addEventListener('keydown', touche);
    return () => { document.removeEventListener('mousedown', clic); document.removeEventListener('keydown', touche); };
  }, [ouvert]);

  const choix = [
    { titre: 'Séance ou bilan', detail: 'Un rendez-vous avec un bénéficiaire', Icone: CalendarPlus, action: onSeance },
    { titre: 'Cours collectif', detail: 'Un groupe, avec ou sans structure', Icone: Users, action: onCoursCollectif },
    { titre: 'Autre rendez-vous', detail: 'Première rencontre, réunion', Icone: Handshake, action: onAutre },
    { titre: 'Absence', detail: 'Congés, formation : annule les séances concernées', Icone: CalendarOff, action: onAbsence },
  ];

  return (
    <div ref={racine} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={ouvert} onClick={() => setOuvert(o => !o)}
        className="inline-flex items-center gap-1.5 bg-primary text-white text-sm font-semibold rounded-xl px-4 py-2.5 hover:bg-dark transition-colors">
        <Plus size={16} aria-hidden="true" /> Ajouter <ChevronDown size={14} aria-hidden="true" />
      </button>
      {ouvert && (
        <div role="menu" aria-label="Ajouter à l'agenda" className="absolute right-0 top-full mt-1.5 z-40 w-72 bg-white rounded-xl shadow-xl border border-gray-100 py-1.5">
          {choix.map(({ titre, detail, Icone, action }) => (
            <button key={titre} type="button" role="menuitem" aria-label={titre} onClick={() => { setOuvert(false); action(); }}
              className="w-full flex items-start gap-3 px-4 py-2.5 text-left hover:bg-gray-50">
              <Icone size={18} className="text-primary flex-shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <span className="block text-sm font-semibold text-dark">{titre}</span>
                <span className="block text-xs text-gray-500">{detail}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
