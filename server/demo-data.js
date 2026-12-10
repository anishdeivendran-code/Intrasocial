const now = Date.now()
const timestamp = (minutesAgo) => new Date(now - minutesAgo * 60_000).toISOString()
const currentMonth = String(new Date().getMonth() + 1).padStart(2, '0')

const demoAdmin = {
  id: -9001,
  employeeId: 'DEMO-ADMIN',
  username: 'Morgan Lee',
  email: 'admin.demo@intrasocial.test',
  avatarPath: null,
  coverPath: null,
  departmentId: 1,
  department: 'People & Culture',
  designation: 'Platform Administrator',
  bio: 'A sample administrator account for exploring the IntraSocial dashboard.',
  birthday: `1990-${currentMonth}-18`,
  role: 'admin',
  status: 'approved',
  demoMode: true,
}

const demoEmployee = {
  id: -9002,
  employeeId: 'DEMO-EMPLOYEE',
  username: 'Avery Brooks',
  email: 'employee.demo@intrasocial.test',
  avatarPath: null,
  coverPath: null,
  departmentId: 2,
  department: 'Product',
  designation: 'Product Designer',
  bio: 'Curious about building thoughtful products and better team experiences.',
  birthday: `1994-${currentMonth}-24`,
  role: 'employee',
  status: 'approved',
  demoMode: true,
}

const departments = [
  { id: 1, name: 'People & Culture' },
  { id: 2, name: 'Product' },
  { id: 3, name: 'Engineering' },
  { id: 4, name: 'Customer Success' },
]

const people = [
  demoEmployee,
  {
    id: -9003,
    employeeId: 'DEMO-003',
    username: 'Jordan Kim',
    email: 'jordan.demo@intrasocial.test',
    avatarPath: null,
    coverPath: null,
    departmentId: 3,
    department: 'Engineering',
    designation: 'Software Engineer',
    bio: 'Enjoys making reliable tools for teams.',
    birthday: `1992-${currentMonth}-12`,
    role: 'employee',
    status: 'approved',
    demoMode: true,
  },
  {
    id: -9004,
    employeeId: 'DEMO-004',
    username: 'Samira Patel',
    email: 'samira.demo@intrasocial.test',
    avatarPath: null,
    coverPath: null,
    departmentId: 4,
    department: 'Customer Success',
    designation: 'Customer Success Lead',
    bio: 'Helping customers get the best from every release.',
    birthday: `1991-${currentMonth}-28`,
    role: 'employee',
    status: 'approved',
    demoMode: true,
  },
  {
    id: -9005,
    employeeId: 'DEMO-005',
    username: 'Riley Chen',
    email: 'riley.demo@intrasocial.test',
    avatarPath: null,
    coverPath: null,
    departmentId: 1,
    department: 'People & Culture',
    designation: 'People Partner',
    bio: 'Building a welcoming and connected workplace.',
    birthday: `1995-${currentMonth}-06`,
    role: 'employee',
    status: 'approved',
    demoMode: true,
  },
]

const pendingEmployees = [
  {
    id: -9101,
    employeeId: 'DEMO-PENDING-01',
    username: 'Taylor Nguyen',
    email: 'taylor.demo@intrasocial.test',
    status: 'pending',
    createdAt: timestamp(95),
    approvedAt: null,
    approvedBy: null,
    approvedByName: null,
    department: 'Product',
  },
  {
    id: -9102,
    employeeId: 'DEMO-PENDING-02',
    username: 'Casey Johnson',
    email: 'casey.demo@intrasocial.test',
    status: 'pending',
    createdAt: timestamp(310),
    approvedAt: null,
    approvedBy: null,
    approvedByName: null,
    department: 'Engineering',
  },
]

const approvedEmployees = people.map((person, index) => ({
  id: person.id,
  employeeId: person.employeeId,
  username: person.username,
  email: person.email,
  status: 'approved',
  createdAt: timestamp((index + 1) * 1_440),
  approvedAt: timestamp(index * 480 + 30),
  approvedBy: demoAdmin.id,
  approvedByName: demoAdmin.username,
  department: person.department,
}))

