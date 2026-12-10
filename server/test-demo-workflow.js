import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import initSqlJs from 'sql.js'
import { isDemoModeEnabled } from './demo-data.js'

const require = createRequire(import.meta.url)
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intrasocial-demo-test-'))
const databasePath = path.join(tempDir, 'demo-test.sqlite')
const jwtSecret = crypto.randomBytes(48).toString('hex')
let serverProcess

async function getFreePort() {
  const listener = net.createServer()
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve))
  const { port } = listener.address()
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()))
  return port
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

async function request(baseUrl, pathname, { method = 'GET', body, cookie } = {}) {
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

async function stopServer() {
  if (!serverProcess || serverProcess.exitCode !== null || serverProcess.signalCode !== null) return
  const exited = new Promise((resolve) => serverProcess.once('exit', resolve))
  serverProcess.kill('SIGTERM')
  await exited
}

function sessionCookie(response) {
  const cookies = response.headers.getSetCookie?.() || [response.headers.get('set-cookie') || '']
  return cookies.map((cookie) => cookie.split(';')[0]).find((cookie) => cookie.startsWith('intrasocial_demo_session='))
}

try {
  assert.equal(isDemoModeEnabled({ NODE_ENV: 'production' }), false)
  assert.equal(isDemoModeEnabled({ NODE_ENV: 'production', DEMO_MODE_ENABLED: 'true' }), true)
  assert.equal(isDemoModeEnabled({ NODE_ENV: 'development' }), true)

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
      DEMO_MODE_ENABLED: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  serverProcess.output = ''
  serverProcess.stdout.setEncoding('utf8').on('data', (text) => { serverProcess.output += text })
  serverProcess.stderr.setEncoding('utf8').on('data', (text) => { serverProcess.output += text })

  const health = await waitForServer(baseUrl, serverProcess)
  assert.equal(health.database, 'connected')

  const adminSignIn = await request(baseUrl, '/api/demo/sign-in', {
    method: 'POST', body: { role: 'admin' },
  })
  assert.equal(adminSignIn.response.status, 200)
  assert.equal(adminSignIn.data.user.role, 'admin')
  assert.equal(adminSignIn.data.user.demoMode, true)
  const adminCookie = sessionCookie(adminSignIn.response)
  const demoToken = adminCookie.split('=')[1]

  const refreshedAdmin = await request(baseUrl, '/api/auth/me', { cookie: adminCookie })
  assert.equal(refreshedAdmin.response.status, 200)
  assert.equal(refreshedAdmin.data.user.role, 'admin')

  const realSessionAttempt = await request(baseUrl, '/api/auth/me', { cookie: `intrasocial_session=${demoToken}` })
  assert.equal(realSessionAttempt.response.status, 401)

  const adminSummary = await request(baseUrl, '/api/admin/summary', { cookie: adminCookie })
  assert.equal(adminSummary.response.status, 200)
  assert.ok(adminSummary.data.pending > 0)
  const pendingUsers = await request(baseUrl, '/api/admin/users?status=pending', { cookie: adminCookie })
  assert.equal(pendingUsers.response.status, 200)
  assert.ok(pendingUsers.data.users.some((user) => user.status === 'pending'))
  const demoFeed = await request(baseUrl, '/api/feed', { cookie: adminCookie })
  assert.ok(demoFeed.data.posts.length > 0)
  const demoAnnouncements = await request(baseUrl, '/api/announcements', { cookie: adminCookie })
  assert.ok(demoAnnouncements.data.announcements.length > 0)
  const demoNotifications = await request(baseUrl, '/api/notifications', { cookie: adminCookie })
  assert.ok(demoNotifications.data.notifications.length > 0)

  const blockedApproval = await request(baseUrl, '/api/admin/users/-9101/approval', {
    method: 'POST', body: { action: 'approve' }, cookie: adminCookie,
  })
  assert.equal(blockedApproval.response.status, 403)
  const demoLike = await request(baseUrl, '/api/posts/-9201/like', {
    method: 'POST', body: { liked: true }, cookie: adminCookie,
  })
  assert.equal(demoLike.response.status, 200)
  assert.equal(demoLike.data.liked, true)
  assert.equal(demoLike.data.likeCount, 9)
  const repeatedDemoLike = await request(baseUrl, '/api/posts/-9201/like', {
    method: 'POST', body: { liked: true }, cookie: adminCookie,
  })
  assert.equal(repeatedDemoLike.data.likeCount, 9, 'Repeated likes must be idempotent.')
  const demoLikedFeed = await request(baseUrl, '/api/feed', { cookie: adminCookie })
  assert.equal(demoLikedFeed.data.posts.find((post) => post.id === -9201).likedByMe, true)
  const demoComment = await request(baseUrl, '/api/posts/-9201/comments', {
    method: 'POST', body: { body: 'A session-only demo comment.' }, cookie: adminCookie,
  })
  assert.equal(demoComment.response.status, 201)
  const demoTextPost = await request(baseUrl, '/api/posts', {
    method: 'POST', body: { body: 'A session-only demo post.' }, cookie: adminCookie,
  })
  assert.equal(demoTextPost.response.status, 201)
  assert.equal(demoTextPost.data.post.images.length, 0)
  const blockedAdminMutation = await request(baseUrl, '/api/admin/announcements', {
    method: 'POST', body: { title: 'No', body: 'No' }, cookie: adminCookie,
  })
  assert.equal(blockedAdminMutation.response.status, 403)

  const employeeSignIn = await request(baseUrl, '/api/demo/sign-in', {
    method: 'POST', body: { role: 'employee' }, cookie: adminCookie,
  })
  assert.equal(employeeSignIn.response.status, 200)
  assert.equal(employeeSignIn.data.user.role, 'employee')
  const employeeCookie = sessionCookie(employeeSignIn.response)
  const refreshedEmployee = await request(baseUrl, '/api/auth/me', { cookie: employeeCookie })
  assert.equal(refreshedEmployee.response.status, 200)
  assert.equal(refreshedEmployee.data.user.role, 'employee')
  const employeeFeed = await request(baseUrl, '/api/feed?mine=true', { cookie: employeeCookie })
  assert.ok(employeeFeed.data.posts.length > 0)
  assert.ok(employeeFeed.data.posts.every((post) => post.userId === employeeSignIn.data.user.id))
  const otherSessionFeed = await request(baseUrl, '/api/feed', { cookie: employeeCookie })
  assert.equal(otherSessionFeed.data.posts.find((post) => post.id === -9201).likedByMe, false)
  assert.ok(!otherSessionFeed.data.posts.some((post) => post.body === 'A session-only demo post.'))
  const employeeDirectory = await request(baseUrl, '/api/users', { cookie: employeeCookie })
  assert.ok(employeeDirectory.data.users.length >= 3)
  const demoConversations = await request(baseUrl, '/api/conversations', { cookie: employeeCookie })
  assert.equal(demoConversations.response.status, 200)
  assert.ok(demoConversations.data.conversations.length > 0)
  const demoPartnerId = demoConversations.data.conversations[0].partnerId
  const demoChatMessages = await request(baseUrl, `/api/conversations/${demoPartnerId}/messages`, { cookie: employeeCookie })
  assert.equal(demoChatMessages.response.status, 200)
  assert.ok(demoChatMessages.data.messages.length > 0)
  const demoChatSend = await request(baseUrl, `/api/conversations/${demoPartnerId}/messages`, {
    method: 'POST', body: { body: 'A demo-only chat message.' }, cookie: employeeCookie,
  })
  assert.equal(demoChatSend.response.status, 201)
  assert.equal(demoChatSend.data.message.body, 'A demo-only chat message.')
  const demoChatReload = await request(baseUrl, `/api/conversations/${demoPartnerId}/messages`, { cookie: employeeCookie })
  assert.ok(demoChatReload.data.messages.some((message) => message.body === 'A demo-only chat message.'))
  const forbiddenAdminData = await request(baseUrl, '/api/admin/users?status=pending', { cookie: employeeCookie })
  assert.equal(forbiddenAdminData.response.status, 403)

  const logout = await request(baseUrl, '/api/auth/logout', { method: 'POST', cookie: employeeCookie })
  assert.equal(logout.response.status, 204)
  const loggedOut = await request(baseUrl, '/api/auth/me')
  assert.equal(loggedOut.response.status, 401)

  await stopServer()
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
  const SQL = await initSqlJs({ locateFile: (name) => path.join(path.dirname(wasmPath), name) })
  const database = new SQL.Database(fs.readFileSync(databasePath))
  const users = database.exec('SELECT COUNT(*) FROM users')
  assert.equal(users[0].values[0][0], 0, 'Demo sessions must not create or alter real users.')
  database.close()

  console.log('Demo workflow passed: role-scoped access, refresh persistence, session-isolated posts/comments/likes, idempotent likes, production gating, protected admin writes, real-session separation, logout, and zero real user records.')
} catch (error) {
  console.error(error)
  if (serverProcess?.output) console.error(serverProcess.output)
  process.exitCode = 1
} finally {
  await stopServer()
  fs.rmSync(tempDir, { recursive: true, force: true })
}
