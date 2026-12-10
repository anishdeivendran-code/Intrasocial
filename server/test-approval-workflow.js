import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import bcrypt from 'bcryptjs'
import initSqlJs from 'sql.js'

const require = createRequire(import.meta.url)
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intrasocial-approval-test-'))
const databasePath = path.join(tempDir, 'approval-test.sqlite')
const adminEmail = `admin-${crypto.randomUUID()}@example.invalid`
const employeeEmail = `employee-${crypto.randomUUID()}@example.invalid`
const adminPassword = crypto.randomBytes(24).toString('base64url')
const employeePassword = crypto.randomBytes(24).toString('base64url')
const jwtSecret = crypto.randomBytes(48).toString('hex')
let serverProcess

async function getFreePort() {
  const listener = net.createServer()
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve))
  const { port } = listener.address()
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()))
  return port
}

async function seedTemporaryAdmin() {
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
  const SQL = await initSqlJs({ locateFile: (name) => path.join(path.dirname(wasmPath), name) })
  const database = new SQL.Database()
  const schema = fs.readFileSync(path.join(rootDir, 'server', 'schema.sqlite.sql'), 'utf8')
  const expandedTypes = "CHECK (type IN ('like', 'comment', 'reply', 'announcement', 'approval', 'follow', 'message', 'story'))"
  assert.ok(schema.includes(expandedTypes))
  database.run(schema.replace(expandedTypes, "CHECK (type IN ('like', 'comment', 'reply', 'announcement', 'approval'))"))
  const passwordHash = await bcrypt.hash(adminPassword, 4)
  database.run(
    "INSERT INTO users (employee_id, username, email, password_hash, role, status) VALUES (?, ?, ?, ?, 'admin', 'approved')",
    ['TEST-ADMIN', 'Temporary Approval Admin', adminEmail, passwordHash],
  )
  const adminId = database.exec('SELECT last_insert_rowid()')[0].values[0][0]
  database.run('INSERT INTO admin (user_id) VALUES (?)', [adminId])
  database.run(
    "INSERT INTO notifications (user_id, actor_id, type, message) VALUES (?, ?, 'announcement', 'Existing notification retained during migration.')",
    [adminId, adminId],
  )
  fs.writeFileSync(databasePath, Buffer.from(database.export()))
  database.close()
}

