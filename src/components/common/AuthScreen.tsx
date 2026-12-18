import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Mail, ShieldCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatAuthError } from '../../lib/auth';
import { BrandMark } from './BrandMark';

interface AuthScreenProps {
  portalTitle?: string;
  portalSubtitle?: string;
  allowEmailAuth?: boolean;
  redirectOnAuth?: boolean;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  portalTitle = 'Welcome to ZINGO',
  portalSubtitle = 'Sign in with your verified Google or email account to continue.',
  allowEmailAuth = true,
  redirectOnAuth = false,
}) => {
  const {
    user,
    authReady,
    roleHomeRoute,
    availablePortals,
    needsEmailVerification,
    loginWithGoogle,
    loginWithEmail,
    registerWithEmail,
    sendResetEmail,
    resendVerification,
    reloadUser,
    logout,
  } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [resetSentMsg, setResetSentMsg] = useState('');

  useEffect(() => {
    if (redirectOnAuth && authReady && user && user.emailVerified) {
      if (availablePortals.length > 1) {
        navigate('/select-role', { replace: true });
      } else {
        navigate(roleHomeRoute, { replace: true });
      }
    }
  }, [redirectOnAuth, authReady, user, availablePortals.length, roleHomeRoute, navigate]);

  const handleGoogle = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      await loginWithGoogle();
      showToast('success', 'Signed in', 'Welcome to ZINGO.');
    } catch (err) {
      const msg = formatAuthError(err);
      setErrorMsg(msg);
      showToast('error', 'Sign-in failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setResetSentMsg('');
    try {
      if (mode === 'login') {
        const loggedUser = await loginWithEmail(email, password);
        if (!loggedUser.emailVerified) {
          showToast('info', 'Verify your email', 'Please click the verification link in your inbox.');
        } else {
          showToast('success', 'Signed in', 'Welcome back to ZINGO.');
        }
      } else {
        if (!displayName.trim()) {
          setErrorMsg('Please enter your full name.');
          setBusy(false);
          return;
        }
        await registerWithEmail(email, password, displayName);
        showToast('success', 'Verification sent', 'Check your inbox to verify your email address.');
      }
    } catch (err) {
      const msg = formatAuthError(err);
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg('');
    setResetSentMsg('');
    if (!email.trim()) {
      setErrorMsg('Enter your email address above first to receive a password reset link.');
      return;
    }
    setResetBusy(true);
    try {
      await sendResetEmail(email.trim());
      setResetSentMsg(`Password reset email sent to ${email.trim()}.`);
      showToast('success', 'Password reset sent', 'Check your inbox to reset your password.');
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setResetBusy(false);
    }
  };

  if (needsEmailVerification && user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9F5] p-4">
        <div className="w-full max-w-md rounded-3xl border border-black/10 bg-white p-8 shadow-sm">
          <BrandMark size="md" />
          <div className="mt-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFD600]/30 text-[#172019]">
            <Mail className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-[#172019]">Verify your email</h1>
          <p className="mt-2 text-sm leading-relaxed text-neutral-600">
            We sent a verification link to <strong className="text-[#172019]">{user.email}</strong>.
            ZINGO requires verified email accounts before accessing orders or dashboards.
          </p>

          <div className="mt-6 space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const verified = await reloadUser();
                  if (verified) {
                    showToast('success', 'Email verified', 'Your account is now active.');
                  } else {
                    showToast('info', 'Not verified yet', 'Please open the link in your email first.');
                  }
                } finally {
                  setBusy(false);
                }
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-4 py-3 text-sm font-semibold text-white hover:bg-[#15803D] disabled:opacity-50"
            >
              <RefreshCw className="h-4 w-4" />
              I have verified my email
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await resendVerification();
                  showToast('success', 'Email resent', 'Check your spam or promotions folder.');
                } catch (err) {
                  showToast('error', 'Could not resend', formatAuthError(err));
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full rounded-xl border border-black/10 px-4 py-2.5 text-sm font-semibold text-[#172019] hover:bg-neutral-50"
            >
              Resend verification email
            </button>

            <button
              type="button"
              onClick={logout}
              className="w-full rounded-xl px-4 py-2 text-xs font-medium text-neutral-500 hover:text-[#172019]"
            >
              Use another account
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#F8F9F5] p-4 sm:p-6">
      <div className="mx-auto w-full max-w-md">
        <Link
          to="/customer"
          className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#172019]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to ZINGO Storefront
        </Link>

        <div className="rounded-3xl border border-black/10 bg-white p-7 sm:p-8 shadow-sm">
          <BrandMark size="md" />
          <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-[#172019]">
            {portalTitle}
          </h1>
          <p className="mt-1.5 text-sm text-neutral-600">{portalSubtitle}</p>

          {errorMsg && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              {errorMsg}
            </div>
          )}

          {resetSentMsg && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              {resetSentMsg}
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={handleGoogle}
            className="mt-6 flex w-full min-h-[48px] items-center justify-center gap-3 rounded-xl border border-black/15 bg-white px-4 py-3 text-sm font-bold text-[#172019] shadow-xs transition-colors hover:bg-neutral-50 disabled:opacity-50"
          >
            <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            Continue with Google
          </button>

          {allowEmailAuth && (
            <>
              <div className="my-5 flex items-center gap-3">
                <span className="h-px flex-1 bg-black/8" />
                <span className="text-xs font-medium text-neutral-400">or with email</span>
                <span className="h-px flex-1 bg-black/8" />
              </div>

              <div className="mb-4 grid grid-cols-2 rounded-xl bg-[#F8F9F5] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg('');
                    setResetSentMsg('');
                  }}
                  className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                    mode === 'login' ? 'bg-white text-[#172019] shadow-xs' : 'text-neutral-500'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setErrorMsg('');
                    setResetSentMsg('');
                  }}
                  className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                    mode === 'signup' ? 'bg-white text-[#172019] shadow-xs' : 'text-neutral-500'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={handleEmailSubmit} className="space-y-3.5">
                {mode === 'signup' && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#172019]">Full Name</label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Rahul Sharma"
                      className="w-full rounded-xl border border-black/12 bg-white px-3.5 py-2.5 text-sm text-[#172019] focus:border-[#16A34A] focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#172019]">Email Address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-xl border border-black/12 bg-white px-3.5 py-2.5 text-sm text-[#172019] focus:border-[#16A34A] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="block text-xs font-semibold text-[#172019]">Password</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        disabled={resetBusy}
                        onClick={handleForgotPassword}
                        className="text-xs font-semibold text-[#16A34A] hover:underline disabled:opacity-50"
                      >
                        {resetBusy ? 'Sending...' : 'Forgot password?'}
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-black/12 bg-white px-3.5 py-2.5 text-sm text-[#172019] focus:border-[#16A34A] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="mt-1 w-full min-h-[44px] rounded-xl bg-[#172019] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-black disabled:opacity-50"
                >
                  {busy ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Register & Verify Email'}
                </button>
              </form>
            </>
          )}

          <div className="mt-6 flex items-center gap-2 rounded-xl bg-[#F8F9F5] px-3.5 py-2.5 text-xs text-neutral-600">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#16A34A]" />
            <span>Protected by Firebase Authentication & verified role access.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
