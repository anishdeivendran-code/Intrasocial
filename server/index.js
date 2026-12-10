import 'dotenv/config'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import nodemailer from 'nodemailer'
import { Server as SocketServer } from 'socket.io'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { driver, pool, query } from './db.js'
import { demoUserForRole, getDemoResponse, isDemoModeEnabled } from './demo-data.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const uploadDir = path.resolve(rootDir, process.env.UPLOAD_DIR || 'uploads')
const port = Number(process.env.PORT || 3001)
const host = process.env.HOST || '0.0.0.0'
const jwtSecret = process.env.JWT_SECRET
if (!jwtSecret || jwtSecret.length < 32) {
  console.error('JWT_SECRET must be set to at least 32 characters. Copy .env.example to .env and configure it.')
  process.exit(1)
}
const demoModeEnabled = isDemoModeEnabled()
const demoSessionCookie = 'intrasocial_demo_session'
fs.mkdirSync(uploadDir, { recursive: true })

const app = express()
const server = http.createServer(app)
const io = new SocketServer(server, {
  cors: { origin: (origin, callback) => callback(null, isAllowedOrigin(origin)), credentials: true },
  allowRequest: (request, callback) => callback(null, isAllowedOrigin(request.headers.origin)),
  maxHttpBufferSize: 1e6,
})
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',').map((origin) => origin.trim()).filter(Boolean)
const cookieOptions = {
  httpOnly: true,
  secure: process.env.COOKIE_SECURE === 'true',
  sameSite: 'lax',
  path: '/',
  maxAge: 8 * 60 * 60 * 1000,
}
const demoCookieOptions = { ...cookieOptions, maxAge: 2 * 60 * 60 * 1000 }
const imageTypes = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['video/mp4', '.mp4'],
])
const onlineUsers = new Map()

function isAllowedOrigin(origin) {
  if (!origin || allowedOrigins.includes(origin)) return true
  try {
    const { hostname } = new URL(origin)
    return hostname === 'localhost' || hostname === '127.0.0.1' ||
      /^10\./.test(hostname) || /^192\.168\./.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
  } catch {
    return false
  }
}

app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
app.use(cors({ origin(origin, callback) {
  callback(isAllowedOrigin(origin) ? null : new Error('Origin is not allowed'), isAllowedOrigin(origin))
}, credentials: true }))
app.use((request, response, next) => {
  const origin = request.get('origin')
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) && origin && !isAllowedOrigin(origin)) {
    return response.status(403).json({ error: 'Request origin is not allowed.' })
  }
  next()
})
app.use(express.json({ limit: '1mb' }))
app.use('/uploads', requireAuth, express.static(uploadDir, {
  dotfiles: 'deny',
  index: false,
  maxAge: '1d',
  setHeaders(response) { response.setHeader('X-Content-Type-Options', 'nosniff') },
}))
app.use((request, response, next) => {
  if (!request.path.startsWith('/api/')) return next()
  if (request.path === '/api/demo/sign-in') return next()
  const token = getCookie(request, demoSessionCookie)
  if (!token) return next()
  if (!demoModeEnabled) {
    clearDemoSession(response)
    return response.status(401).json({ error: 'Demo sessions are disabled.' })
  }
  let payload
  try {
    payload = jwt.verify(token, jwtSecret)
    if (payload.purpose !== 'intrasocial-demo' || !['admin', 'employee'].includes(payload.role) || typeof payload.sid !== 'string') {
      throw new Error('Invalid demo session.')
    }
  } catch {
    clearDemoSession(response)
    return response.status(401).json({ error: 'Your demo session has expired. Sign in again.' })
  }
  if (request.method === 'POST' && request.path === '/api/auth/logout') {
    clearDemoSession(response)
    response.clearCookie('intrasocial_session', { ...cookieOptions, maxAge: undefined })
    return response.status(204).end()
  }
  if (request.method === 'POST' && request.is('application/json') &&
      (/^\/api\/posts\/-?\d+\/(like|comments)$/.test(request.path) ||
       /^\/api\/conversations\/-?\d+\/(messages|read)$/.test(request.path) ||
       request.path === '/api/posts')) {
    const result = getDemoResponse(request.path, request.query, payload.role, payload.sid, request.method, request.body)
    return response.status(result.status).json(result.body)
  }
  if (request.method !== 'GET') {
    return response.status(403).json({ error: 'Demo mode keeps changes separate from employee records.' })
  }
  const result = getDemoResponse(request.path, request.query, payload.role, payload.sid)
  response.status(result.status).json(result.body)
})

const diskStorage = multer.diskStorage({
  destination: (_request, _file, callback) => callback(null, uploadDir),
  filename: (_request, file, callback) => callback(null, `${crypto.randomUUID()}${imageTypes.get(file.mimetype) || '.bin'}`),
})
const upload = multer({
  storage: diskStorage,
  limits: { fileSize: Math.max(Number(process.env.MAX_UPLOAD_MB || 8), Number(process.env.MAX_VIDEO_UPLOAD_MB || 50)) * 1024 * 1024, files: 6 },
  fileFilter(_request, file, callback) {
    const extension = path.extname(file.originalname).toLowerCase()
    const accepted = imageTypes.has(file.mimetype) && (file.mimetype === 'image/jpeg'
      ? ['.jpg', '.jpeg'].includes(extension)
      : extension === imageTypes.get(file.mimetype))
    callback(accepted ? null : new Error('Only JPG, PNG, WEBP, and MP4 media files are accepted.'), accepted)
  },
})

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 25, standardHeaders: 'draft-8', legacyHeaders: false })
const approvalStatusLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false })
app.post('/api/demo/sign-in', authLimiter, (request, response) => {
  if (!demoModeEnabled) return response.status(404).json({ error: 'Demo sign-in is disabled.' })
  const role = request.body.role
  if (!['admin', 'employee'].includes(role)) return response.status(400).json({ error: 'Choose a valid demo role.' })
  const token = jwt.sign({ purpose: 'intrasocial-demo', role, sid: crypto.randomUUID() }, jwtSecret, { expiresIn: '2h' })
  response.clearCookie('intrasocial_session', { ...cookieOptions, maxAge: undefined })
  response.cookie(demoSessionCookie, token, demoCookieOptions)
  response.json({ user: demoUserForRole(role) })
})
const workEmailSchema = z.string().trim().email('Enter a valid work email address.').max(190)
const registrationSchema = z.object({
  employeeId: z.string().trim().min(2).max(40),
  username: z.string().trim().min(2).max(60),
  email: workEmailSchema,
  password: z.string().min(12).max(128),
  departmentId: z.preprocess(
    (value) => value === '' || value === null || value === undefined ? undefined : Number(value),
    z.number().int().positive().optional(),
  ),
})
const postSchema = z.object({ body: z.string().trim().max(5000).default('') })

