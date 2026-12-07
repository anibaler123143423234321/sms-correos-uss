import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { authService, type AuthSession } from '../lib/authService';

interface LoginPageProps {
  onLoginSuccess: (session: AuthSession) => void;
}

const CAMPUS_IMAGE =
  'https://www.aulauss.edu.pe/pluginfile.php/1/theme_snap/loginbgimg/0/A30I8817.JPG';

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await authService.login(email, password);
      if (result.success && result.session) {
        onLoginSuccess(result.session);
      } else {
        setError(result.error || 'Credenciales incorrectas.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      <aside className="login-brand-pane" aria-hidden="true">
        <div
          className="login-bg-photo"
          style={{ backgroundImage: `url('${CAMPUS_IMAGE}')` }}
        />
        <div className="login-bg-scrim" />

        <div className="login-brand-top">
          <div className="login-uss-mark">USS</div>
          <div>
            <strong>Centro de Informática</strong>
            <span>Universidad Señor de Sipán</span>
          </div>
        </div>

        <div className="login-brand-hero">
          <span className="login-badge">Panel administrativo CINF</span>
          <p className="login-brand-title">Gestión de comunicaciones y correos masivos</p>
          <p>
            Inicia sesión con tu cuenta del Panel Administrativo USS para acceder a los módulos y
            cargar automáticamente tu nombre, cargo y firma institucional.
          </p>

          <ul className="login-metrics">
            <li>
              <strong>Acceso unificado</strong>
              <span>Misma cuenta del Panel Admin</span>
            </li>
            <li>
              <strong>Editor visual</strong>
              <span>Formato Word e imágenes</span>
            </li>
            <li>
              <strong>Firma automática</strong>
              <span>Sincronizada a tu perfil</span>
            </li>
          </ul>
        </div>

        <p className="login-brand-foot">
          Chiclayo · centro.informatica@uss.edu.pe
        </p>
      </aside>

      <main id="main-content" className="login-form-pane">
        <article className="login-card">
          <header className="login-mobile-brand">
            <div className="login-uss-mark" aria-hidden="true">USS</div>
            <div>
              <strong>Centro de Informática</strong>
              <span>Panel administrativo</span>
            </div>
          </header>

          <header className="login-heading">
            <div className="login-shield-row">
              <ShieldCheck size={16} aria-hidden="true" />
              <span>Acceso exclusivo para personal autorizado</span>
            </div>
            <h1>Iniciar sesión</h1>
            <p>Usa tu correo institucional y contraseña registrados en el Panel Administrativo.</p>
          </header>

          {error && (
            <div className="login-error" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <form className="login-form" onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="loginEmail">Correo institucional</label>
              <div className="login-input-wrap">
                <Mail size={15} className="login-input-icon" aria-hidden="true" />
                <input
                  id="loginEmail"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="especialista@uss.edu.pe"
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="loginPassword">Contraseña</label>
              <div className="login-input-wrap">
                <Lock size={15} className="login-input-icon" aria-hidden="true" />
                <input
                  id="loginPassword"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  className="login-eye-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn-primary login-submit"
              disabled={loading}
            >
              <span>{loading ? 'Validando credenciales…' : 'Ingresar al panel'}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </form>

          <footer className="login-footnote">
            Las cuentas son administradas desde <strong>Usuarios y roles</strong> del Panel de
            Administración CINF.
          </footer>
        </article>
      </main>
    </div>
  );
};
