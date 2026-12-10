import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, BriefcaseBusiness, ImagePlus, LockKeyhole, Mail, ShieldCheck, Sparkles, Users, X } from 'lucide-react'
import { api, jsonBody } from './api'

export default function AuthScreen({ onLogin }) {
  const resetToken = new URLSearchParams(window.location.search).get('reset')
  const [mode, setMode] = useState(resetToken ? 'reset' : 'login')
  const [departments, setDepartments] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [databaseUnavailable, setDatabaseUnavailable] = useState(false)
  const [databaseDriver, setDatabaseDriver] = useState('mysql')
  const [demoEnabled, setDemoEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [demoDialogOpen, setDemoDialogOpen] = useState(false)
  const [demoBusyRole, setDemoBusyRole] = useState('')
  const [demoError, setDemoError] = useState('')
  const [approvalStatusToken, setApprovalStatusToken] = useState(() => sessionStorage.getItem('intrasocial-approval-watch') || '')

  useEffect(() => {
    api('/api/departments').then((data) => setDepartments(data)).catch(() => setDepartments([]))
    fetch('/api/health').then((response) => response.json().then((data) => {
      setDatabaseDriver(data.driver || 'mysql')
      setDatabaseUnavailable(!response.ok || data.database !== 'connected')
      setDemoEnabled(Boolean(data.demoEnabled))
    })).catch(() => { setDatabaseUnavailable(true); setDemoEnabled(false) })
  }, [])

  useEffect(() => {
    if (!approvalStatusToken) return undefined
    let active = true
    async function checkApproval() {
      try {
        const data = await api('/api/auth/approval-status', {
          method: 'POST',
          body: jsonBody({ statusToken: approvalStatusToken }),
        })
        if (!active || !['approved', 'rejected', 'disabled'].includes(data.status)) return
        setMode('login')
        setError('')
        setNotice(data.status === 'approved'
          ? 'Your account has been approved! You can now sign in.'
          : data.status === 'rejected'
            ? 'Your account registration was not approved. Contact your organization administrator.'
            : 'Your account is not active. Contact your organization administrator.')
        sessionStorage.removeItem('intrasocial-approval-watch')
        setApprovalStatusToken('')
        window.history.replaceState({}, '', '/')
      } catch (requestError) {
        if (requestError.message.includes('expired') || requestError.message.includes('unavailable')) {
          sessionStorage.removeItem('intrasocial-approval-watch')
          setApprovalStatusToken('')
        }
      }
    }
    checkApproval()
    const timer = window.setInterval(checkApproval, 4000)
    return () => { active = false; window.clearInterval(timer) }
  }, [approvalStatusToken])

  async function submit(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    setBusy(true)
    const form = event.currentTarget
    const values = new FormData(form)
    try {
      if (mode === 'login') {
        const data = await api('/api/auth/login', { method: 'POST', body: jsonBody(Object.fromEntries(values)) })
        onLogin(data.user)
      } else if (mode === 'register') {
        const data = await api('/api/auth/register', { method: 'POST', body: values })
        setMode('login')
        setNotice(data.message)
        if (data.statusToken) {
          sessionStorage.setItem('intrasocial-approval-watch', data.statusToken)
          setApprovalStatusToken(data.statusToken)
        }
        window.history.replaceState({}, '', '/')
        form.reset()
      } else if (mode === 'forgot') {
        const data = await api('/api/auth/forgot-password', { method: 'POST', body: jsonBody({ email: values.get('email') }) })
        setNotice(`${data.message} If email delivery is not configured, contact your platform administrator.`)
      } else {
        const data = await api('/api/auth/reset-password', {
          method: 'POST',
          body: jsonBody({ token: resetToken, password: values.get('password') }),
        })
        setNotice(data.message)
        window.history.replaceState({}, '', window.location.pathname)
        setMode('login')
      }
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  async function signInDemo(role) {
    setDemoBusyRole(role)
    setDemoError('')
    try {
      const data = await api('/api/demo/sign-in', { method: 'POST', body: jsonBody({ role }) })
      setDemoDialogOpen(false)
      onLogin(data.user)
    } catch (requestError) {
      setDemoError(requestError.message)
    } finally {
      setDemoBusyRole('')
    }
  }

  const accountMode = mode === 'login' || mode === 'register'

  return (
    <main className="auth-shell">
      <section className="auth-story">
        <a className="brand-lockup" href="#home" aria-label="IntraSocial home">
          <span className="brand-mark">i</span>
          <span>intrasocial</span>
        </a>
        <div className="story-copy">
          <span className="eyebrow"><span /> YOUR ORGANIZATION, CONNECTED</span>
          <h1>Good work<br /><em>travels together.</em></h1>
          <p>Share progress, celebrate the people behind it, and keep the whole team moving in the same direction.</p>
        </div>
        <div className="story-bottom">
          <div className="story-rule" />
          <p><ShieldCheck size={16} /> A private space for your organization</p>
          <span>INTERNAL NETWORK / 01</span>
        </div>
        <div className="story-shape" aria-hidden="true"><i /><i /><i /></div>
      </section>

      <section className="auth-panel">
        <div className="auth-mobile-brand"><span className="brand-mark">i</span> intrasocial</div>
        <div className="auth-form-wrap">
          {mode === 'forgot' || mode === 'reset' ? (
            <button type="button" className="back-link" onClick={() => setMode('login')}><ArrowLeft size={16} /> Back to sign in</button>
          ) : null}
          {accountMode && (
            <div className="auth-switch" role="tablist" aria-label="Account access">
              <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'selected' : ''} onClick={() => { setMode('login'); setError(''); setNotice('') }}>Sign in</button>
              <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'selected' : ''} onClick={() => { setMode('register'); setError(''); setNotice('') }}>Create account</button>
            </div>
          )}
          <div className="auth-heading">
            <span className="eyebrow">{mode === 'register' ? 'JOIN YOUR TEAM' : mode === 'forgot' || mode === 'reset' ? 'ACCOUNT RECOVERY' : 'WELCOME BACK'}</span>
            <h2>{mode === 'register' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : mode === 'reset' ? 'Choose a new password' : 'Sign in to your workspace'}</h2>
            <p>{mode === 'register' ? 'Your account will be active after an administrator approves it.' : mode === 'forgot' ? 'Enter your work email to request a secure reset link.' : mode === 'reset' ? 'Choose a new password with at least 12 characters.' : 'Use your organization email to continue.'}</p>
          </div>

          {databaseUnavailable && <div className="form-alert error-alert" role="status">{databaseDriver === 'sqlite' ? 'The local SQLite database is unavailable. Check SQLITE_PATH in .env and ensure its folder is writable.' : 'MySQL is not reachable. Start MySQL and verify DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, and DB_NAME in .env.'}</div>}
          {error && <div className="form-alert error-alert" role="alert">{error}</div>}
          {notice && <div className="form-alert success-alert" role="status">{notice}</div>}

          <form className="auth-form" onSubmit={submit} key={mode}>
            {mode === 'register' && <>
              <label>Employee ID<input name="employeeId" required minLength="2" maxLength="40" autoComplete="off" placeholder="e.g. EMP-1042" /></label>
              <label>Display name<input name="username" required minLength="2" maxLength="60" autoComplete="name" placeholder="How teammates know you" /></label>
            </>}
            {mode !== 'reset' && <label>Work email<span className="input-wrap"><Mail size={17} /><input type="email" name="email" required maxLength="190" autoComplete="email" placeholder="you@company.com" /></span></label>}
            {mode === 'register' && <label>Department<span className="input-wrap"><BriefcaseBusiness size={17} /><select name="departmentId" defaultValue=""><option value="">Choose a department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></span></label>}
            {(mode === 'login' || mode === 'register' || mode === 'reset') && <label>{mode === 'reset' ? 'New password' : 'Password'}<span className="input-wrap"><LockKeyhole size={17} /><input type="password" name="password" required minLength={mode === 'login' ? 1 : 12} maxLength="128" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder={mode === 'login' ? 'Enter your password' : 'At least 12 characters'} /></span></label>}
            {mode === 'register' && <label className="file-pick"><input type="file" name="avatar" accept="image/jpeg,image/png,image/webp" /><ImagePlus size={18} /><span>Add a profile photo <small>JPG, PNG or WEBP</small></span><ArrowRight size={16} /></label>}
            {mode === 'login' && <button type="button" className="forgot-link" onClick={() => { setMode('forgot'); setNotice(''); setError('') }}>Forgot password?</button>}
            <button className="button-primary auth-submit" disabled={busy} type="submit">{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Submit for approval' : mode === 'forgot' ? 'Send reset link' : 'Update password'} {!busy && <ArrowRight size={17} />}</button>
          </form>
          {mode === 'login' && demoEnabled && <div className="demo-signin-area">
            <div className="demo-divider"><span>or explore the workspace</span></div>
            <button type="button" className="demo-signin-button" onClick={() => { setDemoError(''); setDemoDialogOpen(true) }}><Sparkles size={16} /> Demo Sign In</button>
          </div>}
          <div className="auth-foot"><span>INTRASOCIAL</span><span>EMPLOYEE NETWORK</span></div>
        </div>
      </section>
      {demoDialogOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !demoBusyRole && setDemoDialogOpen(false)}>
        <section className="modal-panel demo-role-dialog" role="dialog" aria-modal="true" aria-labelledby="demo-role-title">
          <div className="modal-heading"><div><span className="eyebrow">EXPLORE INTRASOCIAL</span><h2 id="demo-role-title">Choose a demo workspace</h2></div><button className="icon-button" type="button" aria-label="Close demo sign in" onClick={() => setDemoDialogOpen(false)} disabled={Boolean(demoBusyRole)}><X size={18} /></button></div>
          <p className="demo-dialog-copy">Try the sample workspace. Demo posts and likes stay in your temporary session and never change employee records.</p>
          {demoError && <div className="form-alert error-alert" role="alert">{demoError}</div>}
          <div className="demo-role-options">
            <button type="button" className="demo-role-option" onClick={() => signInDemo('admin')} disabled={Boolean(demoBusyRole)}>
              <span className="demo-role-icon"><ShieldCheck size={20} /></span><span><strong>Login as Admin</strong><small>{demoBusyRole === 'admin' ? 'Opening demo workspace…' : 'Preview approvals, team settings, and moderation'}</small></span><ArrowRight size={17} />
            </button>
            <button type="button" className="demo-role-option" onClick={() => signInDemo('employee')} disabled={Boolean(demoBusyRole)}>
              <span className="demo-role-icon"><Users size={20} /></span><span><strong>Login as Employee</strong><small>{demoBusyRole === 'employee' ? 'Opening demo workspace…' : 'Explore the feed, directory, and notifications'}</small></span><ArrowRight size={17} />
            </button>
          </div>
          <div className="demo-dialog-foot"><span className="demo-indicator-dot" /> DEMO MODE · SAMPLE DATA ONLY</div>
        </section>
      </div>}
    </main>
  )
}