function signToken(user) {
  return jwt.sign({ sub: String(user.id) }, jwtSecret, { expiresIn: process.env.JWT_EXPIRES_IN || '8h' })
}
function setSession(response, user) { response.cookie('intrasocial_session', signToken(user), cookieOptions) }
function getCookie(request, name) {
  const pair = request.headers.cookie?.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${name}=`))
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : null
}
function clearDemoSession(response) {
  response.clearCookie(demoSessionCookie, { ...demoCookieOptions, maxAge: undefined })
}
function publicUser(user) {
  return {
    id: user.id,
    employeeId: user.employee_id,
    username: user.username,
    email: user.email,
    avatarPath: user.avatar_path,
    coverPath: user.cover_path,
    departmentId: user.department_id,
    department: user.department_name || null,
    designation: user.designation,
    bio: user.bio,
    birthday: user.birthday,
    role: user.role,
    status: user.status,
  }
}
async function requireAuth(request, response, next) {
  try {
    const token = getCookie(request, 'intrasocial_session')
    if (!token) return response.status(401).json({ error: 'Please sign in to continue.' })
    const payload = jwt.verify(token, jwtSecret)
    if (!payload.sub || payload.purpose === 'intrasocial-demo') {
      return response.status(401).json({ error: 'Your session is invalid. Please sign in again.' })
    }
    const rows = await query(
      `SELECT u.*, d.name AS department_name FROM users u
       LEFT JOIN departments d ON d.id = u.department_id
       WHERE u.id = ? AND u.status = 'approved' LIMIT 1`, [payload.sub],
    )
    if (!rows.length) return response.status(401).json({ error: 'This account is not active.' })
    request.user = rows[0]
    next()
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
      return response.status(401).json({ error: 'Your session has expired. Please sign in again.' })
    }
    next(error)
  }
}
function requireAdmin(request, response, next) {
  if (request.user?.role !== 'admin') return response.status(403).json({ error: 'Administrator access is required.' })
  next()
}
function removeUpload(filePath) {
  if (!filePath) return
  const fullPath = path.resolve(uploadDir, path.basename(filePath))
  fs.promises.unlink(fullPath).catch(() => {})
}
async function mediaSignatureIsValid(file) {
  const handle = await fs.promises.open(file.path, 'r')
  try {
    const header = Buffer.alloc(12)
    const { bytesRead } = await handle.read(header, 0, header.length, 0)
    if (file.mimetype === 'image/jpeg') return bytesRead >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff
    if (file.mimetype === 'image/png') return bytesRead >= 8 && header.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    if (file.mimetype === 'image/webp') return bytesRead >= 12 && header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP'
    if (file.mimetype === 'video/mp4') return bytesRead >= 12 && header.toString('ascii', 4, 8) === 'ftyp'
    return false
  } finally {
    await handle.close()
  }
}
async function invalidMediaFiles(files) {
  const imageLimit = Number(process.env.MAX_UPLOAD_MB || 8) * 1024 * 1024
  const videoLimit = Number(process.env.MAX_VIDEO_UPLOAD_MB || 50) * 1024 * 1024
  const invalid = []
  for (const file of files) {
    const maximum = file.mimetype.startsWith('video/') ? videoLimit : imageLimit
    if (file.size > maximum || !(await mediaSignatureIsValid(file))) invalid.push(file)
  }
  return invalid
}
function handleUpload(field, multiple = false) {
  return multiple ? upload.array(field, 6) : upload.single(field)
}
function uploadPath(file) { return file ? `/uploads/${path.basename(file.path)}` : null }
function databaseTimestamp(date = new Date()) {
  return date.toISOString().slice(0, 19).replace('T', ' ')
}
async function notifyUser(userId, actorId, type, entityId, message) {
  if (!userId || Number(userId) === Number(actorId)) return
  const result = await query(
    'INSERT INTO notifications (user_id, actor_id, type, entity_id, message) VALUES (?, ?, ?, ?, ?)',
    [userId, actorId || null, type, entityId || null, message],
  )
  const rows = await query(
    `SELECT n.id, n.type, n.entity_id AS entityId, n.message, n.read_at AS readAt,
            n.created_at AS createdAt, u.id AS actorId, u.username AS actorName, u.avatar_path AS actorAvatar
     FROM notifications n LEFT JOIN users u ON u.id = n.actor_id WHERE n.id = ?`, [result.insertId],
  )
  io.to(`user:${userId}`).emit('notification', rows[0])
}
async function sendApprovalEmail({ email, username, request }) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) {
    return { sent: false, warning: 'Account approved, but SMTP is not configured; no email was sent.' }
  }
  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    })
    const loginUrl = new URL('/', process.env.PUBLIC_APP_URL || `${request.protocol}://${request.get('host')}`).toString()
    await transporter.sendMail({
      from: process.env.SMTP_FROM,
      to: email,
      subject: 'Your IntraSocial Account Has Been Approved.',
      text: `Hello ${username},\n\nYour IntraSocial account has been approved. Sign in here: ${loginUrl}\n`,
      html: `<p>Hello ${escapeHtml(username)},</p><p>Your IntraSocial account has been approved.</p><p><a href="${escapeHtml(loginUrl)}">Login Now</a></p>`,
    })
    return { sent: true, warning: null }
  } catch (error) {
    console.error(`Approval email delivery failed: ${error.message}`)
    return { sent: false, warning: 'Account approved, but the approval email could not be sent. Check SMTP settings and server logs.' }
  }
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character])
}
async function listPosts({ where = '', values = [], viewerId, limit = 30, trending = false }) {
  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 50)
  const filters = where ? `AND (${where.replace(/^WHERE\s+/i, '')})` : ''
  const posts = await query(
    `SELECT p.id, p.user_id AS userId, p.body, p.created_at AS createdAt, p.updated_at AS updatedAt,
            u.username, u.employee_id AS employeeId, u.avatar_path AS avatarPath,
            u.designation, d.name AS department,
            (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likeCount,
            (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS commentCount,
            EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = ?) AS likedByMe
     FROM posts p
     JOIN users u ON u.id = p.user_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.status = 'approved' ${filters}
     ORDER BY ${trending ? '(SELECT COUNT(*) FROM likes rank_likes WHERE rank_likes.post_id = p.id) DESC, (SELECT COUNT(*) FROM comments rank_comments WHERE rank_comments.post_id = p.id) DESC, ' : ''}p.created_at DESC, p.id DESC LIMIT ${safeLimit}`,
    [viewerId, ...values],
  )
  if (!posts.length) return []
  const ids = posts.map((post) => post.id)
  const [images] = await pool.query(
    'SELECT id, post_id AS postId, image_path AS imagePath, original_name AS originalName, mime_type AS mimeType FROM post_images WHERE post_id IN (?) ORDER BY id', [ids],
  )
  const imageMap = new Map()
  for (const image of images) {
    if (!imageMap.has(image.postId)) imageMap.set(image.postId, [])
    imageMap.get(image.postId).push(image)
  }
  return posts.map((post) => ({ ...post, likedByMe: Boolean(post.likedByMe), images: imageMap.get(post.id) || [] }))
}

app.get('/api/health', async (_request, response) => {
  try {
    await query('SELECT 1')
    response.json({ status: 'ok', database: 'connected', driver, demoEnabled: demoModeEnabled })
  } catch {
    response.status(503).json({ status: 'degraded', database: 'unavailable', driver, demoEnabled: demoModeEnabled })
  }
})

app.get('/api/stories', requireAuth, async (request, response) => {
  const now = databaseTimestamp()
  const [expired] = await pool.query('SELECT media_path AS mediaPath FROM stories WHERE expires_at <= ?', [now])
  if (expired.length) {
    await pool.query('DELETE FROM stories WHERE expires_at <= ?', [now])
    expired.forEach((story) => removeUpload(story.mediaPath))
  }
  const rows = await query(
    `SELECT s.id, s.user_id AS userId, s.media_path AS mediaPath, s.media_type AS mediaType,
            s.created_at AS createdAt, s.expires_at AS expiresAt,
            u.username, u.avatar_path AS avatarPath,
            EXISTS (SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.viewer_id = ?) AS isViewed
     FROM stories s JOIN users u ON u.id = s.user_id
     WHERE s.expires_at > ? AND u.status = 'approved'
     ORDER BY s.created_at DESC, s.id DESC`, [request.user.id, now],
  )
  response.json({ stories: rows.map((story) => ({ ...story, isViewed: Boolean(story.isViewed) })) })
})

