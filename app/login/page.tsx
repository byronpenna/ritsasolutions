'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [challengeSession, setChallengeSession] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setEnviando(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          challengeSession
            ? { username: email.trim(), newPassword, challengeSession }
            : { username: email.trim(), password }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Usuario o contraseña incorrectos');
        return;
      }
      if (data.challenge === 'NEW_PASSWORD_REQUIRED') {
        setChallengeSession(data.challengeSession);
        return;
      }
      const params = new URLSearchParams(window.location.search);
      router.push(params.get('from') || '/');
      router.refresh();
    } catch {
      setError('No se pudo conectar. Intenta de nuevo.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <div className="marca marca-login">
          <span className="marca-punto" />
          Ritsa<span className="marca-sub">Solutions</span>
        </div>
        <p className="login-subtitulo">
          {challengeSession ? 'Es tu primer ingreso: define tu contraseña.' : 'Administración de cuentas de clientes'}
        </p>

        <div className="campo">
          <label htmlFor="loginEmail">Email</label>
          <input
            id="loginEmail"
            type="email"
            autoFocus
            autoComplete="username"
            value={email}
            disabled={!!challengeSession}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        {challengeSession ? (
          <div className="campo">
            <label htmlFor="loginNewPassword">Nueva contraseña</label>
            <input
              id="loginNewPassword"
              type="password"
              autoFocus
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <small>10+ caracteres con mayúscula, minúscula, número y símbolo.</small>
          </div>
        ) : (
          <div className="campo">
            <label htmlFor="loginPassword">Contraseña</label>
            <input
              id="loginPassword"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        )}

        {error && <div className="aviso aviso-error">{error}</div>}

        <button className="btn btn-primario" type="submit" disabled={enviando}>
          {enviando ? 'Entrando…' : challengeSession ? 'Guardar y entrar' : 'Entrar'}
        </button>
      </form>
    </div>
  );
}
