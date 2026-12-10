import mysql from 'mysql2/promise'
import initSqlJs from 'sql.js'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const serverDir = path.dirname(fileURLToPath(import.meta.url))
export const driver = (process.env.DB_DRIVER || 'mysql').toLowerCase()
let pool

class SQLitePool {
  constructor(database, filePath) {
    this.database = database
    this.filePath = filePath
    this.transactionOwner = null
    this.operationTail = Promise.resolve()
  }

  expandArrayParameters(sql, values = []) {
    const expandedValues = []
    let valueIndex = 0
    const expandedSql = sql.replace(/\?/g, () => {
      const value = values[valueIndex++]
      if (!Array.isArray(value)) {
        expandedValues.push(value)
        return '?'
      }
      if (!value.length) return 'NULL'
      expandedValues.push(...value)
      return value.map(() => '?').join(', ')
    })
    return [expandedSql, expandedValues]
  }

  async acquireOperation() {
    const previousOperation = this.operationTail
    let releaseOperation
    this.operationTail = new Promise((resolve) => { releaseOperation = resolve })
    await previousOperation
    return releaseOperation
  }

  async run(sql, values = [], owner = null) {
    const ownsTransaction = owner && this.transactionOwner === owner
    const releaseOperation = ownsTransaction ? null : await this.acquireOperation()
    let statement
    try {
      const [expandedSql, expandedValues] = this.expandArrayParameters(sql, values)
      const isRead = /^\s*(SELECT|PRAGMA|WITH)\b/i.test(expandedSql)
      statement = this.database.prepare(expandedSql)
      if (expandedValues.length) statement.bind(expandedValues)
      if (isRead) {
        const rows = []
        while (statement.step()) rows.push(statement.getAsObject())
        return [rows, undefined]
      }

      statement.step()
      const affectedRows = this.database.getRowsModified()
      let insertId = 0
      if (/^\s*INSERT\b/i.test(expandedSql) && affectedRows > 0) {
        const [lastId] = this.database.exec('SELECT last_insert_rowid() AS id')
        insertId = lastId?.values[0]?.[0] || 0
      }
      if (!ownsTransaction) this.persist()
      return [{ insertId, affectedRows }, undefined]
    } catch (error) {
      if (/UNIQUE constraint failed/i.test(error.message)) error.code = 'ER_DUP_ENTRY'
      if (/FOREIGN KEY constraint failed/i.test(error.message)) error.code = 'ER_NO_REFERENCED_ROW'
      throw error
    } finally {
      statement?.free()
      releaseOperation?.()
    }
  }

  async execute(sql, values = []) {
    return this.run(sql, values)
  }

  async query(sql, values = []) {
    return this.run(sql, values)
  }

  async getConnection() {
    return new SQLiteConnection(this)
  }

  async beginTransaction(owner) {
    const releaseOperation = await this.acquireOperation()
    this.transactionOwner = owner
    owner.releaseOperation = releaseOperation
    try {
      this.database.run('BEGIN TRANSACTION')
      owner.inTransaction = true
    } catch (error) {
      this.unlockTransaction(owner)
      throw error
    }
  }

  async commitTransaction(owner) {
    if (this.transactionOwner !== owner) throw new Error('Transaction ownership was lost.')
    this.database.run('COMMIT')
    owner.inTransaction = false
    try { this.persist() } finally { this.unlockTransaction(owner) }
  }

  async rollbackTransaction(owner) {
    if (this.transactionOwner !== owner) return
    this.database.run('ROLLBACK')
    owner.inTransaction = false
    this.unlockTransaction(owner)
  }

  unlockTransaction(owner) {
    if (this.transactionOwner !== owner) return
    this.transactionOwner = null
    const releaseOperation = owner.releaseOperation
    owner.releaseOperation = null
    releaseOperation?.()
  }

