import React, { useEffect, useState } from 'react';
import { importFlyerToEstudiantes, isAllowedFlyerOrigin, isFlyerMessage } from '../../lib/flyerImport';
import { getSubmoduleHref, resolveLegacyRoute } from '../../lib/navigation';

/**
 * Punto de entrada `/`:
 * - Si viene del generador de flyers (`?desde=flyers`), espera el `postMessage`,
 *   guarda el flyer en `est_*` y redirige a `/correos-estudiantes/estudiantes`.
 * - Si trae parámetros legacy (`?modulo=...&sub=...`), redirige a la página real.
 * - Por defecto redirige a `/correos-masivos/suficiencia`.
 */
export const FlyerEntryBridge: React.FC = () => {
  const [waitingFlyer, setWaitingFlyer] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const estudiantesHref = getSubmoduleHref('correos-estudiantes', 'estudiantes');

    if (params.get('desde') === 'flyers' && window.opener) {
      const opener = window.opener as Window;
      setWaitingFlyer(true);

      const timer = window.setTimeout(() => {
        window.removeEventListener('message', onMessage);
        window.location.replace(`${estudiantesHref}?flyer=error`);
      }, 30_000);

      const onMessage = async (event: MessageEvent) => {
        if (event.source !== opener || !isAllowedFlyerOrigin(event.origin) || !isFlyerMessage(event.data)) {
          return;
        }
        window.removeEventListener('message', onMessage);
        window.clearTimeout(timer);
        try {
          const title = await importFlyerToEstudiantes(event.data);
          opener.postMessage({ type: 'uss-flyer-recibido' }, event.origin);
          window.location.replace(`${estudiantesHref}?flyer=ok&title=${encodeURIComponent(title)}`);
        } catch {
          window.location.replace(`${estudiantesHref}?flyer=error`);
        }
      };

      window.addEventListener('message', onMessage);
      opener.postMessage({ type: 'uss-correos-listo' }, '*');
      return () => {
        window.removeEventListener('message', onMessage);
        window.clearTimeout(timer);
      };
    }

    const targetHref = resolveLegacyRoute(params.get('modulo'), params.get('sub'));
    window.location.replace(targetHref);
  }, []);

  if (!waitingFlyer) {
    return null;
  }

  return (
    <div className="flyer-receiving" role="status">
      <strong>Recibiendo el flyer…</strong>
      <span>La imagen se agregará al mensaje de «Envío de correos a estudiantes».</span>
    </div>
  );
};