app.post('/api/stories', requireAuth, handleUpload('media'), async (request, response) => {
  const file = request.file
  if (!file) return response.status(400).json({ error: 'Choose a photo or MP4 video for your story.' })
  if ((await invalidMediaFiles([file])).length) {
    removeUpload(file.filename)
    return response.status(400).json({ error: 'The story media is invalid or exceeds the configured size limit.' })
  }
  const expiresAt = databaseTimestamp(new Date(Date.now() + 24 * 60 * 60 * 1000))
  const result = await query(
    'INSERT INTO stories (user_id, media_path, media_type, expires_at) VALUES (?, ?, ?, ?)',
    [request.user.id, uploadPath(file), file.mimetype, expiresAt],
  )
  const [rows] = await pool.query(
    `SELECT s.id, s.user_id AS userId, s.media_path AS mediaPath, s.media_type AS mediaType,
            s.created_at AS createdAt, s.expires_at AS expiresAt, u.username, u.avatar_path AS avatarPath, 0 AS isViewed
     FROM stories s JOIN users u ON u.id = s.user_id WHERE s.id = ?`, [result.insertId],
  )
  response.status(201).json({ story: { ...rows[0], isViewed: false } })
})

app.post('/api/stories/:id/view', requireAuth, async (request, response) => {
  const storyId = Number(request.params.id)
  if (!Number.isSafeInteger(storyId) || storyId < 1) return response.status(404).json({ error: 'Story not found.' })
  const [stories] = await pool.query('SELECT id FROM stories WHERE id = ? AND expires_at > ?', [storyId, databaseTimestamp()])
  if (!stories.length) return response.status(404).json({ error: 'Story has expired or does not exist.' })
  const insertSql = driver === 'sqlite'
    ? 'INSERT OR IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)'
    : 'INSERT IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)'
  await pool.query(insertSql, [storyId, request.user.id])
  const [[count]] = await pool.query('SELECT COUNT(*) AS total FROM story_views WHERE story_id = ?', [storyId])
  response.json({ viewed: true, viewCount: Number(count.total) })
})

app.delete('/api/stories/:id', requireAuth, async (request, response) => {
  const [stories] = await pool.query('SELECT media_path AS mediaPath FROM stories WHERE id = ? AND user_id = ?', [request.params.id, request.user.id])
  if (!stories.length) return response.status(404).json({ error: 'Story not found.' })
  await pool.query('DELETE FROM stories WHERE id = ?', [request.params.id])
  removeUpload(stories[0].mediaPath)
  response.status(204).end()
})

app.get('/api/departments', async (_request, response) => {
  response.json(await query('SELECT id, name FROM departments ORDER BY name'))
})

app.post('/api/auth/register', authLimiter, handleUpload('avatar'), async (request, response) => {
  const [registrationSetting] = await query("SELECT setting_value FROM platform_settings WHERE setting_key = 'registration_open'")
  if (registrationSetting?.setting_value === 'false') {
    if (request.file) removeUpload(request.file.filename)
    return response.status(403).json({ error: 'New employee registration is currently closed.' })
  }
  const parsed = registrationSchema.safeParse({ ...request.body, departmentId: request.body.departmentId || null })
  if (!parsed.success) return response.status(400).json({ error: parsed.error.issues[0]?.message || 'Check the registration details.' })
  const { employeeId, username, email, password, departmentId } = parsed.data
  const duplicate = await query('SELECT id FROM users WHERE employee_id = ? OR email = ? LIMIT 1', [employeeId, email.toLowerCase()])
  if (duplicate.length) return response.status(409).json({ error: 'That employee ID or email is already registered.' })
  if (departmentId) {
    const department = await query('SELECT id FROM departments WHERE id = ?', [departmentId])
    if (!department.length) return response.status(400).json({ error: 'Select a valid department.' })
  }
  const passwordHash = await bcrypt.hash(password, 12)
  const result = await query(
    `INSERT INTO users (employee_id, username, email, password_hash, avatar_path, department_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [employeeId, username, email.toLowerCase(), passwordHash, uploadPath(request.file), departmentId || null],
  )
  const statusToken = crypto.randomBytes(32).toString('hex')
  const statusTokenHash = crypto.createHash('sha256').update(statusToken).digest('hex')
  const expiresAt = databaseTimestamp(new Date(Date.now() + 14 * 24 * 60 * 60 * 1000))
  await query(
    'INSERT INTO approval_watch_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
    [result.insertId, statusTokenHash, expiresAt],
  )
  response.status(201).json({ message: 'Your account is awaiting administrator approval.', statusToken })
})

app.post('/api/auth/approval-status', approvalStatusLimiter, async (request, response) => {
  const statusToken = String(request.body.statusToken || '')
  if (!/^[a-f0-9]{64}$/.test(statusToken)) return response.status(400).json({ error: 'Approval status token is invalid.' })
  const tokenHash = crypto.createHash('sha256').update(statusToken).digest('hex')
  const rows = await query(
    `SELECT u.status, u.approved_at AS approvedAt, t.expires_at AS expiresAt
     FROM approval_watch_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? LIMIT 1`, [tokenHash],
  )
  if (!rows.length) return response.status(404).json({ error: 'Approval status check is unavailable.' })
  const expirationValue = String(rows[0].expiresAt)
  const parsedExpiration = new Date(expirationValue.includes('T') ? expirationValue : `${expirationValue.replace(' ', 'T')}Z`)
  if (Number.isNaN(parsedExpiration.getTime()) || parsedExpiration.getTime() <= Date.now()) {
    return response.status(410).json({ error: 'Approval status check expired. Sign in to check your account.' })
  }
  response.json({ status: rows[0].status, approvedAt: rows[0].approvedAt || null })
})

app.post('/api/auth/login', authLimiter, async (request, response) => {
  const parsedEmail = workEmailSchema.safeParse(request.body.email)
  const password = String(request.body.password || '')
  if (!parsedEmail.success || !password) {
    return response.status(400).json({ error: parsedEmail.success ? 'Enter your email and password.' : parsedEmail.error.issues[0].message })
  }
  const email = parsedEmail.data.toLowerCase()
  const rows = await query(
    `SELECT u.*, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.email = ? LIMIT 1`, [email],
  )
  const user = rows[0]
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return response.status(401).json({ error: 'Email or password is incorrect.' })
  }
  if (user.status === 'pending') return response.status(403).json({ error: 'Your account is waiting for administrator approval.' })
  if (user.status === 'rejected') return response.status(403).json({ error: 'Your account registration was rejected. Contact your organization administrator.' })
  if (user.status !== 'approved') return response.status(403).json({ error: 'This account is not active. Contact an administrator.' })
  setSession(response, user)
  response.json({ user: publicUser(user) })
})

app.post('/api/auth/logout', (_request, response) => {
  response.clearCookie('intrasocial_session', { ...cookieOptions, maxAge: undefined })
  clearDemoSession(response)
  response.status(204).end()
})
app.get('/api/auth/me', requireAuth, (request, response) => response.json({ user: publicUser(request.user) }))

app.post('/api/auth/forgot-password', authLimiter, async (request, response) => {
  const parsedEmail = workEmailSchema.safeParse(request.body.email)
  if (!parsedEmail.success) return response.status(400).json({ error: parsedEmail.error.issues[0].message })
  const email = parsedEmail.data.toLowerCase()
  try {
    if (email && process.env.SMTP_HOST) {
      const [user] = await query('SELECT id, email FROM users WHERE email = ? AND status = \'approved\' LIMIT 1', [email])
      if (user) {
        const token = crypto.randomBytes(32).toString('hex')
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString()
        await query('INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)', [user.id, tokenHash, expiresAt])
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT || 587),
          secure: process.env.SMTP_SECURE === 'true',
          auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
        })
        const baseUrl = process.env.PUBLIC_APP_URL || `${request.protocol}://${request.get('host')}`
        await transporter.sendMail({
          from: process.env.SMTP_FROM || 'IntraSocial <no-reply@localhost>',
          to: user.email,
          subject: 'Reset your IntraSocial password',
          text: `Use this one-time link within one hour: ${baseUrl}/?reset=${token}`,
        })
      }
    }
  } catch (error) {
    console.error(`Password reset delivery failed: ${error.message}`)
  }
  response.json({ message: 'If that account exists, password reset instructions will be sent when email delivery is configured.' })
})
app.post('/api/auth/reset-password', authLimiter, async (request, response) => {
  const token = String(request.body.token || '')
  const password = String(request.body.password || '')
  if (!/^[a-f0-9]{64}$/.test(token) || password.length < 12 || password.length > 128) {
    return response.status(400).json({ error: 'The reset link or new password is invalid.' })
  }
  const hash = crypto.createHash('sha256').update(token).digest('hex')
    const rows = await query(
    `SELECT id, user_id AS userId FROM password_reset_tokens
      WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? LIMIT 1`, [hash, new Date().toISOString()],
  )
  if (!rows.length) return response.status(400).json({ error: 'This reset link has expired or was already used.' })
  const passwordHash = await bcrypt.hash(password, 12)
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, rows[0].userId])
  await pool.query('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?', [new Date().toISOString(), rows[0].id])
  response.json({ message: 'Password updated. You can now sign in.' })
})

