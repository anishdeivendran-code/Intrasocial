import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { pool } from './db.js'

const adminConfigSchema = z.object({
  employeeId: z.string().trim().min(2).max(40),
  username: z.string().trim().min(2).max(60),
  email: z.string().trim().email().max(190)
    .refine((value) => !value.toLowerCase().endsWith('.invalid'), 'Use a real organization email address.'),
  password: z.string().min(12).max(128)
    .refine((value) => !/^replace-with-/i.test(value), 'Replace the template password with a unique password.'),
})
const parsedConfig = adminConfigSchema.safeParse({
  employeeId: process.env.SETUP_ADMIN_EMPLOYEE_ID,
  username: process.env.SETUP_ADMIN_USERNAME,
  email: process.env.SETUP_ADMIN_EMAIL,
  password: process.env.SETUP_ADMIN_PASSWORD,
})

if (!parsedConfig.success) {
  console.error('Set valid SETUP_ADMIN_EMPLOYEE_ID, SETUP_ADMIN_USERNAME, SETUP_ADMIN_EMAIL, and a unique SETUP_ADMIN_PASSWORD (12-128 characters) in .env.')
  process.exit(1)
}
const { employeeId, username, email, password } = parsedConfig.data

const connection = await pool.getConnection()

try {
  await connection.beginTransaction()
  const [[existingAdmin]] = await connection.query('SELECT id FROM users WHERE role = ? LIMIT 1', ['admin'])
  if (existingAdmin) throw new Error('An administrator already exists; refusing to create another bootstrap admin.')

  const passwordHash = await bcrypt.hash(password, 12)
  const [result] = await connection.execute(
    "INSERT INTO users (employee_id, username, email, password_hash, role, status) VALUES (?, ?, ?, ?, 'admin', 'approved')",
    [employeeId, username, email.toLowerCase(), passwordHash],
  )
  await connection.execute('INSERT INTO admin (user_id) VALUES (?)', [result.insertId])
  await connection.commit()
  console.log(`Administrator created for employee ID ${employeeId}. Remove SETUP_ADMIN_PASSWORD from .env now.`)
} catch (error) {
  await connection.rollback()
  console.error(`Admin setup failed: ${error.message}`)
  process.exitCode = 1
} finally {
  connection.release()
  await pool.end()
}
