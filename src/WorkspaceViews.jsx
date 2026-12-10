import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { ArrowUpRight, Cake, Check, ChevronRight, CircleUserRound, ImagePlus, Megaphone, MessageCircle, Plus, Search, Send, ShieldCheck, Trash2, Users, X } from 'lucide-react'
import Avatar from './Avatar'
import FeedView from './FeedView'
import { api, formatDate, jsonBody } from './api'

export function RightRail({ user, presenceVersion }) {
  const [announcements, setAnnouncements] = useState([])
  const [birthdays, setBirthdays] = useState([])
  const [active, setActive] = useState([])
  useEffect(() => {
    Promise.all([api('/api/announcements'), api('/api/people/birthdays'), api('/api/people/active')])
      .then(([noticeData, birthdayData, activeData]) => {
        setAnnouncements(noticeData.announcements.slice(0, 3))
        setBirthdays(birthdayData.birthdays)
        setActive(activeData.users)
      }).catch(() => {})
  }, [user.id, presenceVersion])
  return <aside className="right-rail">
    <section className="rail-block"><div className="rail-heading"><h2>Company notes</h2><Megaphone size={16} /></div>
      {announcements.length ? announcements.map((item) => <article className="rail-announcement" key={item.id}><span>{formatDate(item.createdAt)}</span><strong>{item.title}</strong><p>{item.body}</p></article>) : <div className="rail-empty">No announcements posted.</div>}
    </section>
    <section className="rail-block"><div className="rail-heading"><h2>Birthdays</h2><Cake size={16} /></div>
      {birthdays.length ? birthdays.map((person) => <div className="rail-person" key={person.id}><Avatar name={person.username} src={person.avatarPath} size="sm" /><div><strong>{person.username}</strong><span>{person.birthdayLabel}</span></div></div>) : <div className="rail-empty">No birthdays coming up this month.</div>}
    </section>
    <section className="rail-block"><div className="rail-heading"><h2>Around the office</h2><span className="live-label"><i /> LIVE</span></div>
      {active.length ? active.slice(0, 6).map((person) => <div className="rail-person" key={person.id}><Avatar name={person.username} src={person.avatarPath} size="sm" online /><div><strong>{person.username}</strong><span>{person.department || 'Team member'}</span></div></div>) : <div className="rail-empty">You’re the first one here. More teammates will appear as they sign in.</div>}
    </section>
    <footer className="rail-footer">INTRASOCIAL <span>·</span> INTERNAL NETWORK</footer>
  </aside>
}