app.get('/api/feed', requireAuth, async (request, response) => {
  const search = String(request.query.q || '').trim()
  const mine = request.query.mine === 'true'
  let where = ''
  const values = []
  if (mine) {
    where = 'WHERE p.user_id = ?'
    values.push(request.user.id)
  } else {
    const [[following]] = await pool.query('SELECT COUNT(*) AS total FROM user_follows WHERE follower_id = ?', [request.user.id])
    if (Number(following.total)) {
      where = 'WHERE (p.user_id = ? OR p.user_id IN (SELECT following_id FROM user_follows WHERE follower_id = ?))'
      values.push(request.user.id, request.user.id)
    }
  }
  if (search) {
    where += where ? ' AND' : 'WHERE'
    where += ' (p.body LIKE ? OR u.username LIKE ? OR d.name LIKE ?)'
    values.push(`%${search}%`, `%${search}%`, `%${search}%`)
  }
  response.json({ posts: await listPosts({ where, values, viewerId: request.user.id, limit: request.query.limit, trending: request.query.trending === 'true' }) })
})

app.post('/api/posts', requireAuth, handleUpload('images', true), async (request, response) => {
  const parsed = postSchema.safeParse(request.body)
  const files = request.files || []
  if ((await invalidMediaFiles(files)).length) {
    files.forEach((file) => removeUpload(file.filename))
    return response.status(400).json({ error: 'One or more media files are invalid or exceed the configured size limit.' })
  }
  if (!parsed.success || (!parsed.data.body && !files.length)) {
    files.forEach((file) => removeUpload(file.filename))
    return response.status(400).json({ error: 'Write a post or attach at least one image.' })
  }
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [result] = await connection.execute('INSERT INTO posts (user_id, body) VALUES (?, ?)', [request.user.id, parsed.data.body])
    for (const file of files) {
      await connection.execute(
        'INSERT INTO post_images (post_id, image_path, original_name, mime_type) VALUES (?, ?, ?, ?)',
        [result.insertId, uploadPath(file), file.originalname.slice(0, 255), file.mimetype],
      )
    }
    await connection.commit()
    const [posts] = await pool.query('SELECT id FROM posts WHERE id = ?', [result.insertId])
    const [decorated] = await listPosts({ where: 'WHERE p.id = ?', values: [posts[0].id], viewerId: request.user.id })
    response.status(201).json({ post: decorated })
  } catch (error) {
    await connection.rollback()
    files.forEach((file) => removeUpload(file.filename))
    throw error
  } finally { connection.release() }
})

app.put('/api/posts/:id', requireAuth, handleUpload('images', true), async (request, response) => {
  const postId = Number(request.params.id)
  const parsed = postSchema.safeParse(request.body)
  const files = request.files || []
  if ((await invalidMediaFiles(files)).length) {
    files.forEach((file) => removeUpload(file.filename))
    return response.status(400).json({ error: 'One or more media files are invalid or exceed the configured size limit.' })
  }
  if (!Number.isSafeInteger(postId) || !parsed.success) {
    files.forEach((file) => removeUpload(file.filename))
    return response.status(400).json({ error: 'Check the post details.' })
  }
  const [owned] = await pool.query('SELECT id FROM posts WHERE id = ? AND user_id = ?', [postId, request.user.id])
  if (!owned.length) {
    files.forEach((file) => removeUpload(file.filename))
    return response.status(404).json({ error: 'Post not found.' })
  }
  let keepIds = []
  try { keepIds = JSON.parse(request.body.keepImageIds || '[]').map(Number) } catch {
    files.forEach((file) => removeUpload(file.filename))
    return response.status(400).json({ error: 'Invalid image selection.' })
  }
  if (keepIds.some((id) => !Number.isSafeInteger(id)) || keepIds.length + files.length > 6) {
    files.forEach((file) => removeUpload(file.filename))
    return response.status(400).json({ error: 'Choose no more than six post images.' })
  }
  const connection = await pool.getConnection()
  const removed = []
  try {
    await connection.beginTransaction()
    const [existing] = await connection.execute('SELECT id, image_path FROM post_images WHERE post_id = ?', [postId])
    if (keepIds.some((id) => !existing.some((image) => Number(image.id) === id))) {
      await connection.rollback()
      files.forEach((file) => removeUpload(file.filename))
      return response.status(400).json({ error: 'One or more selected images do not belong to this post.' })
    }
    const removeIds = existing.filter((image) => !keepIds.includes(Number(image.id)))
    removed.push(...removeIds.map((image) => image.image_path))
    if (removeIds.length) await connection.query('DELETE FROM post_images WHERE id IN (?)', [removeIds.map((image) => image.id)])
    for (const file of files) {
      await connection.execute(
        'INSERT INTO post_images (post_id, image_path, original_name, mime_type) VALUES (?, ?, ?, ?)',
        [postId, uploadPath(file), file.originalname.slice(0, 255), file.mimetype],
      )
    }
    const [[count]] = await connection.execute('SELECT COUNT(*) AS total FROM post_images WHERE post_id = ?', [postId])
    if (!parsed.data.body && Number(count.total) === 0) {
      await connection.rollback()
      files.forEach((file) => removeUpload(file.filename))
      return response.status(400).json({ error: 'A post must contain text or at least one image.' })
    }
    await connection.execute('UPDATE posts SET body = ? WHERE id = ?', [parsed.data.body, postId])
    await connection.commit()
    removed.forEach(removeUpload)
    const [posts] = await listPosts({ where: 'WHERE p.id = ?', values: [postId], viewerId: request.user.id })
    response.json({ post: posts[0] })
  } catch (error) {
    await connection.rollback()
    files.forEach((file) => removeUpload(file.filename))
    throw error
  } finally { connection.release() }
})

app.delete('/api/posts/:id', requireAuth, async (request, response) => {
  const postId = Number(request.params.id)
  const [rows] = await pool.query('SELECT image_path AS imagePath FROM post_images WHERE post_id = ?', [postId])
  const [result] = await pool.query('DELETE FROM posts WHERE id = ? AND user_id = ?', [postId, request.user.id])
  if (!result.affectedRows) return response.status(404).json({ error: 'Post not found.' })
  rows.forEach((image) => removeUpload(image.imagePath))
  response.status(204).end()
})

app.post('/api/posts/:id/like', requireAuth, async (request, response) => {
  const postId = Number(request.params.id)
  if (!Number.isSafeInteger(postId) || postId < 1) return response.status(400).json({ error: 'Post not found.' })
  const [postRows] = await pool.query('SELECT id, user_id AS userId FROM posts WHERE id = ?', [postId])
  if (!postRows.length) return response.status(404).json({ error: 'Post not found.' })
  const [existing] = await pool.query('SELECT user_id FROM likes WHERE user_id = ? AND post_id = ?', [request.user.id, postId])
  const liked = typeof request.body.liked === 'boolean' ? request.body.liked : !existing.length
  if (liked && !existing.length) {
    const insertSql = driver === 'sqlite'
      ? 'INSERT OR IGNORE INTO likes (user_id, post_id) VALUES (?, ?)'
      : 'INSERT IGNORE INTO likes (user_id, post_id) VALUES (?, ?)'
    const [result] = await pool.query(insertSql, [request.user.id, postId])
    if (result.affectedRows) await notifyUser(postRows[0].userId, request.user.id, 'like', postId, `${request.user.username} liked your post.`)
  } else if (!liked && existing.length) {
    await pool.query('DELETE FROM likes WHERE user_id = ? AND post_id = ?', [request.user.id, postId])
  }
  const [[count]] = await pool.query('SELECT COUNT(*) AS total FROM likes WHERE post_id = ?', [postId])
  response.json({ liked: Boolean(liked), likeCount: Number(count.total) })
})

