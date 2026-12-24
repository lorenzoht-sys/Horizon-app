import { describe, it, expect, vi, beforeEach } from 'vitest';
import { avecSignalement, ecouterLectureRatee, lectureRatee, oublierLectureRatee, signalerLectureRatee } from './lectureRatee';

describe('lectureRatee', () => {
  beforeEach(() => oublierLectureRatee());

  it('une lecture en erreur est signalée, une liste vide non', () => {
    expect(avecSignalement({ data: [], error: null })).toEqual({ data: [], error: null });
    expect(lectureRatee()).toBe(false);
    avecSignalement({ data: null, error: { message: 'réseau' } });
    expect(lectureRatee()).toBe(true);
  });

  it('prévient une seule fois, et oublie à la sortie', () => {
    const rappel = vi.fn();
    const arreter = ecouterLectureRatee(rappel);
    signalerLectureRatee();
    signalerLectureRatee();
    expect(rappel).toHaveBeenCalledTimes(1);
    oublierLectureRatee();
    expect(lectureRatee()).toBe(false);
    arreter();
    signalerLectureRatee();
    expect(rappel).toHaveBeenCalledTimes(2);
  });
});
