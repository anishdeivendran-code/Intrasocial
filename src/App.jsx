import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { Bell, BriefcaseBusiness, Camera, ChevronDown, Compass, Home, LogOut, Menu, MessageCircle, Moon, Search, Settings, ShieldCheck, Sun, UserRound, Users, X } from 'lucide-react'
import Avatar from './Avatar'
import AuthScreen from './AuthScreen'
import FeedView from './FeedView'
import { api } from './api'
import { AdminView, ChatView, EmployeesView, ExploreView, NotificationsView, ProfileView, RightRail, SettingsView } from './WorkspaceViews'

const navigation = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'chat', label: 'Messages', icon: MessageCircle },
  { id: 'profile', label: 'My profile', icon: UserRound },
  { id: 'posts', label: 'My posts', icon: BriefcaseBusiness },
  { id: 'photos', label: 'Photos', icon: Camera },
  { id: 'employees', label: 'Employees', icon: Users },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Settings', icon: Settings },
]

export default function App() {
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)
  const [page, setPage] = useState(() => {
    const routeMap = {
      '/admin': 'admin',
      '/chat': 'chat',
      '/explore': 'explore',
      '/profile': 'profile',
      '/posts': 'posts',
      '/photos': 'photos',
      '/employees': 'employees',
      '/notifications': 'notifications',
      '/settings': 'settings',
    }
    return routeMap[window.location.pathname] || 'home'
  })
  const [profileUserId, setProfileUserId] = useState(null)
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [notifications, setNotifications] = useState([])
  const [presenceVersion, setPresenceVersion] = useState(0)
  const [toastState, setToastState] = useState(null)
  const toastTimer = useRef(null)
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('intrasocial-theme') === 'dark')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  const toast = useCallback((message, tone = 'success') => {
    window.clearTimeout(toastTimer.current)
    setToastState({ message, tone, id: Date.now() })
    toastTimer.current = window.setTimeout(() => setToastState(null), 4200)
  }, [])

  useEffect(() => {
    api('/api/auth/me').then((data) => setUser(data.user)).catch(() => setUser(null)).finally(() => setReady(true))
  }, [])
  useEffect(() => {
    function syncRoute() {
      const routePage = window.location.pathname === '/admin' ? 'admin'
        : window.location.pathname === '/chat' ? 'chat'
        : window.location.pathname === '/explore' ? 'explore'
        : window.location.pathname === '/profile' ? 'profile'
        : window.location.pathname === '/posts' ? 'posts'
        : window.location.pathname === '/photos' ? 'photos'
        : window.location.pathname === '/employees' ? 'employees'
        : window.location.pathname === '/notifications' ? 'notifications'
        : window.location.pathname === '/settings' ? 'settings'
        : 'home'
      setPage(routePage)
    }
    window.addEventListener('popstate', syncRoute)
    return () => window.removeEventListener('popstate', syncRoute)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light'
    localStorage.setItem('intrasocial-theme', darkMode ? 'dark' : 'light')
  }, [darkMode])
  useEffect(() => {
    if (user && user.role !== 'admin' && window.location.pathname === '/admin') {
      window.history.replaceState({}, '', '/')
      setPage('home')
    }
  }, [user])
  useEffect(() => {
    if (!user) return undefined
    api('/api/notifications').then((data) => setNotifications(data.notifications)).catch(() => {})
    if (user.demoMode) return undefined
    const socket = io({ withCredentials: true })
    socket.on('notification', (notification) => {
      setNotifications((current) => [notification, ...current.filter((item) => item.id !== notification.id)].slice(0, 50))
      toast(notification.message)
    })
    socket.on('announcement', (announcement) => {
      setPresenceVersion((current) => current + 1)
      toast(`New company announcement: ${announcement.title}`)
    })
    socket.on('presence', () => setPresenceVersion((current) => current + 1))
    return () => socket.disconnect()
  }, [user, toast])

  function selectPage(nextPage) {
    setPage(nextPage)
    const nextPath = nextPage === 'admin' ? '/admin' : nextPage === 'home' ? '/' : `/${nextPage}`
    if (window.location.pathname !== nextPath) window.history.pushState({}, '', nextPath)
    setMobileNavOpen(false)
    if (nextPage !== 'profile') setProfileUserId(null)
    if (nextPage !== 'home' && nextPage !== 'posts' && nextPage !== 'photos') setSearch('')
  }
  function runSearch(event) {
    event.preventDefault()
    setSearch(searchInput.trim())
    setPage('home')
    setMobileNavOpen(false)
  }
  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST' }) }
    catch { /* Local state is cleared even if the network is unavailable. */ }
    setUser(null)
    setNotifications([])
    setPage('home')
    if (window.location.pathname !== '/') window.history.replaceState({}, '', '/')
  }
  async function markNotificationsRead() {
    if (user?.demoMode) return
    try {
      await api('/api/notifications/read', { method: 'POST' })
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() })))
    } catch (error) { toast(error.message, 'error') }
  }

  if (!ready) return <main className="app-loading"><span className="loader" /><span>Opening your workspace</span></main>
  if (!user) return <AuthScreen onLogin={(nextUser) => {
    setUser(nextUser)
    const destination = nextUser.role === 'admin' ? '/admin' : '/dashboard'
    setPage(nextUser.role === 'admin' ? 'admin' : 'home')
    if (window.location.pathname !== destination) window.history.replaceState({}, '', destination)
  }} />
  const unreadCount = notifications.filter((item) => !item.readAt).length
  const activePage = navigation.find((item) => item.id === page)
  const ActiveIcon = activePage?.icon || Home
  const showRightRail = ['home', 'posts', 'photos', 'explore'].includes(page)

  return <div className={`workspace ${mobileNavOpen ? 'nav-open' : ''}`}>
    <header className="topbar">
      <button className="mobile-menu icon-button" type="button" aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'} onClick={() => setMobileNavOpen((current) => !current)}>{mobileNavOpen ? <X /> : <Menu />}</button>
      <button className="top-brand" type="button" onClick={() => selectPage('home')}><span className="brand-mark">i</span><span>intrasocial</span></button>
      <form className="global-search" onSubmit={runSearch}><Search size={17} /><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search people, posts, teams…" aria-label="Search people, posts and teams" />{searchInput && <button type="button" className="clear-search" aria-label="Clear search" onClick={() => { setSearchInput(''); setSearch('') }}><X size={14} /></button>}<span className="search-hint">ENTER</span></form>
      <div className="top-actions">{user.demoMode && <span className="demo-mode-indicator"><i /> DEMO MODE</span>}<button className="icon-button theme-quick" type="button" aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setDarkMode((current) => !current)}>{darkMode ? <Sun /> : <Moon />}</button><button className={`icon-button top-notifications ${page === 'notifications' ? 'current' : ''}`} type="button" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`} onClick={() => selectPage('notifications')}><Bell />{unreadCount > 0 && <span className="notification-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>}</button><button type="button" className="top-user" onClick={() => selectPage('profile')}><Avatar name={user.username} src={user.avatarPath} size="sm" /><span>{user.username.split(' ')[0]}</span><ChevronDown size={14} /></button></div>
    </header>
    <div className="workspace-body">
      <aside className="left-sidebar">
        <div className="sidebar-identity"><Avatar name={user.username} src={user.avatarPath} size="lg" online /><div><strong>{user.username}</strong><span>{user.department || 'Your organization'}</span></div></div>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">{navigation.map((item) => {
          const Icon = item.icon
          return <button type="button" className={`nav-item ${page === item.id ? 'active' : ''}`} key={item.id} onClick={() => selectPage(item.id)}><Icon size={18} /><span>{item.label}</span>{item.id === 'notifications' && unreadCount > 0 && <i className="nav-count">{unreadCount > 9 ? '9+' : unreadCount}</i>}</button>
        })}{user.role === 'admin' && <><div className="sidebar-label admin-nav-label">ADMINISTRATION</div><button type="button" className={`nav-item ${page === 'admin' ? 'active' : ''}`} onClick={() => selectPage('admin')}><ShieldCheck size={18} /><span>Admin dashboard</span></button></>}</nav>
        <div className="sidebar-bottom"><button className="nav-item logout-item" type="button" aria-label={user.demoMode ? 'Exit demo' : 'Log out'} onClick={logout}><LogOut size={18} /><span>{user.demoMode ? 'Exit demo' : 'Log out'}</span></button><div className="sidebar-version"><span className="status-mark" /> {user.demoMode ? 'Sample workspace' : 'Connected to workspace'}</div></div>
      </aside>
      {mobileNavOpen && <button type="button" className="mobile-nav-scrim" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <main className={`content-area ${showRightRail ? 'with-rail' : ''}`}>
        {user.demoMode && <div className="demo-readonly-banner" role="status"><strong>DEMO MODE</strong><span>Session-only sample changes; real employee records are untouched.</span></div>}
        <div className="mobile-page-label"><ActiveIcon size={17} />{page === 'admin' ? 'Admin dashboard' : activePage?.label}</div>
        {page === 'home' && <FeedView user={user} mode="home" search={search} toast={toast} />}
        {page === 'explore' && <ExploreView user={user} toast={toast} onSelectEmployee={(id) => { setProfileUserId(id); setPage('profile') }} />}
        {page === 'chat' && <ChatView user={user} toast={toast} />}
        {page === 'posts' && <FeedView user={user} mode="mine" search={search} toast={toast} />}
        {page === 'photos' && <FeedView user={user} mode="photos" search={search} toast={toast} />}
        {page === 'profile' && <ProfileView user={user} profileUserId={profileUserId} toast={toast} onUserUpdated={setUser} />}
        {page === 'employees' && <EmployeesView toast={toast} search={searchInput} onSelectEmployee={(id) => { setProfileUserId(id); setPage('profile') }} />}
        {page === 'notifications' && <NotificationsView notifications={notifications} onRead={markNotificationsRead} readOnly={user.demoMode} />}
        {page === 'settings' && <SettingsView user={user} darkMode={darkMode} onToggleTheme={() => setDarkMode((current) => !current)} onLogout={logout} />}
        {page === 'admin' && user.role === 'admin' && <AdminView toast={toast} user={user} />}
      </main>
      {showRightRail && <RightRail user={user} presenceVersion={presenceVersion} />}
      <nav className="mobile-tabbar" aria-label="Mobile navigation">{navigation.slice(0, 5).map((item) => { const Icon = item.icon; return <button type="button" className={page === item.id ? 'active' : ''} key={item.id} onClick={() => selectPage(item.id)} aria-label={item.label}><Icon size={19} />{item.id === 'notifications' && unreadCount > 0 && <i />}</button> })}</nav>
      {toastState && <div className={`toast toast-${toastState.tone}`} role="status"><span className="toast-mark" />{toastState.message}<button className="icon-button" type="button" aria-label="Dismiss notification" onClick={() => setToastState(null)}><X size={15} /></button></div>}
    </div>
  </div>
}