app.get('/api/posts/:id/likes', requireAuth, async (request, response) => {
  const postId = Number(request.params.id)
  if (!Number.isSafeInteger(postId) || postId < 1) return response.status(400).json({ error: 'Post not found.' })
  const [posts] = await pool.query('SELECT id FROM posts WHERE id = ?', [postId])
  if (!posts.length) return response.status(404).json({ error: 'Post not found.' })
  const [users] = await pool.query(
    `SELECT u.id, u.username, u.avatar_path AS avatarPath
     FROM likes l JOIN users u ON u.id = l.user_id
     WHERE l.post_id = ? ORDER BY l.created_at DESC LIMIT 100`, [postId],
  )
  response.json({ users })
})

app.get('/api/posts/:id/comments', requireAuth, async (request, response) => {
  const rows = await query(
    `SELECT c.id, c.post_id AS postId, c.parent_id AS parentId, c.body, c.created_at AS createdAt,
            c.updated_at AS updatedAt, u.id AS userId, u.username, u.avatar_path AS avatarPath
     FROM comments c JOIN users u ON u.id = c.user_id WHERE c.post_id = ? ORDER BY c.created_at`, [request.params.id],
  )
  response.json({ comments: rows })
})
app.post('/api/posts/:id/comments', requireAuth, async (request, response) => {
  const body = String(request.body.body || '').trim()
  const parentId = request.body.parentId ? Number(request.body.parentId) : null
  if (!body || body.length > 2000) return response.status(400).json({ error: 'Comments must be between 1 and 2,000 characters.' })
  const [postRows] = await pool.query('SELECT user_id AS userId FROM posts WHERE id = ?', [request.params.id])
  if (!postRows.length) return response.status(404).json({ error: 'Post not found.' })
  let recipientId = postRows[0].userId
  let type = 'comment'
  let message = `${request.user.username} commented on your post.`
  if (parentId) {
    const [parents] = await pool.query('SELECT user_id AS userId, post_id AS postId FROM comments WHERE id = ?', [parentId])
    if (!parents.length || Number(parents[0].postId) !== Number(request.params.id)) return response.status(400).json({ error: 'Reply target is invalid.' })
    recipientId = parents[0].userId
    type = 'reply'
    message = `${request.user.username} replied to your comment.`
  }
  const result = await query('INSERT INTO comments (post_id, user_id, parent_id, body) VALUES (?, ?, ?, ?)', [request.params.id, request.user.id, parentId, body])
  const [rows] = await pool.query(
    `SELECT c.id, c.post_id AS postId, c.parent_id AS parentId, c.body, c.created_at AS createdAt,
            c.updated_at AS updatedAt, u.id AS userId, u.username, u.avatar_path AS avatarPath
     FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`, [result.insertId],
  )
  await notifyUser(recipientId, request.user.id, type, request.params.id, message)
  response.status(201).json({ comment: rows[0] })
})
app.put('/api/comments/:id', requireAuth, async (request, response) => {
  const body = String(request.body.body || '').trim()
  if (!body || body.length > 2000) return response.status(400).json({ error: 'Comments must be between 1 and 2,000 characters.' })
  const [result] = await pool.query('UPDATE comments SET body = ? WHERE id = ? AND user_id = ?', [body, request.params.id, request.user.id])
  if (!result.affectedRows) return response.status(404).json({ error: 'Comment not found.' })
  response.json({ id: Number(request.params.id), body })
})
app.delete('/api/comments/:id', requireAuth, async (request, response) => {
  const [result] = await pool.query('DELETE FROM comments WHERE id = ? AND user_id = ?', [request.params.id, request.user.id])
  if (!result.affectedRows) return response.status(404).json({ error: 'Comment not found.' })
  response.status(204).end()
})

app.get('/api/conversations', requireAuth, async (request, response) => {
  const rows = await query(
    `SELECT partner.id AS partnerId, partner.username AS partnerName, partner.avatar_path AS partnerAvatar,
            partner.status AS partnerStatus, d.name AS department,
            latest.id AS messageId, latest.body AS lastMessage,
            latest.media_path AS lastMediaPath, latest.media_type AS lastMediaType,
            latest.created_at AS lastMessageAt,
            (SELECT COUNT(*) FROM messages unread
             WHERE unread.recipient_id = ? AND unread.sender_id = partner.id AND unread.read_at IS NULL) AS unreadCount
     FROM users partner
     LEFT JOIN departments d ON d.id = partner.department_id
     JOIN messages latest ON latest.id = (
       SELECT m.id FROM messages m
       WHERE (m.sender_id = ? AND m.recipient_id = partner.id)
          OR (m.sender_id = partner.id AND m.recipient_id = ?)
       ORDER BY m.created_at DESC, m.id DESC LIMIT 1
     )
     WHERE partner.status = 'approved' AND partner.id <> ?
     ORDER BY latest.created_at DESC, latest.id DESC`, [request.user.id, request.user.id, request.user.id, request.user.id],
  )
  response.json({ conversations: rows.map((row) => ({ ...row, unreadCount: Number(row.unreadCount) })) })
})

app.get('/api/conversations/:id/messages', requireAuth, async (request, response) => {
  const partnerId = Number(request.params.id)
  if (!Number.isSafeInteger(partnerId) || partnerId < 1) return response.status(400).json({ error: 'Choose a valid employee.' })
  const [partners] = await pool.query("SELECT id, username, avatar_path AS avatarPath, designation, status FROM users WHERE id = ? AND status = 'approved'", [partnerId])
  if (!partners.length) return response.status(404).json({ error: 'Employee not found.' })
  const rows = await query(
    `SELECT m.id, m.sender_id AS senderId, m.recipient_id AS recipientId, m.body,
            m.media_path AS mediaPath, m.media_type AS mediaType, m.read_at AS readAt, m.created_at AS createdAt
     FROM messages m
     WHERE (m.sender_id = ? AND m.recipient_id = ?)
        OR (m.sender_id = ? AND m.recipient_id = ?)
     ORDER BY m.created_at ASC, m.id ASC LIMIT 200`, [request.user.id, partnerId, partnerId, request.user.id],
  )
  await pool.query('UPDATE messages SET read_at = ? WHERE sender_id = ? AND recipient_id = ? AND read_at IS NULL', [databaseTimestamp(), partnerId, request.user.id])
  response.json({ partner: partners[0], messages: rows })
})