  persist() {
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`
    const backupPath = `${this.filePath}.${process.pid}.bak`
    fs.writeFileSync(temporaryPath, Buffer.from(this.database.export()))
    if (!fs.existsSync(this.filePath)) {
      fs.renameSync(temporaryPath, this.filePath)
      return
    }

    fs.copyFileSync(this.filePath, backupPath)
    try {
      fs.rmSync(this.filePath)
      fs.renameSync(temporaryPath, this.filePath)
    } catch (error) {
      if (!fs.existsSync(this.filePath) && fs.existsSync(backupPath)) fs.copyFileSync(backupPath, this.filePath)
      throw error
    } finally {
      fs.rmSync(backupPath, { force: true })
      fs.rmSync(temporaryPath, { force: true })
    }
  }

  async end() {
    const releaseOperation = await this.acquireOperation()
    try {
      this.persist()
      this.database.close()
    } finally {
      releaseOperation()
    }
  }
}

class SQLiteConnection {
  constructor(pool) {
    this.pool = pool
    this.inTransaction = false
  }

  async beginTransaction() { return this.pool.beginTransaction(this) }
  async commit() { return this.pool.commitTransaction(this) }
  async rollback() { return this.pool.rollbackTransaction(this) }
  async execute(sql, values = []) { return this.pool.run(sql, values, this.inTransaction ? this : null) }
  async query(sql, values = []) { return this.execute(sql, values) }
  release() {}
}

async function createSQLitePool() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SQLite is development-only. Configure DB_DRIVER=mysql for production.')
  }
  const filePath = path.resolve(process.cwd(), process.env.SQLITE_PATH || 'storage/intrasocial-dev.sqlite')
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
  const SQL = await initSqlJs({ locateFile: (fileName) => path.join(path.dirname(wasmPath), fileName) })
  const database = fs.existsSync(filePath)
    ? new SQL.Database(fs.readFileSync(filePath))
    : new SQL.Database()
  database.run('PRAGMA foreign_keys = ON')
  database.run(fs.readFileSync(path.join(serverDir, 'schema.sqlite.sql'), 'utf8'))
  const userColumns = new Set(database.exec('PRAGMA table_info(users)')[0]?.values.map((row) => row[1]) || [])
  if (!userColumns.has('approved_at')) database.run('ALTER TABLE users ADD COLUMN approved_at TEXT')
  if (!userColumns.has('approved_by')) database.run('ALTER TABLE users ADD COLUMN approved_by INTEGER')
  const notificationSql = database.exec("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notifications'")[0]?.values[0]?.[0] || ''
  if (!notificationSql.includes("'follow'")) {
    database.run('PRAGMA foreign_keys = OFF')
    database.run('BEGIN TRANSACTION')
    try {
      database.run('ALTER TABLE notifications RENAME TO notifications_legacy')
      database.run(`CREATE TABLE notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        actor_id INTEGER,
        type TEXT NOT NULL CHECK (type IN ('like', 'comment', 'reply', 'announcement', 'approval', 'follow', 'message', 'story')),
        entity_id INTEGER,
        message TEXT NOT NULL,
        read_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
      )`)
      database.run(`INSERT INTO notifications (id, user_id, actor_id, type, entity_id, message, read_at, created_at)
        SELECT id, user_id, actor_id, type, entity_id, message, read_at, created_at FROM notifications_legacy`)
      database.run('DROP TABLE notifications_legacy')
      database.run('CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC)')
      database.run('COMMIT')
    } catch (error) {
      database.run('ROLLBACK')
      throw error
    } finally {
      database.run('PRAGMA foreign_keys = ON')
    }
  }
  const pool = new SQLitePool(database, filePath)
  pool.persist()
  console.log(`SQLite development database ready at ${filePath}`)
  return pool
}

if (driver === 'sqlite') {
  pool = await createSQLitePool()
} else if (driver === 'mysql') {
  pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'intrasocial',
    waitForConnections: true,
    connectionLimit: 12,
    queueLimit: 0,
    charset: 'utf8mb4',
    timezone: 'Z',
    enableKeepAlive: true,
  })
} else {
  throw new Error(`Unsupported DB_DRIVER: ${driver}. Use mysql or sqlite.`)
}

export { pool }

export async function query(sql, values = []) {
  const [rows] = await pool.execute(sql, values)
  return rows
}