const posts = [
  {
    id: -9201,
    userId: demoEmployee.id,
    body: 'We wrapped up the first round of product interviews today. Thank you to everyone who shared thoughtful feedback — the next prototype is already taking shape.',
    createdAt: timestamp(22),
    updatedAt: timestamp(22),
    username: demoEmployee.username,
    employeeId: demoEmployee.employeeId,
    avatarPath: null,
    designation: demoEmployee.designation,
    department: demoEmployee.department,
    likeCount: 8,
    commentCount: 2,
    likedByMe: false,
    images: [],
  },
  {
    id: -9202,
    userId: people[1].id,
    body: 'Small reliability improvements shipped this morning. The service dashboard now makes it easier to spot issues before they affect our teammates.',
    createdAt: timestamp(180),
    updatedAt: timestamp(180),
    username: people[1].username,
    employeeId: people[1].employeeId,
    avatarPath: null,
    designation: people[1].designation,
    department: people[1].department,
    likeCount: 12,
    commentCount: 1,
    likedByMe: false,
    images: [],
  },
  {
    id: -9203,
    userId: people[2].id,
    body: 'A quick thank-you to the customer success crew for sharing your notes from this week. Your examples helped us prioritize the right onboarding improvements.',
    createdAt: timestamp(1_120),
    updatedAt: timestamp(1_120),
    username: people[2].username,
    employeeId: people[2].employeeId,
    avatarPath: null,
    designation: people[2].designation,
    department: people[2].department,
    likeCount: 6,
    commentCount: 0,
    likedByMe: false,
    images: [],
  },
  {
    id: -9204,
    userId: demoAdmin.id,
    body: 'Welcome to the IntraSocial demo workspace. Explore the sample team directory, feed, announcements, and admin overview.',
    createdAt: timestamp(2_900),
    updatedAt: timestamp(2_900),
    username: demoAdmin.username,
    employeeId: demoAdmin.employeeId,
    avatarPath: null,
    designation: demoAdmin.designation,
    department: demoAdmin.department,
    likeCount: 4,
    commentCount: 0,
    likedByMe: false,
    images: [],
  },
]

const comments = {
  '-9201': [
    { id: -9301, postId: -9201, parentId: null, body: 'The prototype walkthrough was really helpful. Looking forward to the next version!', createdAt: timestamp(12), updatedAt: timestamp(12), userId: people[1].id, username: people[1].username, avatarPath: null },
    { id: -9302, postId: -9201, parentId: null, body: 'Thanks for bringing the team into the process early.', createdAt: timestamp(8), updatedAt: timestamp(8), userId: people[3].id, username: people[3].username, avatarPath: null },
  ],
  '-9202': [
    { id: -9303, postId: -9202, parentId: null, body: 'Love seeing these quality-of-life improvements land.', createdAt: timestamp(95), updatedAt: timestamp(95), userId: demoEmployee.id, username: demoEmployee.username, avatarPath: null },
  ],
}

const announcements = [
  { id: -9401, title: 'Welcome to the IntraSocial demo', body: 'This sample workspace is isolated from live employee records. Browse the dashboard and explore the example content.', createdAt: timestamp(40), author: demoAdmin.username },
  { id: -9402, title: 'Team showcase this Friday', body: 'Join us for short demos from Product, Engineering, and Customer Success. Bring a question or a recent win to share.', createdAt: timestamp(1_400), author: 'Samira Patel' },
  { id: -9403, title: 'A reminder to celebrate the small wins', body: 'Progress happens one thoughtful improvement at a time. Share what your team has been working on this week.', createdAt: timestamp(3_600), author: 'Riley Chen' },
]

const notifications = [
  { id: -9501, type: 'like', entityId: -9201, message: 'Jordan Kim liked your post.', readAt: null, createdAt: timestamp(18), actorId: people[1].id, actorName: people[1].username, actorAvatar: null },
  { id: -9502, type: 'comment', entityId: -9201, message: 'Samira Patel commented on your post.', readAt: timestamp(80), createdAt: timestamp(30), actorId: people[2].id, actorName: people[2].username, actorAvatar: null },
  { id: -9503, type: 'announcement', entityId: -9401, message: 'New announcement: Welcome to the IntraSocial demo', readAt: null, createdAt: timestamp(40), actorId: demoAdmin.id, actorName: demoAdmin.username, actorAvatar: null },
]