export function ProfileView({ user, profileUserId, toast, onUserUpdated }) {
  const [profile, setProfile] = useState(null)
  const [departments, setDepartments] = useState([])
  const [editing, setEditing] = useState(false)
  const [showPhotos, setShowPhotos] = useState(false)
  const [loading, setLoading] = useState(true)
  const [followBusy, setFollowBusy] = useState(false)
  const ownProfile = !profileUserId || Number(profileUserId) === Number(user.id)

  useEffect(() => {
    setLoading(true)
    Promise.all([api(`/api/users/${profileUserId || user.id}`), api('/api/departments')])
      .then(([data, departmentData]) => { setProfile(data); setDepartments(departmentData) })
      .catch((error) => toast(error.message, 'error')).finally(() => setLoading(false))
  }, [profileUserId, user.id, toast])

  async function saveProfile(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      const data = await api('/api/users/me', { method: 'PATCH', body: form })
      onUserUpdated(data.user)
      setProfile((current) => ({ ...current, user: { ...current.user, ...data.user } }))
      setEditing(false)
      toast('Profile updated.')
    } catch (error) { toast(error.message, 'error') }
  }
  async function toggleFollow() {
    if (!profile || followBusy) return
    setFollowBusy(true)
    try {
      const method = profile.user.isFollowing ? 'DELETE' : 'POST'
      const result = await api(`/api/users/${profile.user.id}/follow`, { method })
      setProfile((current) => ({ ...current, user: { ...current.user, isFollowing: result.following, followerCount: result.followerCount } }))
      toast(result.following ? 'You are now following this teammate.' : 'You unfollowed this teammate.')
    } catch (error) { toast(error.message, 'error') }
    finally { setFollowBusy(false) }
  }
  if (loading) return <div className="feed-loading"><span className="loader" /> Loading profile</div>
  if (!profile) return null

  return <section className="profile-view">
    <div className="profile-cover" style={profile.user.coverPath ? { backgroundImage: `linear-gradient(90deg, rgba(20,42,49,.55), rgba(20,42,49,.08)), url(${profile.user.coverPath})` } : undefined}>
      <span className="cover-kicker">PEOPLE / PROFILE</span>
      {ownProfile && !user.demoMode && <button className="cover-edit" type="button" onClick={() => setEditing(true)}><CircleUserRound size={16} /> Edit profile</button>}
    </div>
    <div className="profile-intro panel"><Avatar name={profile.user.username} src={profile.user.avatarPath} size="xl" /><div className="profile-identity"><h1>{profile.user.username}</h1><p>{profile.user.designation || 'Team member'}{profile.user.department && ` · ${profile.user.department}`}</p><span>Employee ID {profile.user.employeeId}</span></div>{!ownProfile && !user.demoMode && <button className={profile.user.isFollowing ? 'button-secondary' : 'button-primary'} type="button" disabled={followBusy} onClick={toggleFollow}>{profile.user.isFollowing ? 'Following' : 'Follow'}</button>}<div className="profile-counts"><div><strong>{profile.posts.length}</strong><span>POSTS</span></div><div><strong>{profile.user.followerCount ?? 0}</strong><span>FOLLOWERS</span></div><div><strong>{profile.user.followingCount ?? 0}</strong><span>FOLLOWING</span></div></div></div>
    <div className="profile-columns"><div className="profile-about panel"><div className="section-heading"><h2>About</h2>{ownProfile && !user.demoMode && <button className="text-button" type="button" onClick={() => setEditing(true)}>Edit details</button>}</div><p>{profile.user.bio || 'This teammate has not added a bio yet.'}</p><div className="profile-detail"><span>Department</span><strong>{profile.user.department || 'Not set'}</strong></div><div className="profile-detail"><span>Designation</span><strong>{profile.user.designation || 'Not set'}</strong></div><div className="profile-detail"><span>Birthday</span><strong>{profile.user.birthday ? new Date(`${profile.user.birthday.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric' }) : 'Not shared'}</strong></div></div>
      <div className="profile-posts"><div className="section-heading"><h2>{showPhotos ? 'Photos' : ownProfile ? 'Your updates' : `${profile.user.username.split(' ')[0]}’s updates`}</h2><button className="text-button" type="button" onClick={() => setShowPhotos((current) => !current)}>{showPhotos ? 'View posts' : 'View photos'} <ArrowUpRight size={14} /></button></div>
        {showPhotos ? <div className="profile-photo-grid">{profile.posts.flatMap((post) => post.images).length ? profile.posts.flatMap((post) => post.images).map((image) => <a key={image.id} href={image.imagePath} target="_blank" rel="noreferrer" aria-label={`Open ${image.originalName || 'media'}`}>{image.mimeType === 'video/mp4' ? <video src={image.imagePath} muted /> : <img src={image.imagePath} alt={image.originalName || 'Shared photo'} loading="lazy" />}</a>) : <div className="empty-state panel"><p>No photos shared yet.</p></div>}</div> : ownProfile ? <FeedView user={user} mode="mine" search="" toast={toast} title="" /> : <div className="profile-other-posts">{profile.posts.length ? profile.posts.map((post) => <div className="profile-mini-post" key={post.id}><span>{formatDate(post.createdAt)}</span><p>{post.body || 'Shared a photo'}</p>{post.images[0] && (post.images[0].mimeType === 'video/mp4' ? <video src={post.images[0].imagePath} controls /> : <img src={post.images[0].imagePath} alt={post.images[0].originalName || 'Shared photo'} />)}</div>) : <div className="empty-state panel"><p>No updates shared yet.</p></div>}</div>}
      </div>
    </div>
    {editing && <div className="modal-backdrop"><form className="modal-panel profile-edit-modal" onSubmit={saveProfile}><div className="modal-heading"><div><span className="eyebrow">YOUR DETAILS</span><h2>Edit profile</h2></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setEditing(false)}><X /></button></div>
      <label>Display name<input name="username" required minLength="2" maxLength="60" defaultValue={profile.user.username} /></label><label>Department<select name="departmentId" defaultValue={profile.user.departmentId || ''}><option value="">No department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label><label>Designation<input name="designation" maxLength="120" defaultValue={profile.user.designation || ''} /></label><label>Bio<textarea name="bio" maxLength="500" rows="3" defaultValue={profile.user.bio || ''} /></label><label>Birthday<input type="date" name="birthday" defaultValue={profile.user.birthday?.slice(0, 10) || ''} /></label><div className="profile-file-row"><label className="file-pick compact-file"><input type="file" name="avatar" accept="image/jpeg,image/png,image/webp" /><ImagePlus size={16} /><span>Profile photo</span></label><label className="file-pick compact-file"><input type="file" name="cover" accept="image/jpeg,image/png,image/webp" /><ImagePlus size={16} /><span>Cover image</span></label></div><div className="modal-actions"><button className="button-secondary" type="button" onClick={() => setEditing(false)}>Cancel</button><button className="button-primary" type="submit">Save profile</button></div>
    </form></div>}
  </section>
}

export function EmployeesView({ toast, onSelectEmployee, search }) {
  const [people, setPeople] = useState([])
  const [departments, setDepartments] = useState([])
  const [departmentId, setDepartmentId] = useState('')
  const [query, setQuery] = useState(search || '')
  const [loading, setLoading] = useState(true)
  useEffect(() => { api('/api/departments').then(setDepartments).catch(() => {}) }, [])
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLoading(true)
      const params = new URLSearchParams()
      if (query.trim()) params.set('q', query.trim())
      if (departmentId) params.set('departmentId', departmentId)
      api(`/api/users?${params}`).then((data) => setPeople(data.users)).catch((error) => toast(error.message, 'error')).finally(() => setLoading(false))
    }, 160)
    return () => window.clearTimeout(timer)
  }, [query, departmentId, toast])
  return <section className="employees-view"><div className="page-title-row"><div><span className="eyebrow">YOUR PEOPLE</span><h1>Employees</h1></div><span className="result-count">{people.length} teammates</span></div><div className="employee-filters panel"><label className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, role or keyword" /></label><select aria-label="Filter by department" value={departmentId} onChange={(event) => setDepartmentId(event.target.value)}><option value="">All departments</option>{departments.map((department) => <option value={department.id} key={department.id}>{department.name}</option>)}</select></div>
    {loading ? <div className="feed-loading"><span className="loader" /> Finding teammates</div> : people.length ? <div className="employee-grid">{people.map((person) => <button type="button" className="employee-card panel" key={person.id} onClick={() => onSelectEmployee(person.id)}><Avatar name={person.username} src={person.avatarPath} size="lg" /><strong>{person.username}</strong><span>{person.designation || 'Team member'}</span><small>{person.department || `Employee ${person.employeeId}`}</small><i className="employee-arrow"><ChevronRight size={16} /></i></button>)}</div> : <div className="empty-state panel"><Users /><h2>No teammates found</h2><p>Try a different search or department.</p></div>}
  </section>
}

export function ExploreView({ user, toast, onSelectEmployee }) {
  const [search, setSearch] = useState('')
  const [people, setPeople] = useState([])
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLoading(true)
      const params = new URLSearchParams()
      if (search.trim()) params.set('q', search.trim())
      api(`/api/users?${params}`).then((data) => setPeople(data.users)).catch((error) => toast(error.message, 'error')).finally(() => setLoading(false))
    }, 160)
    return () => window.clearTimeout(timer)
  }, [search, toast])
  return <section className="explore-view">
    <div className="page-title-row"><div><span className="eyebrow">DISCOVER YOUR TEAM</span><h1>Explore</h1></div></div>
    <label className="search-box explore-search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search people, posts, or #hashtags" aria-label="Search people, posts and hashtags" /></label>
    <div className="section-heading explore-section-heading"><h2>People</h2><span>{people.length} teammates</span></div>
    {loading ? <div className="feed-loading"><span className="loader" /> Finding teammates</div> : people.length ? <div className="employee-grid">{people.map((person) => <button type="button" className="employee-card panel" key={person.id} onClick={() => onSelectEmployee(person.id)}><Avatar name={person.username} src={person.avatarPath} size="lg" /><strong>{person.username}</strong><span>{person.designation || 'Team member'}</span><small>{person.department || `Employee ${person.employeeId}`}</small></button>)}</div> : <p className="empty-comments">No teammates match that search.</p>}
    <FeedView user={user} mode="explore" search={search} toast={toast} title="Trending posts" />
  </section>
}

export function ChatView({ user, toast }) {
  const [conversations, setConversations] = useState([])
  const [people, setPeople] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [partner, setPartner] = useState(null)
  const [messages, setMessages] = useState([])
  const [body, setBody] = useState('')
  const [media, setMedia] = useState(null)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [onlineIds, setOnlineIds] = useState([])
  const endRef = useRef(null)

  const refreshConversations = useCallback(() => {
    api('/api/conversations').then((data) => setConversations(data.conversations)).catch((error) => toast(error.message, 'error'))
  }, [toast])

  useEffect(() => {
    Promise.all([api('/api/conversations'), api('/api/users')])
      .then(([conversationData, peopleData]) => {
        setConversations(conversationData.conversations)
        setPeople(peopleData.users)
        if (!activeId) {
          const firstId = conversationData.conversations[0]?.partnerId || peopleData.users.find((person) => Number(person.id) !== Number(user.id))?.id
          if (firstId) setActiveId(Number(firstId))
        }
      })
      .catch((error) => toast(error.message, 'error'))
      .finally(() => setLoading(false))
  }, [activeId, toast, user.id])

  useEffect(() => {
    if (!activeId) return
    setLoading(true)
    api(`/api/conversations/${activeId}/messages`).then((data) => {
      setPartner(data.partner)
      setMessages(data.messages)
      setConversations((current) => current.map((item) => Number(item.partnerId) === Number(activeId) ? { ...item, unreadCount: 0 } : item))
      if (!user.demoMode) api(`/api/conversations/${activeId}/read`, { method: 'POST' }).catch(() => {})
    }).catch((error) => toast(error.message, 'error')).finally(() => setLoading(false))
  }, [activeId, toast, user.demoMode])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  useEffect(() => {
    if (user.demoMode) return undefined
    const socket = io({ withCredentials: true })
    socket.on('presence', (ids) => setOnlineIds(ids.map(Number)))
    socket.on('message', (message) => {
      if (Number(message.senderId) === Number(activeId) || Number(message.recipientId) === Number(activeId)) {
        setMessages((current) => current.some((item) => item.id === message.id) ? current : [...current, message])
        if (Number(message.senderId) === Number(activeId)) api(`/api/conversations/${activeId}/read`, { method: 'POST' }).catch(() => {})
      }
      refreshConversations()
    })
    return () => socket.disconnect()
  }, [activeId, refreshConversations, user.demoMode])

  async function sendMessage(event) {
    event.preventDefault()
    if (!activeId || (!body.trim() && !media)) return
    setSending(true)
    try {
      let data
      if (media && !user.demoMode) {
        const form = new FormData()
        if (body.trim()) form.append('body', body.trim())
        form.append('media', media)
        data = await api(`/api/conversations/${activeId}/messages`, { method: 'POST', body: form })
      } else {
        data = await api(`/api/conversations/${activeId}/messages`, { method: 'POST', body: jsonBody({ body: body.trim() }) })
      }
      setMessages((current) => [...current, data.message])
      setBody('')
      setMedia(null)
      refreshConversations()
    } catch (error) { toast(error.message, 'error') }
    finally { setSending(false) }
  }

  const conversationPartners = people.filter((person) => Number(person.id) !== Number(user.id)).map((person) => {
    const conversation = conversations.find((item) => Number(item.partnerId) === Number(person.id))
    return conversation ? { ...person, ...conversation } : person
  })
  const partnerName = partner?.username || conversationPartners.find((person) => Number(person.id) === Number(activeId))?.username || 'Conversation'

  return <section className="chat-view">
    <div className="page-title-row"><div><span className="eyebrow">DIRECT MESSAGES</span><h1>Messages</h1></div></div>
    <div className="chat-layout panel">
      <aside className="conversation-list">
        <div className="conversation-heading"><strong>Chats</strong><span>{conversationPartners.length}</span></div>
        {loading && !conversationPartners.length ? <div className="inline-loading">Loading chats…</div> : conversationPartners.map((person) => <button type="button" className={`conversation-row ${Number(person.id || person.partnerId) === Number(activeId) ? 'active' : ''}`} key={person.id || person.partnerId} onClick={() => setActiveId(Number(person.id || person.partnerId))}>
          <span className="conversation-avatar"><Avatar name={person.username || person.partnerName} src={person.avatarPath || person.partnerAvatar} size="md" />{onlineIds.includes(Number(person.id || person.partnerId)) && <i className="online-dot" />}</span>
          <span className="conversation-summary"><strong>{person.username || person.partnerName}</strong><small>{person.lastMessage || person.designation || 'Start a conversation'}</small></span>
          {Number(person.unreadCount) > 0 && <i className="conversation-unread">{person.unreadCount}</i>}
        </button>)}
      </aside>
      <div className="chat-thread">
        <header className="chat-thread-header"><Avatar name={partnerName} src={partner?.avatar_path || partner?.avatarPath} size="sm" /><div><strong>{partnerName}</strong><span>{onlineIds.includes(Number(activeId)) ? 'Online' : 'Offline'}</span></div></header>
        <div className="chat-messages">
          {loading ? <div className="inline-loading">Loading messages…</div> : messages.length ? messages.map((message) => <div className={`chat-message ${Number(message.senderId) === Number(user.id) ? 'mine' : ''}`} key={message.id}>{message.body && <p>{message.body}</p>} {message.mediaPath && (message.mediaType === 'video/mp4' ? <video src={message.mediaPath} controls /> : <img src={message.mediaPath} alt="Shared attachment" />)}<time>{formatDate(message.createdAt)}</time></div>) : <div className="empty-chat"><MessageCircle /><strong>No messages yet</strong><p>Send the first message to start chatting.</p></div>}
          <div ref={endRef} />
        </div>
        <form className="chat-composer" onSubmit={sendMessage}>
          {!user.demoMode && <label className="chat-media-button" aria-label="Attach photo or video"><ImagePlus size={18} /><input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" onChange={(event) => setMedia(event.target.files?.[0] || null)} /></label>}
          {media && <span className="chat-media-name">{media.name}<button type="button" aria-label="Remove attachment" onClick={() => setMedia(null)}><X size={13} /></button></span>}
          <input value={body} onChange={(event) => setBody(event.target.value)} maxLength={5000} placeholder="Write a message…" aria-label="Message" />
          <button type="submit" disabled={sending || (!body.trim() && !media)} aria-label="Send message"><Send size={17} /></button>
        </form>
      </div>
    </div>
  </section>
}

export function NotificationsView({ notifications, onRead, readOnly = false }) {
  const unread = notifications.filter((item) => !item.readAt).length
  return <section className="notifications-view"><div className="page-title-row"><div><span className="eyebrow">STAY IN THE LOOP</span><h1>Notifications</h1></div>{unread > 0 && !readOnly && <button className="button-secondary" type="button" onClick={onRead}>Mark all read</button>}</div>
    {notifications.length ? <div className="notification-list panel">{notifications.map((item) => <article className={`notification-row ${item.readAt ? '' : 'unread'}`} key={item.id}><Avatar name={item.actorName || 'IntraSocial'} src={item.actorAvatar} size="md" /><div><p>{item.message}</p><span>{formatDate(item.createdAt)}</span></div>{!item.readAt && <i className="unread-dot" aria-label="Unread" />}</article>)}</div> : <div className="empty-state panel"><div className="empty-icon"><Check /></div><h2>You’re all caught up</h2><p>Likes, comments and announcements will appear here.</p></div>}
  </section>
}

export function SettingsView({ user, darkMode, onToggleTheme, onLogout }) {
  return <section className="settings-view"><div className="page-title-row"><div><span className="eyebrow">MAKE IT YOURS</span><h1>Settings</h1></div></div><div className="settings-section panel"><div className="settings-heading"><div><h2>Appearance</h2><p>Choose the display that works best for you.</p></div><button type="button" className={`toggle ${darkMode ? 'on' : ''}`} role="switch" aria-checked={darkMode} onClick={onToggleTheme}><span /></button></div><div className="settings-choice"><span className="theme-swatch light-swatch" /> Light mode <i>{!darkMode ? 'Selected' : ''}</i></div><div className="settings-choice"><span className="theme-swatch dark-swatch" /> Dark mode <i>{darkMode ? 'Selected' : ''}</i></div></div><div className="settings-section panel"><div className="settings-heading"><div><h2>Account</h2><p>Signed in as {user.email}</p></div><ShieldCheck size={22} /></div><div className="settings-choice"><span>Employee ID</span><strong>{user.employeeId}</strong></div><div className="settings-choice"><span>Role</span><strong>{user.role === 'admin' ? 'Administrator' : 'Employee'}</strong></div></div><div className="settings-section panel settings-danger"><div><h2>{user.demoMode ? 'Exit demo' : 'Sign out'}</h2><p>End your current session on this device.</p></div><button className="button-secondary" type="button" onClick={onLogout}>{user.demoMode ? 'Exit demo' : 'Log out'}</button></div></section>
}

export function AdminView({ toast, user }) {
  const demoMode = Boolean(user?.demoMode)
  const [summary, setSummary] = useState(null)
  const [status, setStatus] = useState('pending')
  const [employees, setEmployees] = useState([])
  const [departments, setDepartments] = useState([])
  const [announcements, setAnnouncements] = useState([])
  const [posts, setPosts] = useState([])
  const [departmentName, setDepartmentName] = useState('')
  const [settings, setSettings] = useState({ registrationOpen: true, companyName: 'IntraSocial', smtpConfigured: false })
  const [announcementForm, setAnnouncementForm] = useState({ title: '', body: '' })
  const [approvalEmailWarning, setApprovalEmailWarning] = useState('')

  const refresh = useCallback(async () => {
    try {
      const [summaryData, userData, departmentData, announcementData, feedData, settingsData] = await Promise.all([
        api('/api/admin/summary'), api(`/api/admin/users?status=${status}`), api('/api/admin/departments'), api('/api/announcements'), api('/api/feed?limit=20'), api('/api/admin/settings'),
      ])
      setSummary(summaryData)
      setEmployees(userData.users)
      setDepartments(departmentData.departments)
      setAnnouncements(announcementData.announcements)
      setPosts(feedData.posts)
      setSettings(settingsData)
    } catch (error) { toast(error.message, 'error') }
  }, [status, toast])
  useEffect(() => { refresh() }, [refresh])

  async function setUserStatus(id, nextStatus) {
    try {
      if (status === 'pending') {
        const data = await api(`/api/admin/users/${id}/approval`, {
          method: 'POST',
          body: jsonBody({ action: nextStatus === 'approved' ? 'approve' : 'reject' }),
        })
        setApprovalEmailWarning(data.warning || '')
        toast(data.status === 'approved' ? 'Account Approved successfully.' : 'Account rejected.')
      } else {
        await api(`/api/admin/users/${id}/status`, { method: 'PATCH', body: jsonBody({ status: nextStatus }) })
        toast(`Account ${nextStatus}.`)
      }
      await refresh()
    }
    catch (error) { toast(error.message, 'error') }
  }
  async function removeEmployee(employee) {
    if (!window.confirm(`Permanently delete ${employee.username} and their posts?`)) return
    try { await api(`/api/admin/users/${employee.id}`, { method: 'DELETE' }); toast('Employee account deleted.'); refresh() }
    catch (error) { toast(error.message, 'error') }
  }
  async function addDepartment(event) {
    event.preventDefault()
    try { await api('/api/admin/departments', { method: 'POST', body: jsonBody({ name: departmentName }) }); setDepartmentName(''); toast('Department added.'); refresh() }
    catch (error) { toast(error.message, 'error') }
  }
  async function removeDepartment(id) {
    if (!window.confirm('Delete this department? Employee profiles will keep their other information.')) return
    try { await api(`/api/admin/departments/${id}`, { method: 'DELETE' }); toast('Department deleted.'); refresh() }
    catch (error) { toast(error.message, 'error') }
  }
  async function createAnnouncement(event) {
    event.preventDefault()
    try { await api('/api/admin/announcements', { method: 'POST', body: jsonBody(announcementForm) }); setAnnouncementForm({ title: '', body: '' }); toast('Announcement published.'); refresh() }
    catch (error) { toast(error.message, 'error') }
  }
  async function removeAnnouncement(announcement) {
    if (!window.confirm(`Delete “${announcement.title}”?`)) return
    try { await api(`/api/admin/announcements/${announcement.id}`, { method: 'DELETE' }); setAnnouncements((current) => current.filter((item) => item.id !== announcement.id)); toast('Announcement deleted.') }
    catch (error) { toast(error.message, 'error') }
  }
  async function deletePost(post) {
    if (!window.confirm('Remove this post from the organization feed?')) return
    try { await api(`/api/admin/posts/${post.id}`, { method: 'DELETE' }); setPosts((current) => current.filter((item) => item.id !== post.id)); toast('Post removed.') }
    catch (error) { toast(error.message, 'error') }
  }
  async function saveSettings(event) {
    event.preventDefault()
    try { const data = await api('/api/admin/settings', { method: 'PATCH', body: jsonBody(settings) }); setSettings(data.settings); toast('Platform settings saved.') }
    catch (error) { toast(error.message, 'error') }
  }

  return <section className="admin-view"><div className="page-title-row"><div><span className="eyebrow">PLATFORM CONTROL</span><h1>Admin dashboard</h1></div><span className="admin-badge"><ShieldCheck size={14} /> ADMIN</span></div>
    {demoMode && <div className="demo-readonly-banner" role="status"><strong>PREVIEW ONLY</strong><span>Admin controls are disabled in demo mode.</span></div>}
    {summary && <div className="stat-grid">{[['Employees', summary.employees], ['Pending approval', summary.pending], ['Posts', summary.posts], ['Images', summary.images]].map(([label, count]) => <div className="stat-card panel" key={label}><span>{label}</span><strong>{count}</strong><i>{label === 'Pending approval' ? 'Needs attention' : 'Organization total'}</i></div>)}</div>}
    <div className="admin-columns"><div className="admin-main-column">
      <section className="admin-section panel"><div className="section-heading"><div><h2>{status === 'pending' ? 'Pending approvals' : status === 'approved' ? 'Approved employees' : `Employee accounts · ${status}`}</h2><p>{status === 'pending' ? 'Review new employee registrations.' : 'View registration and account approval details.'}</p></div><select aria-label="Account status filter" value={status} onChange={(event) => setStatus(event.target.value)}><option value="pending">Pending approvals</option><option value="approved">Approved employees</option><option value="rejected">Rejected</option><option value="disabled">Disabled</option></select></div>
        {approvalEmailWarning && <p className="admin-email-warning" role="status">{approvalEmailWarning}</p>}
        {employees.length ? <div className="admin-user-list">{employees.map((employee) => <div className="admin-user-row" key={employee.id}><Avatar name={employee.username} size="sm" /><div className="admin-user-info"><strong>{employee.username}</strong><span>{employee.employeeId} · {employee.email}</span><small>Status: {employee.status} · Registered {formatDate(employee.createdAt)}{employee.approvedAt ? ` · Approved ${formatDate(employee.approvedAt)}${employee.approvedByName ? ` by ${employee.approvedByName}` : ''}` : ''}</small></div>{status === 'pending' ? <><button className="icon-button approve-icon" type="button" title="Approve account" aria-label="Approve account" onClick={() => setUserStatus(employee.id, 'approved')} disabled={demoMode}><Check size={18} /></button><button className="icon-button reject-icon" type="button" title="Reject account" aria-label="Reject account" onClick={() => setUserStatus(employee.id, 'rejected')} disabled={demoMode}><X size={18} /></button></> : <><select aria-label={`Set status for ${employee.username}`} value={status} onChange={(event) => setUserStatus(employee.id, event.target.value)} disabled={demoMode}><option value="approved">Approved</option><option value="disabled">Disabled</option><option value="rejected">Rejected</option></select><button className="icon-button reject-icon" type="button" aria-label={`Delete ${employee.username}`} title="Delete employee" onClick={() => removeEmployee(employee)} disabled={demoMode}><Trash2 size={15} /></button></>}</div>)}</div> : <p className="admin-empty">No {status} accounts.</p>}
      </section>
      <section className="admin-section panel"><div className="section-heading"><div><h2>Company announcements</h2><p>Publish an update to everyone in the organization.</p></div><Megaphone size={19} /></div><form className="announcement-form" onSubmit={createAnnouncement}><input required minLength="3" maxLength="180" value={announcementForm.title} onChange={(event) => setAnnouncementForm((current) => ({ ...current, title: event.target.value }))} placeholder="Announcement title" disabled={demoMode} /><textarea required maxLength="5000" rows="3" value={announcementForm.body} onChange={(event) => setAnnouncementForm((current) => ({ ...current, body: event.target.value }))} placeholder="Write your update…" disabled={demoMode} /><button className="button-primary button-small" type="submit" disabled={demoMode}>Publish announcement <ArrowUpRight size={15} /></button></form>{announcements.slice(0, 4).map((item) => <div className="announcement-admin-row" key={item.id}><span>{formatDate(item.createdAt)}</span><strong>{item.title}</strong><button className="icon-button" type="button" aria-label={`Delete ${item.title}`} onClick={() => removeAnnouncement(item)} disabled={demoMode}><Trash2 size={14} /></button></div>)}</section>
      <section className="admin-section panel"><div className="section-heading"><div><h2>Feed moderation</h2><p>Review recent organization posts.</p></div><Users size={19} /></div>{posts.length ? posts.slice(0, 8).map((post) => <div className="moderation-row" key={post.id}><Avatar name={post.username} src={post.avatarPath} size="sm" /><div><strong>{post.username}</strong><p>{post.body || 'Image post'}</p></div><button className="icon-button reject-icon" type="button" aria-label="Remove post" onClick={() => deletePost(post)} disabled={demoMode}><Trash2 size={16} /></button></div>) : <p className="admin-empty">No posts to review.</p>}</section>
    </div><div className="admin-side-column">
      <section className="admin-section panel"><div className="section-heading"><div><h2>Departments</h2><p>Organize your directory.</p></div></div><form className="department-form" onSubmit={addDepartment}><input value={departmentName} onChange={(event) => setDepartmentName(event.target.value)} required minLength="2" maxLength="100" placeholder="New department" disabled={demoMode} /><button className="icon-button" aria-label="Add department" type="submit" disabled={demoMode}><Plus size={18} /></button></form><div className="department-list">{departments.map((department) => <div key={department.id}><span>{department.name}</span><button className="icon-button" type="button" aria-label={`Delete ${department.name}`} onClick={() => removeDepartment(department.id)} disabled={demoMode}><Trash2 size={15} /></button></div>)}</div></section>
      <section className="admin-section panel"><div className="section-heading"><div><h2>Platform settings</h2><p>Organization-wide access.</p></div></div>{!settings.smtpConfigured && <p className="admin-email-warning">SMTP is not configured. Approvals still work, but approval emails will not be sent.</p>}<form className="platform-settings" onSubmit={saveSettings}><label>Workspace name<input value={settings.companyName} onChange={(event) => setSettings((current) => ({ ...current, companyName: event.target.value }))} maxLength="100" disabled={demoMode} /></label><label className="settings-toggle-row"><span>Employee registration</span><button type="button" role="switch" aria-checked={settings.registrationOpen} className={`toggle ${settings.registrationOpen ? 'on' : ''}`} onClick={() => setSettings((current) => ({ ...current, registrationOpen: !current.registrationOpen }))} disabled={demoMode}><span /></button></label><button className="button-secondary" type="submit" disabled={demoMode}>Save settings</button></form></section>
      <div className="admin-security-note"><ShieldCheck size={19} /><p>Account passwords are stored as salted hashes. Admin access is separate from employee access.</p></div>
    </div></div>
  </section>
}