app.post('/api/conversations/:id/messages', requireAuth, handleUpload('media'), async (request, response) => {
  const partnerId = Number(request.params.id)
  const body = String(request.body.body || '').trim()
  const file = request.file
  if (!Number.isSafeInteger(partnerId) || partnerId < 1) return response.status(400).json({ error: 'Choose a valid employee.' })
  if (partnerId === Number(request.user.id)) return response.status(400).json({ error: 'You cannot message yourself.' })
  if (!body && !file) return response.status(400).json({ error: 'Write a message or attach a photo or video.' })
  if (body.length > 5000) return response.status(400).json({ error: 'Messages must be 5,000 characters or fewer.' })
  if (file && (await invalidMediaFiles([file])).length) {
    removeUpload(file.filename)
    return response.status(400).json({ error: 'The message media is invalid or exceeds the configured size limit.' })
  }
  const [partners] = await pool.query("SELECT id, username FROM users WHERE id = ? AND status = 'approved'", [partnerId])
  if (!partners.length) {
    if (file) removeUpload(file.filename)
    return response.status(404).json({ error: 'Employee not found.' })
  }
  const result = await query(
    'INSERT INTO messages (sender_id, recipient_id, body, media_path, media_type) VALUES (?, ?, ?, ?, ?)',
    [request.user.id, partnerId, body || null, file ? uploadPath(file) : null, file ? file.mimetype : null],
  )
  const [rows] = await pool.query(
    `SELECT m.id, m.sender_id AS senderId, m.recipient_id AS recipientId, m.body,
            m.media_path AS mediaPath, m.media_type AS mediaType, m.read_at AS readAt, m.created_at AS createdAt
     FROM messages m WHERE m.id = ?`, [result.insertId],
  )
  const message = rows[0]
  io.to(`user:${partnerId}`).emit('message', { ...message, senderName: request.user.username, senderAvatar: request.user.avatar_path })
  await notifyUser(partnerId, request.user.id, 'message', result.insertId, `${request.user.username} sent you a message.`)
  response.status(201).json({ message })
})

app.post('/api/conversations/:id/read', requireAuth, async (request, response) => {
  const partnerId = Number(request.params.id)
  await pool.query('UPDATE messages SET read_at = ? WHERE sender_id = ? AND recipient_id = ? AND read_at IS NULL', [databaseTimestamp(), partnerId, request.user.id])
  response.json({ read: true })
})