const directoryPeople = [demoAdmin, ...people]
const demoLikesBySession = new Map()
const demoCommentsBySession = new Map()
const demoPostsBySession = new Map()
const demoMessagesBySession = new Map()

function sessionSet(store, sessionId, create) {
  if (!store.has(sessionId)) store.set(sessionId, create())
  return store.get(sessionId)
}

function commentsForPost(postId, sessionId) {
  return [...(comments[postId] || []), ...(sessionId ? sessionSet(demoCommentsBySession, sessionId, () => ({}))[postId] || [] : [])]
}

export function isDemoModeEnabled(environment = process.env) {
  return environment.NODE_ENV !== 'production' || environment.DEMO_MODE_ENABLED === 'true'
}

function publicProfile(person) {
  return {
    id: person.id,
    employeeId: person.employeeId,
    username: person.username,
    email: person.email,
    avatarPath: person.avatarPath,
    coverPath: person.coverPath,
    departmentId: person.departmentId,
    department: person.department,
    designation: person.designation,
    bio: person.bio,
    birthday: person.birthday,
    role: person.role,
    status: person.status,
    demoMode: true,
  }
}

function postsForUser(userId) {
  return posts.filter((post) => Number(post.userId) === Number(userId))
}

export function demoUserForRole(role) {
  return publicProfile(role === 'admin' ? demoAdmin : demoEmployee)
}

