import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as jsx from 'react/jsx-runtime'

function screen(name: string, instructor: { id: string; user: { name: string } }) {
  const fileName = `features/storefront/screens/${name}.tsx`
  const { outputText } = ts.transpileModule(readFileSync(fileName, 'utf8'), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  })
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': jsx, 'next/link': { default: 'a' },
    '@/features/storefront/lib/data/instructors': {
      getInstructorPage: async () => ({ items: [instructor], nextAfter: 'next' }),
      getInstructorById: async (id: string) => { assert.equal(id, instructor.id); return instructor },
    },
    '@/features/storefront/lib/data/classes': { getUpcomingClassOccurrences: async () => [] },
    '@/features/storefront/lib/data/studio-settings': { getStorefrontConfig: async () => null },
    '@/features/storefront/lib/presentation': { documentText: () => '', initials: () => '', firstName: () => '' },
    '@/features/storefront/modules/common/page-head': { Crumb: 'crumb' },
    '@/lib/time-zone-label': { timesInLabel: () => '' },
  }
  const out: Record<string, Function> = {}
  Function('exports', 'require', outputText)(out, (id: string) => modules[id] ?? {})
  return out[name]
}

function href(node: any, type: string, label: string): string {
  const links: string[] = []
  function visit(item: any) {
    if (Array.isArray(item)) return item.forEach(visit)
    if (!item?.props) return
    if (item.type === type && item.props.children === label) links.push(item.props.href)
    visit(item.props.children)
  }
  visit(node)
  assert.equal(links.length, 1)
  return links[0]
}

const instructor = { id: 'i1', user: { name: 'A' } }
const list = screen('InstructorsPage', instructor)
const detail = screen('InstructorDetailPage', instructor)
const params = Promise.resolve({ id: instructor.id })

test('profile breadcrumb returns to the original directory page, not page one or the next cursor', async () => {
  const after = 'prev+&x=#%'
  const directory = await list({ searchParams: Promise.resolve({ after }) })
  const profile = new URL(href(directory, 'a', 'A'), 'https://example.org')
  assert.equal(profile.pathname, '/instructors/i1')
  const page = await detail({ params, searchParams: Promise.resolve(Object.fromEntries(profile.searchParams)) })
  assert.equal(href(page, 'crumb', 'Instructors'), `/instructors?after=${encodeURIComponent(after)}`)
  assert.equal(href(directory, 'a', 'More instructors'), '/instructors?after=next')
  assert.equal(href(directory, 'a', 'First instructors'), '/instructors')
})

test('direct profiles and ambiguous cursors use the first directory page', async () => {
  assert.equal(href(await list(), 'a', 'A'), '/instructors/i1')
  assert.equal(href(await detail({ params }), 'crumb', 'Instructors'), '/instructors')
  const searchParams = Promise.resolve({ after: ['one', 'two'] })
  assert.equal(href(await detail({ params, searchParams }), 'crumb', 'Instructors'), '/instructors')
})

test('return cursor stays bounded and cannot supply a destination', async () => {
  const prefix = 'a'.repeat(99)
  const searchParams = Promise.resolve({ after: prefix + '\u{10400}' })
  assert.equal(href(await list({ searchParams }), 'a', 'A'), '/instructors/i1?after=' + prefix)
  assert.equal(href(await detail({ params, searchParams }), 'crumb', 'Instructors'), '/instructors?after=' + prefix)
  const after = '//other.example/?a=1&b=' + 'c'.repeat(120)
  const page = await detail({ params, searchParams: Promise.resolve({ after }) })
  assert.equal(href(page, 'crumb', 'Instructors'), `/instructors?after=${encodeURIComponent(after.slice(0, 100))}`)
})