app.get('/api/users', requireAuth, async (request, response) => {
  const search = `%${String(request.query.q || '').trim()}%`
  const departmentId = request.query.departmentId ? Number(request.query.departmentId) : null
  const rows = await query(
    `SELECT u.id, u.employee_id AS employeeId, u.username, u.avatar_path AS avatarPath,
            u.designation, u.bio, d.name AS department
     FROM users u LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.status = 'approved' AND (? = '%%' OR u.username LIKE ? OR u.employee_id LIKE ? OR u.designation LIKE ? OR d.name LIKE ?)
       AND (? IS NULL OR u.department_id = ?)
     ORDER BY u.username LIMIT 80`, [search, search, search, search, search, departmentId, departmentId],
  )
  response.json({ users: rows })
})
app.get('/api/people/active', requireAuth, async (_request, response) => {
  const ids = [...onlineUsers.keys()]
  if (!ids.length) return response.json({ users: [] })
  const [users] = await pool.query(
    `SELECT u.id, u.username, u.avatar_path AS avatarPath, d.name AS department
     FROM users u LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.status = 'approved' AND u.id IN (?) ORDER BY u.username LIMIT 20`, [ids],
  )
  response.json({ users })
})
app.get('/api/people/birthdays', requireAuth, async (_request, response) => {
  const rows = await query(
    `SELECT id, username, avatar_path AS avatarPath, birthday FROM users
     WHERE status = 'approved' AND birthday IS NOT NULL`,
  )
  const currentMonth = new Date().getMonth()
  const birthdays = rows.map((row) => {
    const dateOnly = row.birthday instanceof Date ? row.birthday.toISOString().slice(0, 10) : String(row.birthday).slice(0, 10)
    const date = new Date(`${dateOnly}T12:00:00`)
    return { ...row, birthdayLabel: new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' }).format(date), birthdayDay: date.getDate(), birthdayMonth: date.getMonth() }
  }).filter((person) => person.birthdayMonth === currentMonth)
    .sort((left, right) => left.birthdayDay - right.birthdayDay || left.username.localeCompare(right.username))
    .slice(0, 20)
    .map(({ birthdayDay: _birthdayDay, birthdayMonth: _birthdayMonth, ...person }) => person)
  response.json({ birthdays })
})
app.get('/api/users/me', requireAuth, async (request, response) => response.json({ user: publicUser(request.user) }))
app.get('/api/users/:id', requireAuth, async (request, response) => {
  const rows = await query(
        `SELECT u.id, u.employee_id AS employeeId, u.username, u.avatar_path AS avatarPath,
          u.cover_path AS coverPath, u.department_id AS departmentId, u.designation, u.bio,
          u.birthday, u.created_at AS createdAt, d.name AS department,
          (SELECT COUNT(*) FROM user_follows f WHERE f.following_id = u.id) AS followerCount,
          (SELECT COUNT(*) FROM user_follows f WHERE f.follower_id = u.id) AS followingCount,
          EXISTS (SELECT 1 FROM user_follows f WHERE f.follower_id = ? AND f.following_id = u.id) AS isFollowing
         FROM users u LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.id = ? AND u.status = 'approved'`, [request.user.id, request.params.id],
  )
  if (!rows.length) return response.status(404).json({ error: 'Employee not found.' })
  const [posts] = await listPosts({ where: 'WHERE p.user_id = ?', values: [request.params.id], viewerId: request.user.id, limit: 50 })
  const profile = {
    ...rows[0],
    followerCount: Number(rows[0].followerCount),
    followingCount: Number(rows[0].followingCount),
    isFollowing: Boolean(rows[0].isFollowing),
  }
  response.json({ user: profile, posts })
})
app.post('/api/users/:id/follow', requireAuth, async (request, response) => {
  const followingId = Number(request.params.id)
  if (!Number.isSafeInteger(followingId) || followingId < 1 || followingId === Number(request.user.id)) {
    return response.status(400).json({ error: 'Choose another approved employee to follow.' })
  }
  const [target] = await pool.query("SELECT id FROM users WHERE id = ? AND status = 'approved'", [followingId])
  if (!target.length) return response.status(404).json({ error: 'Employee not found.' })
  const insertSql = driver === 'sqlite'
    ? 'INSERT OR IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)'
    : 'INSERT IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)'
  const [result] = await pool.query(insertSql, [request.user.id, followingId])
  if (result.affectedRows) await notifyUser(followingId, request.user.id, 'follow', followingId, `${request.user.username} started following you.`)
  const [[counts]] = await pool.query('SELECT COUNT(*) AS total FROM user_follows WHERE following_id = ?', [followingId])
  response.json({ following: true, followerCount: Number(counts.total) })
})
app.delete('/api/users/:id/follow', requireAuth, async (request, response) => {
  const followingId = Number(request.params.id)
  if (!Number.isSafeInteger(followingId) || followingId < 1 || followingId === Number(request.user.id)) {
    return response.status(400).json({ error: 'Choose another approved employee to unfollow.' })
  }
  await pool.query('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?', [request.user.id, followingId])
  const [[counts]] = await pool.query('SELECT COUNT(*) AS total FROM user_follows WHERE following_id = ?', [followingId])
  response.json({ following: false, followerCount: Number(counts.total) })
})
app.patch('/api/users/me', requireAuth, upload.fields([{ name: 'avatar', maxCount: 1 }, { name: 'cover', maxCount: 1 }]), async (request, response) => {
  const username = String(request.body.username || '').trim()
  const designation = String(request.body.designation || '').trim().slice(0, 120)
  const bio = String(request.body.bio || '').trim().slice(0, 500)
  const departmentId = request.body.departmentId ? Number(request.body.departmentId) : null
  const birthdayInput = String(request.body.birthday || '').trim()
  const birthdayDate = birthdayInput ? new Date(`${birthdayInput}T00:00:00.000Z`) : null
  const birthday = birthdayDate && !Number.isNaN(birthdayDate.getTime()) && birthdayDate.toISOString().slice(0, 10) === birthdayInput
    ? birthdayInput
    : null
  if (username.length < 2 || username.length > 60 || (departmentId && !Number.isSafeInteger(departmentId)) || (birthdayInput && !birthday)) {
    return response.status(400).json({ error: 'Check your profile details.' })
  }
  if (departmentId && !(await query('SELECT id FROM departments WHERE id = ?', [departmentId])).length) {
    return response.status(400).json({ error: 'Select a valid department.' })
  }
  const files = request.files || {}
  const profileImages = [...(files.avatar || []), ...(files.cover || [])]
  if ((await invalidMediaFiles(profileImages)).length) {
    profileImages.forEach((file) => removeUpload(file.filename))
    return response.status(400).json({ error: 'Profile images must be valid JPG, PNG, or WEBP files within the configured size limit.' })
  }
  const avatar = files.avatar?.[0]
  const cover = files.cover?.[0]
  const old = await query('SELECT avatar_path, cover_path FROM users WHERE id = ?', [request.user.id])
  await query(
    `UPDATE users SET username = ?, designation = ?, bio = ?, birthday = ?, department_id = ?,
      avatar_path = COALESCE(?, avatar_path), cover_path = COALESCE(?, cover_path) WHERE id = ?`,
    [username, designation || null, bio || null, birthday, departmentId, uploadPath(avatar), uploadPath(cover), request.user.id],
  )
  if (avatar) removeUpload(old[0].avatar_path)
  if (cover) removeUpload(old[0].cover_path)
  const [user] = await query('SELECT u.*, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?', [request.user.id])
  response.json({ user: publicUser(user) })
})

app.get('/api/notifications', requireAuth, async (request, response) => {
  const rows = await query(
    `SELECT n.id, n.type, n.entity_id AS entityId, n.message, n.read_at AS readAt, n.created_at AS createdAt,
            u.id AS actorId, u.username AS actorName, u.avatar_path AS actorAvatar
     FROM notifications n LEFT JOIN users u ON u.id = n.actor_id
     WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 50`, [request.user.id],
  )
  response.json({ notifications: rows })
})
app.post('/api/notifications/read', requireAuth, async (request, response) => {
  await query('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [new Date().toISOString(), request.user.id])
  response.status(204).end()
})
app.get('/api/announcements', requireAuth, async (_request, response) => {
  response.json({ announcements: await query(
    `SELECT a.id, a.title, a.body, a.created_at AS createdAt, u.username AS author
     FROM announcements a JOIN users u ON u.id = a.author_id ORDER BY a.created_at DESC LIMIT 20`,
  ) })
})

app.get('/api/admin/summary', requireAuth, requireAdmin, async (_request, response) => {
  const [[users]] = await pool.query("SELECT COUNT(*) AS total, SUM(status = 'pending') AS pending FROM users")
  const [[posts]] = await pool.query('SELECT COUNT(*) AS total FROM posts')
  const [[images]] = await pool.query('SELECT COUNT(*) AS total FROM post_images')
  const [[departments]] = await pool.query('SELECT COUNT(*) AS total FROM departments')
  response.json({ employees: Number(users.total), pending: Number(users.pending || 0), posts: Number(posts.total), images: Number(images.total), departments: Number(departments.total) })
})
app.get('/api/admin/settings', requireAuth, requireAdmin, async (_request, response) => {
  const rows = await query('SELECT setting_key AS settingKey, setting_value AS settingValue FROM platform_settings')
  const settings = new Map(rows.map((row) => [row.settingKey, row.settingValue]))
  response.json({
    registrationOpen: settings.get('registration_open') !== 'false',
    companyName: settings.get('company_name') || 'IntraSocial',
    smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM),
  })
})
app.patch('/api/admin/settings', requireAuth, requireAdmin, async (request, response) => {
  const companyName = String(request.body.companyName || '').trim()
  if (typeof request.body.registrationOpen !== 'boolean' || companyName.length < 2 || companyName.length > 100) {
    return response.status(400).json({ error: 'Check the platform settings.' })
  }
  await query(
    'REPLACE INTO platform_settings (setting_key, setting_value) VALUES (\'registration_open\', ?)',
    [String(request.body.registrationOpen)],
  )
  await query(
    'REPLACE INTO platform_settings (setting_key, setting_value) VALUES (\'company_name\', ?)',
    [companyName],
  )
  response.json({ settings: { registrationOpen: request.body.registrationOpen, companyName, smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM) } })
})
app.get('/api/admin/users', requireAuth, requireAdmin, async (request, response) => {
  const status = ['pending', 'approved', 'rejected', 'disabled'].includes(request.query.status) ? request.query.status : 'pending'
  response.json({ users: await query(
    `SELECT u.id, u.employee_id AS employeeId, u.username, u.email, u.status,
            u.created_at AS createdAt, u.approved_at AS approvedAt, u.approved_by AS approvedBy,
            approver.username AS approvedByName, d.name AS department
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     LEFT JOIN users approver ON approver.id = u.approved_by
     WHERE u.status = ? ORDER BY u.created_at DESC LIMIT 200`, [status],
  ) })
})
app.post('/api/admin/users/:id/approval', requireAuth, requireAdmin, async (request, response) => {
  const userId = Number(request.params.id)
  const action = String(request.body.action || '')
  if (!Number.isSafeInteger(userId) || userId < 1 || !['approve', 'reject'].includes(action)) {
    return response.status(400).json({ error: 'Choose a valid approval action.' })
  }
  const [pendingUsers] = await pool.query(
    "SELECT id, username, email FROM users WHERE id = ? AND status = 'pending' LIMIT 1", [userId],
  )
  if (!pendingUsers.length) return response.status(409).json({ error: 'This account is no longer pending approval. Refresh the list.' })

  const approvedAt = action === 'approve' ? databaseTimestamp() : null
  const nextStatus = action === 'approve' ? 'approved' : 'rejected'
  const [updated] = await pool.query(
    `UPDATE users SET status = ?, approved_at = ?, approved_by = ?
     WHERE id = ? AND status = 'pending'`,
    [nextStatus, approvedAt, action === 'approve' ? request.user.id : null, userId],
  )
  if (!updated.affectedRows) return response.status(409).json({ error: 'This account was already processed. Refresh the list.' })

  if (action === 'approve') {
    await notifyUser(userId, request.user.id, 'approval', null, 'Your account has been approved! You can now sign in.')
    const email = await sendApprovalEmail({ email: pendingUsers[0].email, username: pendingUsers[0].username, request })
    return response.json({ status: nextStatus, approvedAt, approvedBy: request.user.id, emailSent: email.sent, warning: email.warning })
  }

  await notifyUser(userId, request.user.id, 'approval', null, 'Your account registration was not approved. Contact your organization administrator.')
  response.json({ status: nextStatus, emailSent: false, warning: 'The account was rejected. No email was sent.' })
})
app.patch('/api/admin/users/:id/status', requireAuth, requireAdmin, async (request, response) => {
  const status = String(request.body.status || '')
  if (!['approved', 'rejected', 'disabled'].includes(status)) return response.status(400).json({ error: 'Invalid account status.' })
  if (Number(request.params.id) === Number(request.user.id) && status !== 'approved') return response.status(400).json({ error: 'You cannot disable your own admin account.' })
  const [currentUsers] = await pool.query('SELECT status FROM users WHERE id = ? LIMIT 1', [request.params.id])
  if (!currentUsers.length) return response.status(404).json({ error: 'Employee not found.' })
  if (currentUsers[0].status === 'pending') return response.status(409).json({ error: 'Use the approve or reject action for pending accounts.' })
  const [result] = await pool.query('UPDATE users SET status = ? WHERE id = ?', [status, request.params.id])
  if (!result.affectedRows) return response.status(409).json({ error: 'Account status was unchanged.' })
  response.json({ status })
})
app.delete('/api/admin/users/:id', requireAuth, requireAdmin, async (request, response) => {
  if (Number(request.params.id) === Number(request.user.id)) return response.status(400).json({ error: 'You cannot delete your own account.' })
  const [userFiles] = await pool.query('SELECT avatar_path AS avatarPath, cover_path AS coverPath FROM users WHERE id = ?', [request.params.id])
  const [postFiles] = await pool.query(
    'SELECT i.image_path AS imagePath FROM post_images i JOIN posts p ON p.id = i.post_id WHERE p.user_id = ?', [request.params.id],
  )
  const [result] = await pool.query('DELETE FROM users WHERE id = ? AND role <> \'admin\'', [request.params.id])
  if (!result.affectedRows) return response.status(404).json({ error: 'Employee not found or is an administrator.' })
  ;[userFiles[0]?.avatarPath, userFiles[0]?.coverPath, ...postFiles.map((file) => file.imagePath)].forEach(removeUpload)
  response.status(204).end()
})
app.get('/api/admin/departments', requireAuth, requireAdmin, async (_request, response) => {
  response.json({ departments: await query('SELECT id, name FROM departments ORDER BY name') })
})
app.post('/api/admin/departments', requireAuth, requireAdmin, async (request, response) => {
  const name = String(request.body.name || '').trim()
  if (name.length < 2 || name.length > 100) return response.status(400).json({ error: 'Department names must be 2 to 100 characters.' })
  const result = await query('INSERT INTO departments (name) VALUES (?)', [name])
  response.status(201).json({ id: result.insertId, name })
})
app.delete('/api/admin/departments/:id', requireAuth, requireAdmin, async (request, response) => {
  const [result] = await pool.query('DELETE FROM departments WHERE id = ?', [request.params.id])
  if (!result.affectedRows) return response.status(404).json({ error: 'Department not found.' })
  response.status(204).end()
})
app.post('/api/admin/announcements', requireAuth, requireAdmin, async (request, response) => {
  const title = String(request.body.title || '').trim()
  const body = String(request.body.body || '').trim()
  if (title.length < 3 || title.length > 180 || !body || body.length > 5000) return response.status(400).json({ error: 'Enter an announcement title and message.' })
  const result = await query('INSERT INTO announcements (author_id, title, body) VALUES (?, ?, ?)', [request.user.id, title, body])
  const [announcement] = await query(
    'SELECT id, title, body, created_at AS createdAt FROM announcements WHERE id = ?', [result.insertId],
  )
  const users = await query("SELECT id FROM users WHERE status = 'approved' AND id <> ?", [request.user.id])
  for (const user of users) await notifyUser(user.id, request.user.id, 'announcement', result.insertId, `New announcement: ${title}`)
  io.emit('announcement', announcement)
  response.status(201).json({ announcement })
})
app.delete('/api/admin/announcements/:id', requireAuth, requireAdmin, async (request, response) => {
  const [result] = await pool.query('DELETE FROM announcements WHERE id = ?', [request.params.id])
  if (!result.affectedRows) return response.status(404).json({ error: 'Announcement not found.' })
  response.status(204).end()
})
app.delete('/api/admin/posts/:id', requireAuth, requireAdmin, async (request, response) => {
  const [images] = await pool.query('SELECT image_path AS imagePath FROM post_images WHERE post_id = ?', [request.params.id])
  const [result] = await pool.query('DELETE FROM posts WHERE id = ?', [request.params.id])
  if (!result.affectedRows) return response.status(404).json({ error: 'Post not found.' })
  images.forEach((image) => removeUpload(image.imagePath))
  response.status(204).end()
})