export function getDemoResponse(pathname, query, role, sessionId, method = 'GET', body = {}) {
  const user = role === 'admin' ? demoAdmin : demoEmployee
  const likedPostIds = sessionId ? sessionSet(demoLikesBySession, sessionId, () => new Set()) : new Set()
  const sessionComments = sessionId ? sessionSet(demoCommentsBySession, sessionId, () => ({})) : {}
  const sessionPosts = sessionId ? sessionSet(demoPostsBySession, sessionId, () => []) : []
  let sessionMessages = sessionId ? sessionSet(demoMessagesBySession, sessionId, () => ({})) : {}
  if (!sessionMessages) {
    sessionMessages = {}
    if (sessionId) demoMessagesBySession.set(sessionId, sessionMessages)
  }

  const conversationMessageRoute = pathname.match(/^\/api\/conversations\/(-?\d+)\/messages$/)
  if (method === 'POST' && conversationMessageRoute) {
    const partner = directoryPeople.find((person) => Number(person.id) === Number(conversationMessageRoute[1]) && person.status === 'approved')
    const text = String(body.body || '').trim()
    if (!partner) return { status: 404, body: { error: 'Employee not found in demo data.' } }
    if (!text || text.length > 5000) return { status: 400, body: { error: 'Write a message between 1 and 5,000 characters.' } }
    const message = {
      id: -(9700 + Object.values(sessionMessages || {}).flat().length + 1),
      senderId: user.id,
      recipientId: partner.id,
      body: text,
      mediaPath: null,
      mediaType: null,
      readAt: null,
      createdAt: new Date().toISOString(),
    }
    const messagesByPartner = sessionMessages || {}
    if (!messagesByPartner[partner.id]) messagesByPartner[partner.id] = []
    messagesByPartner[partner.id].push(message)
    return { status: 201, body: { message } }
  }
  const conversationReadRoute = pathname.match(/^\/api\/conversations\/(-?\d+)\/read$/)
  if (method === 'POST' && conversationReadRoute) return { status: 200, body: { read: true } }

  if (method === 'POST' && pathname === '/api/posts') {
    const text = String(body.body || '').trim()
    if (!text || text.length > 5000) return { status: 400, body: { error: 'Write a post between 1 and 5,000 characters.' } }
    const post = {
      id: -(9900 + sessionPosts.length + 1),
      userId: user.id,
      body: text,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      username: user.username,
      employeeId: user.employeeId,
      avatarPath: user.avatarPath,
      designation: user.designation,
      department: user.department,
      likeCount: 0,
      commentCount: 0,
      likedByMe: false,
      images: [],
    }
    sessionPosts.unshift(post)
    return { status: 201, body: { post } }
  }

  const likeRoute = pathname.match(/^\/api\/posts\/(-?\d+)\/like$/)
  if (method === 'POST' && likeRoute) {
    const post = posts.find((item) => Number(item.id) === Number(likeRoute[1]))
    if (!post) return { status: 404, body: { error: 'Post not found in demo data.' } }
    const key = String(post.id)
    if (typeof body.liked !== 'boolean') return { status: 400, body: { error: 'Choose whether to like or unlike the post.' } }
    if (body.liked) likedPostIds.add(key)
    else likedPostIds.delete(key)
    return { status: 200, body: { liked: likedPostIds.has(key), likeCount: Number(post.likeCount) + (likedPostIds.has(key) ? 1 : 0) } }
  }
  const commentRoute = pathname.match(/^\/api\/posts\/(-?\d+)\/comments$/)
  if (method === 'POST' && commentRoute) {
    const post = posts.find((item) => Number(item.id) === Number(commentRoute[1]))
    const text = String(body.body || '').trim()
    const parentId = body.parentId ? Number(body.parentId) : null
    const knownComments = commentsForPost(commentRoute[1], sessionId)
    if (!post) return { status: 404, body: { error: 'Post not found in demo data.' } }
    if (!text || text.length > 2000) return { status: 400, body: { error: 'Comments must be between 1 and 2,000 characters.' } }
    if (parentId && !knownComments.some((item) => Number(item.id) === parentId)) return { status: 400, body: { error: 'Reply target is invalid.' } }
    const comment = {
      id: -(9800 + knownComments.length + 1),
      postId: post.id,
      parentId,
      body: text,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      userId: user.id,
      username: user.username,
      avatarPath: user.avatarPath,
    }
    if (!sessionComments[post.id]) sessionComments[post.id] = []
    sessionComments[post.id].push(comment)
    return { status: 201, body: { comment } }
  }

  if (pathname === '/api/health') return { status: 200, body: { status: 'ok', database: 'demo', driver: 'demo' } }
  if (pathname === '/api/auth/me' || pathname === '/api/users/me') {
    return { status: 200, body: { user: publicProfile(user) } }
  }
  if (pathname === '/api/departments') return { status: 200, body: departments }
  if (pathname === '/api/conversations') {
    const candidates = people.filter((person) => Number(person.id) !== Number(user.id)).slice(0, 4)
    const conversations = candidates.map((person, index) => ({
      partnerId: person.id,
      partnerName: person.username,
      partnerAvatar: person.avatarPath,
      partnerStatus: 'approved',
      department: person.department,
      messageId: -(9600 - index),
      lastMessage: index === 0 ? 'Happy to chat about the next team update.' : 'Thanks for the update!',
      lastMediaPath: null,
      lastMediaType: null,
      lastMessageAt: timestamp((index + 1) * 25),
      unreadCount: index === 0 ? 1 : 0,
    }))
    return { status: 200, body: { conversations } }
  }
  const messageRoute = pathname.match(/^\/api\/conversations\/(-?\d+)\/messages$/)
  if (messageRoute) {
    const partner = directoryPeople.find((person) => Number(person.id) === Number(messageRoute[1]) && person.status === 'approved')
    if (!partner) return { status: 404, body: { error: 'Employee not found in demo data.' } }
    const custom = sessionMessages?.[partner.id] || []
    const fixture = [
      { id: -9751, senderId: partner.id, recipientId: user.id, body: 'Hi! What are you working on today?', mediaPath: null, mediaType: null, readAt: new Date().toISOString(), createdAt: timestamp(42) },
      { id: -9752, senderId: user.id, recipientId: partner.id, body: 'I am exploring the new IntraSocial workspace.', mediaPath: null, mediaType: null, readAt: new Date().toISOString(), createdAt: timestamp(38) },
      ...custom,
    ]
    return { status: 200, body: { partner: publicProfile(partner), messages: fixture } }
  }
  if (pathname === '/api/notifications') return { status: 200, body: { notifications } }
  if (pathname === '/api/stories') return { status: 200, body: { stories: [] } }
  if (pathname === '/api/announcements') return { status: 200, body: { announcements } }
  if (pathname === '/api/people/active') {
    return { status: 200, body: { users: people.slice(0, 3).map((person) => ({ id: person.id, username: person.username, avatarPath: person.avatarPath, department: person.department })) } }
  }
  if (pathname === '/api/people/birthdays') {
    const birthdays = people.map((person) => {
      const date = new Date(`${person.birthday}T12:00:00`)
      return {
        id: person.id,
        username: person.username,
        avatarPath: person.avatarPath,
        birthdayLabel: new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' }).format(date),
      }
    })
    return { status: 200, body: { birthdays } }
  }
  if (pathname === '/api/feed') {
    let result = [...sessionPosts, ...posts]
    if (query.mine === 'true') result = result.filter((post) => Number(post.userId) === Number(user.id))
    if (query.q) {
      const search = String(query.q).trim().toLowerCase()
      result = result.filter((post) => `${post.body} ${post.username} ${post.department}`.toLowerCase().includes(search))
    }
    if (query.limit) result = result.slice(0, Math.min(Math.max(Number(query.limit) || 30, 1), 50))
    result = result.map((post) => ({
      ...post,
      likedByMe: likedPostIds.has(String(post.id)),
      likeCount: Number(post.likeCount) + (likedPostIds.has(String(post.id)) ? 1 : 0),
      commentCount: Number(post.commentCount) + (sessionComments[post.id] || []).length,
    }))
    return { status: 200, body: { posts: result } }
  }
  if (pathname === '/api/users') {
    const search = String(query.q || '').trim().toLowerCase()
    const departmentId = query.departmentId ? Number(query.departmentId) : null
    const users = people.filter((person) =>
      (!search || `${person.username} ${person.employeeId} ${person.designation} ${person.department}`.toLowerCase().includes(search)) &&
      (!departmentId || Number(person.departmentId) === departmentId),
    ).map((person) => ({
      id: person.id,
      employeeId: person.employeeId,
      username: person.username,
      avatarPath: person.avatarPath,
      designation: person.designation,
      bio: person.bio,
      department: person.department,
    }))
    return { status: 200, body: { users } }
  }
  if (pathname.startsWith('/api/users/')) {
    const id = Number(pathname.slice('/api/users/'.length))
    const person = directoryPeople.find((item) => Number(item.id) === id && item.status === 'approved')
    if (!person) return { status: 404, body: { error: 'Employee not found in demo data.' } }
    return { status: 200, body: { user: publicProfile(person), posts: postsForUser(person.id) } }
  }
  const postComments = pathname.match(/^\/api\/posts\/(-?\d+)\/comments$/)
  if (postComments) return { status: 200, body: { comments: commentsForPost(postComments[1], sessionId) } }
  const postLikes = pathname.match(/^\/api\/posts\/(-?\d+)\/likes$/)
  if (postLikes) {
    const post = posts.find((item) => Number(item.id) === Number(postLikes[1]))
    if (!post) return { status: 404, body: { error: 'Post not found in demo data.' } }
    const users = people.slice(0, Math.min(Number(post.likeCount), people.length)).map((person) => ({
      id: person.id, username: person.username, avatarPath: person.avatarPath,
    }))
    if (likedPostIds.has(String(post.id))) users.unshift({ id: user.id, username: user.username, avatarPath: user.avatarPath })
    return { status: 200, body: { users, total: Number(post.likeCount) + (likedPostIds.has(String(post.id)) ? 1 : 0) } }
  }

  if (pathname.startsWith('/api/admin/')) {
    if (role !== 'admin') return { status: 403, body: { error: 'Administrator access is not available in employee demo mode.' } }
    if (pathname === '/api/admin/summary') {
      return { status: 200, body: { employees: people.length, pending: pendingEmployees.length, posts: posts.length, images: 0, departments: departments.length } }
    }
    if (pathname === '/api/admin/settings') {
      return { status: 200, body: { registrationOpen: true, companyName: 'IntraSocial Demo', smtpConfigured: false } }
    }
    if (pathname === '/api/admin/departments') return { status: 200, body: { departments } }
    if (pathname === '/api/admin/users') {
      const status = ['pending', 'approved', 'rejected', 'disabled'].includes(query.status) ? query.status : 'pending'
      const usersByStatus = {
        pending: pendingEmployees,
        approved: approvedEmployees,
        rejected: [],
        disabled: [],
      }
      return { status: 200, body: { users: usersByStatus[status] } }
    }
  }

  if (pathname.startsWith('/api/admin/')) {
    return { status: 404, body: { error: 'This page is not available in demo mode.' } }
  }
  return { status: 404, body: { error: 'This endpoint is not available in demo mode.' } }
}
