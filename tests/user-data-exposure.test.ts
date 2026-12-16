/**
 * Guards against loading full user records (password hash, email, phone) next
 * to other data. Reads source files only, never a database.
 * Run: npx tsx tests/user-data-exposure.test.ts
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Prisma } from '@prisma/client'
import * as selects from '../src/lib/user-select'

// Every relation in the schema that points to a User: owner, tenant, author...
const relations = [...new Set(
  Prisma.dmmf.datamodel.models.flatMap(model =>
    model.fields.filter(field => field.type === 'User').map(field => field.name)
  )
)]
for (const name of ['owner', 'tenant', 'author', 'user', 'sender']) assert.ok(relations.includes(name))

// `owner: true` or `owner: { include: ... }` loads every column of the user
const fullRecord = new RegExp(`\\b(${relations.join('|')})\\s*:\\s*(true\\b|\\{\\s*include\\b)`, 'g')
assert.ok('include: { owner: true }'.match(fullRecord))
assert.ok(!'include: { owner: { select: userNameSelect } }'.match(fullRecord))

const root = join(__dirname, '..', 'src')
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(file => /\.tsx?$/.test(file))
assert.ok(files.length > 50)

const problems = files.flatMap(file => {
  const source = readFileSync(join(root, file), 'utf8')
  return [...source.matchAll(fullRecord)].map(match =>
    `src/${file}:${source.slice(0, match.index).split('\n').length} ${match[0]}`
  )
})
assert.deepEqual(problems, [], 'These queries load full user records')
console.log('PASS no query loads a full user record through a relation')

for (const [name, select] of Object.entries(selects)) {
  assert.ok(!('passwordHash' in select) && !('phone' in select), `${name} exposes private fields`)
}
assert.deepEqual(selects.userNameSelect, { name: true })
console.log('PASS shared user selects contain no password hash or phone')
