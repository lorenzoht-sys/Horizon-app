import { useEffect, useSyncExternalStore } from 'react';
import { ecouterLectureRatee, lectureRatee, oublierLectureRatee } from '../../lib/lectureRatee';

/** Dit que des données manquent à l'écran, au lieu de laisser croire qu'il n'y en a pas (src/lib/lectureRatee.ts). */
export function BandeauLectureRatee() {
  const ratee = useSyncExternalStore(ecouterLectureRatee, lectureRatee);
  useEffect(() => oublierLectureRatee, []);
  if (!ratee) return null;
  return (
    <div role="alert" data-testid="lecture-ratee"
      className="fixed inset-x-0 top-0 flex flex-wrap items-center justify-center gap-x-4 px-4 text-sm font-semibold text-white"
      style={{ zIndex: 9998, background: '#92400E', paddingTop: 'env(safe-area-inset-top)', boxShadow: '0 2px 8px rgba(0,0,0,0.15)' }}>
      <span className="py-1">Des données manquent à l’écran.</span>
      <button type="button" onClick={() => window.location.reload()} className="min-h-[44px] underline underline-offset-2">Recharger</button>
    </div>
  );
}
