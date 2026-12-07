'use client';

import { useState } from 'react';
import { useYo } from '@/components/AppShell';

const REGLAS = [
  { prueba: (p: string) => p.length >= 10, texto: '10 caracteres o más' },
  { prueba: (p: string) => /[a-z]/.test(p), texto: 'una minúscula' },
  { prueba: (p: string) => /[A-Z]/.test(p), texto: 'una mayúscula' },
  { prueba: (p: string) => /\d/.test(p), texto: 'un número' },
  { prueba: (p: string) => /[^A-Za-z0-9]/.test(p), texto: 'un símbolo' },
];

export default function CuentaPage() {
  const { yo } = useYo();
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [enviando, setEnviando] = useState(false);

  const cumple = REGLAS.every((r) => r.prueba(nueva));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setOk('');
    if (!cumple) return setError('La nueva contraseña no cumple todos los requisitos');
    if (nueva !== confirmar) return setError('La confirmación no coincide con la nueva contraseña');
    setEnviando(true);
    try {
      const res = await fetch('/api/auth/cambiar-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actual, nueva }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || 'No se pudo cambiar la contraseña');
      setOk('Contraseña actualizada. Úsala la próxima vez que inicies sesión.');
      setActual('');
      setNueva('');
      setConfirmar('');
    } catch {
      setError('No se pudo conectar. Intenta de nuevo.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Mi cuenta</h1>
          <p className="subtitulo">{yo?.email}</p>
        </div>
      </div>

      <section className="tarjeta tarjeta-angosta">
        <h3>Cambiar contraseña</h3>
        <form className="form-grid" onSubmit={submit}>
          <div className="campo span-2">
            <label htmlFor="pwActual">Contraseña actual</label>
            <input
              id="pwActual"
              type="password"
              autoComplete="current-password"
              value={actual}
              onChange={(e) => setActual(e.target.value)}
            />
          </div>
          <div className="campo span-2">
            <label htmlFor="pwNueva">Nueva contraseña</label>
            <input
              id="pwNueva"
              type="password"
              autoComplete="new-password"
              value={nueva}
              onChange={(e) => setNueva(e.target.value)}
            />
            <ul className="reglas">
              {REGLAS.map((r) => (
                <li key={r.texto} className={nueva && r.prueba(nueva) ? 'regla-ok' : ''}>
                  {r.texto}
                </li>
              ))}
            </ul>
          </div>
          <div className="campo span-2">
            <label htmlFor="pwConfirmar">Confirmar nueva contraseña</label>
            <input
              id="pwConfirmar"
              type="password"
              autoComplete="new-password"
              value={confirmar}
              onChange={(e) => setConfirmar(e.target.value)}
            />
          </div>

          {error && <div className="aviso aviso-error span-2">{error}</div>}
          {ok && <div className="aviso aviso-ok span-2">{ok}</div>}

          <div className="acciones span-2">
            <button type="submit" className="btn btn-primario" disabled={enviando || !actual || !nueva || !confirmar}>
              {enviando ? 'Guardando…' : 'Cambiar contraseña'}
            </button>
          </div>
        </form>
      </section>
    </>
  );
}
