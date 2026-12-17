import { describe, expect, it } from 'vitest';
import { endpointPushAutorise } from './pushEndpoint.js';

describe('endpointPushAutorise (F105)', () => {
  it('accepte les services push des navigateurs', () => {
    for (const e of [
      'https://fcm.googleapis.com/fcm/send/abc:def',
      'https://android.googleapis.com/gcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
      'https://web.push.apple.com/QGx',
      'https://wns2-par02p.notify.windows.com/w/?token=x',
      'https://FCM.googleapis.com/fcm/send/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=AgYAAA%2bq%3d',
    ]) expect(endpointPushAutorise(e), e).toBe(true);
  });

  it('refuse toute autre adresse', () => {
    for (const e of [
      'http://fcm.googleapis.com/fcm/send/abc', // pas https
      'https://fcm.googleapis.com:8443/fcm/send/abc', // port
      'https://user:pass@fcm.googleapis.com/x', // identifiants
      'https://169.254.169.254/latest/meta-data', // métadonnées
      'https://localhost/x',
      'https://10.0.0.5/x',
      'https://fcm.googleapis.com.evil.example/x', // suffixe trompeur
      'https://evilfcm.googleapis.com/x', // n'est pas le nom exact
      'https://notify.windows.com/x', // suffixe sans sous-domaine
      'https://evilnotify.windows.com/x',
      'https://push.example/1',
      'https://api.push.apple.com/3/device/x', // APNs des applications natives, pas du web push
      // Décalage entre new URL() et url.parse (lu par web-push) : l'hôte réellement appelé serait interne.
      'https://169.254.169.254;.notify.windows.com/latest/meta-data',
      'https://10.0.0.5;.notify.windows.com/',
      'https://internal-db%2Ex.notify.windows.com/',
      'https://evil.com".notify.windows.com/',
      "https://evil.com'.notify.windows.com/",
      'https://evil.com{.notify.windows.com/',
      'https:fcm.googleapis.com/x',
      'https://fcm.googleapis.com\\@10.0.0.5/x',
      'https://fcm.googleapis.com /x',
      'https://fcm.googleapis.com./x',
      'file:///etc/passwd',
      'pas une url',
      '',
    ]) expect(endpointPushAutorise(e), e).toBe(false);
    expect(endpointPushAutorise(null)).toBe(false);
    expect(endpointPushAutorise(42)).toBe(false);
    expect(endpointPushAutorise(`https://fcm.googleapis.com/${'a'.repeat(2100)}`)).toBe(false);
  });
});