async function waitForServer(baseUrl, child) {
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Test API exited early.\n${child.output}`)
    try {
      const response = await fetch(`${baseUrl}/api/health`)
      if (response.ok) return response.json()
    } catch { /* Retry until the listener is ready. */ }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error(`Timed out waiting for the test API.\n${child.output}`)
}

async function jsonRequest(baseUrl, pathname, { method = 'GET', body, cookie } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (cookie) headers.Cookie = cookie
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = response.status === 204 ? null : await response.json()
  return { response, data }
}

async function mediaRequest(baseUrl, pathname, { cookie, files, body = '' }) {
  const form = new FormData()
  form.append('body', body)
  for (const file of files) form.append('images', new Blob([file.bytes], { type: file.type }), file.name)
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: cookie ? { Cookie: cookie } : {},
    body: form,
  })
  return { response, data: await response.json() }
}

async function storyUploadRequest(baseUrl, { cookie, bytes, type, name }) {
  const form = new FormData()
  form.append('media', new Blob([bytes], { type }), name)
  const response = await fetch(`${baseUrl}/api/stories`, {
    method: 'POST',
    headers: cookie ? { Cookie: cookie } : {},
    body: form,
  })
  return { response, data: await response.json() }
}

try {
  await seedTemporaryAdmin()
  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  serverProcess = spawn(process.execPath, ['server/index.js'], {
    cwd: rootDir,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      DB_DRIVER: 'sqlite',
      SQLITE_PATH: databasePath,
      PORT: String(port),
      HOST: '127.0.0.1',
      JWT_SECRET: jwtSecret,
      UPLOAD_DIR: path.join(tempDir, 'uploads'),
      SMTP_HOST: '',
      SMTP_FROM: '',
      PUBLIC_APP_URL: 'http://localhost:5173',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  serverProcess.output = ''
  serverProcess.stdout.setEncoding('utf8').on('data', (text) => { serverProcess.output += text })
  serverProcess.stderr.setEncoding('utf8').on('data', (text) => { serverProcess.output += text })

  const health = await waitForServer(baseUrl, serverProcess)
  assert.equal(health.database, 'connected')
  assert.equal(health.driver, 'sqlite')

  const adminLogin = await jsonRequest(baseUrl, '/api/auth/login', {
    method: 'POST', body: { email: adminEmail, password: adminPassword },
  })
  assert.equal(adminLogin.response.status, 200)
  const adminCookie = adminLogin.response.headers.get('set-cookie')?.split(';')[0]
  assert.ok(adminCookie, 'Admin login must issue an HttpOnly session cookie.')
  const retainedNotifications = await jsonRequest(baseUrl, '/api/notifications', { cookie: adminCookie })
  assert.ok(retainedNotifications.data.notifications.some((item) => item.message === 'Existing notification retained during migration.'))

  const invalidEmailLogin = await jsonRequest(baseUrl, '/api/auth/login', {
    method: 'POST', body: { email: 'not-an-email', password: adminPassword },
  })
  assert.equal(invalidEmailLogin.response.status, 400)
  assert.match(invalidEmailLogin.data.error, /valid work email/i)

  const invalidPasswordLogin = await jsonRequest(baseUrl, '/api/auth/login', {
    method: 'POST', body: { email: adminEmail, password: 'incorrect-password' },
  })
  assert.equal(invalidPasswordLogin.response.status, 401)
  assert.match(invalidPasswordLogin.data.error, /email or password is incorrect/i)

  const registration = await jsonRequest(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { employeeId: 'TEST-EMPLOYEE', username: 'Approval Test Employee', email: employeeEmail, password: employeePassword },
  })
  assert.equal(registration.response.status, 201)
  assert.equal(typeof registration.data.statusToken, 'string')
  assert.equal(registration.data.statusToken.length, 64)

  const pendingLogin = await jsonRequest(baseUrl, '/api/auth/login', {
    method: 'POST', body: { email: employeeEmail, password: employeePassword },
  })
  assert.equal(pendingLogin.response.status, 403)
  assert.match(pendingLogin.data.error, /waiting for administrator approval/i)

  const pendingList = await jsonRequest(baseUrl, '/api/admin/users?status=pending', { cookie: adminCookie })
  assert.equal(pendingList.response.status, 200)
  assert.equal(pendingList.data.users.length, 1)
  assert.equal(pendingList.data.users[0].email, employeeEmail)

  const approval = await jsonRequest(baseUrl, `/api/admin/users/${pendingList.data.users[0].id}/approval`, {
    method: 'POST', body: { action: 'approve' }, cookie: adminCookie,
  })
  assert.equal(approval.response.status, 200)
  assert.equal(approval.data.status, 'approved')
  assert.ok(approval.data.approvedAt)
  assert.equal(approval.data.approvedBy, adminLogin.data.user.id)
  assert.equal(approval.data.emailSent, false)
  assert.match(approval.data.warning, /SMTP is not configured/i)

  const statusCheck = await jsonRequest(baseUrl, '/api/auth/approval-status', {
    method: 'POST', body: { statusToken: registration.data.statusToken },
  })
  assert.equal(statusCheck.response.status, 200)
  assert.equal(statusCheck.data.status, 'approved')

  const employeeLogin = await jsonRequest(baseUrl, '/api/auth/login', {
    method: 'POST', body: { email: employeeEmail, password: employeePassword },
  })
  assert.equal(employeeLogin.response.status, 200)
  const employeeCookie = employeeLogin.response.headers.get('set-cookie')?.split(';')[0]
  assert.ok(employeeCookie)

  const employeeSession = await jsonRequest(baseUrl, '/api/auth/me', { cookie: employeeCookie })
  assert.equal(employeeSession.response.status, 200)
  assert.equal(employeeSession.data.user.email, employeeEmail)

  const sentMessage = await jsonRequest(baseUrl, `/api/conversations/${adminLogin.data.user.id}/messages`, {
    method: 'POST', body: { body: 'Hello administrator, the chat workflow is ready.' }, cookie: employeeCookie,
  })
  assert.equal(sentMessage.response.status, 201)
  assert.equal(sentMessage.data.message.body, 'Hello administrator, the chat workflow is ready.')

  const adminConversationMessages = await jsonRequest(baseUrl, `/api/conversations/${employeeSession.data.user.id}/messages`, {
    cookie: adminCookie,
  })
  assert.equal(adminConversationMessages.response.status, 200)
  assert.ok(adminConversationMessages.data.messages.some((message) => message.body === sentMessage.data.message.body))

  const adminReply = await jsonRequest(baseUrl, `/api/conversations/${employeeSession.data.user.id}/messages`, {
    method: 'POST', body: { body: 'Chat received. Thank you!' }, cookie: adminCookie,
  })
  assert.equal(adminReply.response.status, 201)
  const employeeConversations = await jsonRequest(baseUrl, '/api/conversations', { cookie: employeeCookie })
  assert.equal(employeeConversations.response.status, 200)
  assert.ok(employeeConversations.data.conversations.some((conversation) => Number(conversation.partnerId) === Number(adminLogin.data.user.id)))
  const employeeRead = await jsonRequest(baseUrl, `/api/conversations/${adminLogin.data.user.id}/read`, {
    method: 'POST', body: {}, cookie: employeeCookie,
  })
  assert.equal(employeeRead.data.read, true)

  const adminPost = await jsonRequest(baseUrl, '/api/posts', {
    method: 'POST', body: { body: 'Admin team update for the follow feed.' }, cookie: adminCookie,
  })
  assert.equal(adminPost.response.status, 201)
  const follow = await jsonRequest(baseUrl, `/api/users/${adminLogin.data.user.id}/follow`, {
    method: 'POST', cookie: employeeCookie,
  })
  assert.equal(follow.response.status, 200)
  assert.equal(follow.data.followerCount, 1)
  const repeatedFollow = await jsonRequest(baseUrl, `/api/users/${adminLogin.data.user.id}/follow`, {
    method: 'POST', cookie: employeeCookie,
  })
  assert.equal(repeatedFollow.data.followerCount, 1)
  const followedProfile = await jsonRequest(baseUrl, `/api/users/${adminLogin.data.user.id}`, { cookie: employeeCookie })
  assert.equal(followedProfile.data.user.isFollowing, true)
  assert.equal(Number(followedProfile.data.user.followerCount), 1)

  const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03, 0xff, 0xd9])
  const videoBytes = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(4)])
  const createdStory = await storyUploadRequest(baseUrl, {
    cookie: employeeCookie, bytes: imageBytes, type: 'image/jpeg', name: 'story.jpg',
  })
  assert.equal(createdStory.response.status, 201)
  assert.ok(new Date(createdStory.data.story.expiresAt).getTime() > Date.now())
  const viewedStory = await jsonRequest(baseUrl, `/api/stories/${createdStory.data.story.id}/view`, {
    method: 'POST', body: {}, cookie: adminCookie,
  })
  assert.equal(viewedStory.data.viewCount, 1)
  const repeatedStoryView = await jsonRequest(baseUrl, `/api/stories/${createdStory.data.story.id}/view`, {
    method: 'POST', body: {}, cookie: adminCookie,
  })
  assert.equal(repeatedStoryView.data.viewCount, 1)
  const storyList = await jsonRequest(baseUrl, '/api/stories', { cookie: adminCookie })
  assert.equal(storyList.data.stories[0].isViewed, true)
  const deletedStory = await jsonRequest(baseUrl, `/api/stories/${createdStory.data.story.id}`, {
    method: 'DELETE', cookie: employeeCookie,
  })
  assert.equal(deletedStory.response.status, 204)

  const createdPost = await mediaRequest(baseUrl, '/api/posts', {
    cookie: employeeCookie,
    body: 'A new post with a photo and video #launch',
    files: [
      { name: 'team.jpg', type: 'image/jpeg', bytes: imageBytes },
      { name: 'clip.mp4', type: 'video/mp4', bytes: videoBytes },
    ],
  })
  assert.equal(createdPost.response.status, 201)
  assert.equal(createdPost.data.post.images.length, 2)
  assert.equal(createdPost.data.post.images[0].mimeType, 'image/jpeg')
  assert.equal(createdPost.data.post.images[1].mimeType, 'video/mp4')
  const followedFeed = await jsonRequest(baseUrl, '/api/feed', { cookie: employeeCookie })
  assert.ok(followedFeed.data.posts.some((post) => post.id === adminPost.data.post.id))
  assert.ok(followedFeed.data.posts.some((post) => post.id === createdPost.data.post.id))

  const mediaUrl = createdPost.data.post.images[0].imagePath
  const authorizedMedia = await fetch(`${baseUrl}${mediaUrl}`, { headers: { Cookie: employeeCookie } })
  assert.equal(authorizedMedia.status, 200)
  assert.equal(authorizedMedia.headers.get('content-type'), 'image/jpeg')
  const anonymousMedia = await fetch(`${baseUrl}${mediaUrl}`)
  assert.equal(anonymousMedia.status, 401)

  const invalidMedia = await mediaRequest(baseUrl, '/api/posts', {
    cookie: employeeCookie,
    body: 'This should be rejected.',
    files: [{ name: 'fake.jpg', type: 'image/jpeg', bytes: Buffer.from('not an image') }],
  })
  assert.equal(invalidMedia.response.status, 400)
  assert.match(invalidMedia.data.error, /media files are invalid/i)

  const postId = createdPost.data.post.id
  const liked = await jsonRequest(baseUrl, `/api/posts/${postId}/like`, {
    method: 'POST', body: { liked: true }, cookie: adminCookie,
  })
  assert.equal(liked.response.status, 200)
  assert.equal(liked.data.likeCount, 1)
  const repeatLike = await jsonRequest(baseUrl, `/api/posts/${postId}/like`, {
    method: 'POST', body: { liked: true }, cookie: adminCookie,
  })
  assert.equal(repeatLike.data.likeCount, 1)
  const likers = await jsonRequest(baseUrl, `/api/posts/${postId}/likes`, { cookie: employeeCookie })
  assert.equal(likers.response.status, 200)
  assert.equal(likers.data.users.length, 1)
  assert.equal(likers.data.users[0].email, undefined)
  const unliked = await jsonRequest(baseUrl, `/api/posts/${postId}/like`, {
    method: 'POST', body: { liked: false }, cookie: adminCookie,
  })
  assert.equal(unliked.data.liked, false)
  assert.equal(unliked.data.likeCount, 0)

  const rootComment = await jsonRequest(baseUrl, `/api/posts/${postId}/comments`, {
    method: 'POST', body: { body: 'A new comment.' }, cookie: adminCookie,
  })
  assert.equal(rootComment.response.status, 201)
  const reply = await jsonRequest(baseUrl, `/api/posts/${postId}/comments`, {
    method: 'POST', body: { body: 'A reply.', parentId: rootComment.data.comment.id }, cookie: employeeCookie,
  })
  assert.equal(reply.response.status, 201)
  assert.equal(reply.data.comment.parentId, rootComment.data.comment.id)

  const notOwnerDelete = await jsonRequest(baseUrl, `/api/posts/${postId}`, { method: 'DELETE', cookie: adminCookie })
  assert.equal(notOwnerDelete.response.status, 404)
  const ownerDelete = await jsonRequest(baseUrl, `/api/posts/${postId}`, { method: 'DELETE', cookie: employeeCookie })
  assert.equal(ownerDelete.response.status, 204)
  const unfollow = await jsonRequest(baseUrl, `/api/users/${adminLogin.data.user.id}/follow`, {
    method: 'DELETE', cookie: employeeCookie,
  })
  assert.equal(unfollow.data.following, false)
  assert.equal(unfollow.data.followerCount, 0)
  const unfollowedProfile = await jsonRequest(baseUrl, `/api/users/${adminLogin.data.user.id}`, { cookie: employeeCookie })
  assert.equal(Boolean(unfollowedProfile.data.user.isFollowing), false)
  const followNotification = await jsonRequest(baseUrl, '/api/notifications', { cookie: adminCookie })
  assert.ok(followNotification.data.notifications.some((item) => item.type === 'follow'))
  await jsonRequest(baseUrl, `/api/posts/${adminPost.data.post.id}`, { method: 'DELETE', cookie: adminCookie })

  const employeeAdminAccess = await jsonRequest(baseUrl, '/api/admin/users', { cookie: employeeCookie })
  assert.equal(employeeAdminAccess.response.status, 403)

  const approvedList = await jsonRequest(baseUrl, '/api/admin/users?status=approved', { cookie: adminCookie })
  assert.equal(approvedList.response.status, 200)
  const approvedEmployee = approvedList.data.users.find((user) => user.email === employeeEmail)
  assert.ok(approvedEmployee, 'Approved employee must appear in Approved Employees.')
  assert.equal(approvedEmployee.approvedBy, adminLogin.data.user.id)
  assert.ok(approvedEmployee.approvedAt)

  const employeeNotifications = await jsonRequest(baseUrl, '/api/notifications', { cookie: employeeCookie })
  assert.equal(employeeNotifications.response.status, 200)
  assert.ok(employeeNotifications.data.notifications.some((item) => /approved/i.test(item.message)))

  const rejectedEmail = `rejected-${crypto.randomUUID()}@example.invalid`
  const rejectedRegistration = await jsonRequest(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { employeeId: 'TEST-REJECTED', username: 'Rejected Test Employee', email: rejectedEmail, password: employeePassword },
  })
  assert.equal(rejectedRegistration.response.status, 201)
  const rejectedList = await jsonRequest(baseUrl, '/api/admin/users?status=pending', { cookie: adminCookie })
  assert.equal(rejectedList.response.status, 200)
  const rejectedEmployee = rejectedList.data.users.find((user) => user.email === rejectedEmail)
  assert.ok(rejectedEmployee)
  const rejection = await jsonRequest(baseUrl, `/api/admin/users/${rejectedEmployee.id}/approval`, {
    method: 'POST', body: { action: 'reject' }, cookie: adminCookie,
  })
  assert.equal(rejection.response.status, 200)
  assert.equal(rejection.data.status, 'rejected')

  const rejectedLogin = await jsonRequest(baseUrl, '/api/auth/login', {
    method: 'POST', body: { email: rejectedEmail, password: employeePassword },
  })
  assert.equal(rejectedLogin.response.status, 403)
  assert.match(rejectedLogin.data.error, /registration was rejected/i)

  console.log('Approval and social workflow passed: account approval, employee sign-in, image/video uploads, story expiry/view state, safe media validation, likes, follows, comment replies, owner-only deletion, and protected media.')
  console.log('SMTP correctly reported as unconfigured; approval itself succeeded.')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill('SIGTERM')
    await new Promise((resolve) => serverProcess.once('exit', resolve))
  }
  fs.rmSync(tempDir, { recursive: true, force: true })
}
