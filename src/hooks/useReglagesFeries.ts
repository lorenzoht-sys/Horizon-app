import { useSyncExternalStore } from 'react';
import { ecouterReglagesFeries, reglagesFeries } from '../lib/reglagesFeries';

/** Jours fériés du praticien : son territoire, et ceux où il ne travaille pas. */
export const useReglagesFeries = () => useSyncExternalStore(ecouterReglagesFeries, reglagesFeries);
