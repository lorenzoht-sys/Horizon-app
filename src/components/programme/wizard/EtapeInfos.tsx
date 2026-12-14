import type { TypeProgramme, Participant } from '../../../types';
import { TYPE_PROGRAMME_LABELS as TPL } from '../../../types';
import BoutonReformulation from '../../ui/BoutonReformulation';
import { identiteDe } from '../../../utils/pseudonymiserIA';
import type { WizardData } from '../../../lib/programmeWizard';
import { inputStyle, labelStyle } from './communs';

export default function EtapeInfos({ data, onChange, estModele, participant }: {
  data: WizardData;
  onChange: (d: Partial<WizardData>) => void;
  estModele?: boolean;
  participant?: Participant;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <label style={labelStyle}>{estModele ? 'Nom du modèle *' : 'Nom du programme *'}</label>
        <input
          value={data.nom}
          onChange={e => onChange({ nom: e.target.value })}
          placeholder={estModele ? 'ex: Rééducation post-chute' : 'ex: Programme Équilibre'}
          style={inputStyle}
        />
      </div>
      <div>
        <label style={labelStyle}>Type</label>
        <select value={data.type} onChange={e => onChange({ type: e.target.value as TypeProgramme })} style={inputStyle}>
          {(Object.entries(TPL) as [TypeProgramme, string][]).map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
      </div>
      <div>
        <label style={labelStyle}>Objectif</label>
        <input
          value={data.objectif}
          onChange={e => onChange({ objectif: e.target.value })}
          placeholder="ex: Améliorer l'équilibre et réduire le risque de chute"
          style={inputStyle}
        />
      </div>
      <div>
        <label style={labelStyle}>Objectif de séances autonomes <span style={{ color: '#94A3B8', fontWeight: 400 }}>(optionnel)</span></label>
        <input
          type="number"
          min={1}
          value={data.objectifSeancesAutonomes}
          onChange={e => onChange({ objectifSeancesAutonomes: e.target.value })}
          placeholder="ex: 20"
          style={inputStyle}
        />
        <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 4 }}>
          {estModele
            ? 'Nombre de séances que le bénéficiaire devra réaliser seul, une fois ce modèle appliqué.'
            : 'Nombre de séances que le bénéficiaire doit réaliser seul. Affiché comme progression dans son espace bénéficiaire.'}
        </div>
      </div>
      <div>
        <label style={labelStyle}>Message de motivation <span style={{ color: '#94A3B8', fontWeight: 400 }}>(visible par le bénéficiaire)</span></label>
        <textarea
          value={data.messageMotivation}
          onChange={e => onChange({ messageMotivation: e.target.value })}
          rows={2}
          placeholder="ex: Un programme qui va vous mettre en confiance !"
          style={{ ...inputStyle, resize: 'none' }}
        />
        <div style={{ marginTop: 8 }}>
          <BoutonReformulation
            texte={data.messageMotivation}
            onReformule={nouveauTexte => onChange({ messageMotivation: nouveauTexte })}
            identite={participant ? identiteDe(participant) : null}
          />
        </div>
      </div>
    </div>
  );
}