io.use(async (socket, next) => {
  try {
    const token = getCookie({ headers: { cookie: socket.handshake.headers.cookie } }, 'intrasocial_session')
    const payload = jwt.verify(token || '', jwtSecret)
    const rows = await query("SELECT id FROM users WHERE id = ? AND status = 'approved'", [payload.sub])
    if (!rows.length) return next(new Error('Unauthorized'))
    socket.userId = Number(rows[0].id)
    next()
  } catch { next(new Error('Unauthorized')) }
})
io.on('connection', (socket) => {
  socket.join(`user:${socket.userId}`)
  onlineUsers.set(socket.userId, (onlineUsers.get(socket.userId) || 0) + 1)
  io.emit('presence', [...onlineUsers.keys()])
  socket.on('disconnect', () => {
    const remaining = (onlineUsers.get(socket.userId) || 1) - 1
    if (remaining > 0) onlineUsers.set(socket.userId, remaining)
    else onlineUsers.delete(socket.userId)
    io.emit('presence', [...onlineUsers.keys()])
  })
})

if (process.env.NODE_ENV === 'production') {
  const clientDir = path.join(rootDir, 'dist')
  app.use(express.static(clientDir))
  app.get('/{*path}', (_request, response) => response.sendFile(path.join(clientDir, 'index.html')))
}

app.use((error, _request, response, _next) => {
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? `Media exceeds the configured upload limit (images: ${process.env.MAX_UPLOAD_MB || 8} MB; videos: ${process.env.MAX_VIDEO_UPLOAD_MB || 50} MB).`
      : 'The upload could not be processed.'
    return response.status(400).json({ error: message })
  }
  if (error.message?.includes('media files are accepted')) return response.status(400).json({ error: error.message })
  if (error.code === 'ER_DUP_ENTRY') return response.status(409).json({ error: 'That value is already in use.' })
  if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'PROTOCOL_CONNECTION_LOST', 'ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR'].includes(error.code)) {
    console.error(`Database request failed: ${error.code}`)
    return response.status(503).json({
      error: 'MySQL is unavailable or misconfigured. Start MySQL and verify DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, and DB_NAME in .env.',
    })
  }
  if (error.code === 'ER_NO_SUCH_TABLE') {
    console.error('Database request failed: schema tables are missing')
    return response.status(503).json({ error: 'The IntraSocial database schema is missing. Import server/schema.sql into the configured database.' })
  }
  console.error(error)
  response.status(500).json({ error: 'An unexpected server error occurred.' })
})

async function applyMySqlSocialMigration() {
  if (driver !== 'mysql') return
  await query(`CREATE TABLE IF NOT EXISTS user_follows (
    follower_id BIGINT UNSIGNED NOT NULL,
    following_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (follower_id, following_id),
    CONSTRAINT fk_user_follows_follower FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_user_follows_following FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT chk_user_follows_not_self CHECK (follower_id <> following_id),
    INDEX idx_user_follows_following (following_id, follower_id)
  ) ENGINE=InnoDB`)
  await query(`CREATE TABLE IF NOT EXISTS stories (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    media_path VARCHAR(500) NOT NULL,
    media_type VARCHAR(80) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    CONSTRAINT fk_stories_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_stories_expiry (expires_at)
  ) ENGINE=InnoDB`)
  await query(`CREATE TABLE IF NOT EXISTS story_views (
    story_id BIGINT UNSIGNED NOT NULL,
    viewer_id BIGINT UNSIGNED NOT NULL,
    viewed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (story_id, viewer_id),
    CONSTRAINT fk_story_views_story FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE,
    CONSTRAINT fk_story_views_viewer FOREIGN KEY (viewer_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`)
  await query(`CREATE TABLE IF NOT EXISTS messages (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    sender_id BIGINT UNSIGNED NOT NULL,
    recipient_id BIGINT UNSIGNED NOT NULL,
    body TEXT NULL,
    media_path VARCHAR(500) NULL,
    media_type VARCHAR(80) NULL,
    read_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_messages_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_messages_recipient FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT chk_messages_not_self CHECK (sender_id <> recipient_id),
    INDEX idx_messages_recipient_created (recipient_id, created_at DESC),
    INDEX idx_messages_pair_created (sender_id, recipient_id, created_at DESC)
  ) ENGINE=InnoDB`)
  await query("ALTER TABLE notifications MODIFY COLUMN type ENUM('like', 'comment', 'reply', 'announcement', 'approval', 'follow', 'message', 'story') NOT NULL")
}

applyMySqlSocialMigration().then(() => {
  server.listen(port, host, () => console.log(`IntraSocial API listening on http://${host}:${port}`))
}).catch((error) => {
  console.error(`Database schema migration failed: ${error.message}`)
  process.exitCode = 1
})
