import { clasificarPeticion, MENSAJE_VER_COMO } from '@/lib/verComo';

/**
 * Candado del modo "Ver como": envuelve `fetch` solo para el backend de la app.
 * Con el modo activo marca cada petición con `x-ver-como: 1` (el servidor rechaza
 * las escrituras que la traen) y cancela las escrituras antes de que salgan.
 * Se instala antes de crear el cliente del backend (primer import de main.tsx).
 */
interface Estado { activo: boolean; bloqueadas: number; enviadas: number; ultimas: string[] }
// El estado vive en `globalThis` para que sea uno solo aunque el módulo se cargue más de una vez.
const G = globalThis as typeof globalThis & { __verComoEstado?: Estado };
const estado: Estado = (G.__verComoEstado ??= { activo: false, bloqueadas: 0, enviadas: 0, ultimas: [] });

export const setVerComoActivo = (activo: boolean) => {
  estado.activo = activo;
  if (activo) { estado.bloqueadas = 0; estado.enviadas = 0; estado.ultimas = []; }
};
export const verComoActivo = () => estado.activo;
/** Escrituras canceladas en el navegador y peticiones de lectura enviadas desde que se activó el modo. */
export const verComoContadores = () => ({ bloqueadas: estado.bloqueadas, lecturas: estado.enviadas, ultimas: [...estado.ultimas] });

const BASE: string = String(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');

const instalar = () => {
  const g = globalThis as typeof globalThis & { __verComoFetch?: boolean; __verComo?: unknown };
  if (g.__verComoFetch || typeof g.fetch !== 'function') return;
  g.__verComoFetch = true;
  g.__verComo = { contadores: verComoContadores, activo: verComoActivo, base: () => BASE };
  const original = g.fetch.bind(g);

  g.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (!estado.activo || !BASE) return original(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(BASE)) return original(input, init);

    const metodo = init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET');
    let ruta = '';
    try { ruta = new URL(url).pathname; } catch { ruta = url.slice(BASE.length); }
    const tipo = clasificarPeticion(metodo, ruta);

    if (tipo === 'ajena') return original(input, init);
    if (tipo === 'escritura') {
      estado.bloqueadas += 1;
      estado.ultimas = [`${metodo.toUpperCase()} ${ruta}`, ...estado.ultimas].slice(0, 20);
      return Promise.resolve(new Response(
        JSON.stringify({ message: MENSAJE_VER_COMO, code: 'VER_COMO', details: null, hint: null }),
        { status: 403, statusText: 'Forbidden', headers: { 'Content-Type': 'application/json' } },
      ));
    }
    estado.enviadas += 1;
    const headers = new Headers(init?.headers ?? (typeof input === 'object' && 'headers' in input ? input.headers : undefined));
    headers.set('x-ver-como', '1');
    return original(input, { ...init, headers });
  };
};

instalar();
