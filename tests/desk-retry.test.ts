import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as jsx from 'react/jsx-runtime'
import ts from 'typescript'
import { firstParam } from '../features/platform/lib/search-params'

const fileName = 'features/platform/desk/screens/DeskPage.tsx'
const { outputText } = ts.transpileModule(readFileSync(fileName, 'utf8'), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
})
const members = [{ id: 'a', name: 'Alex' }, { id: 'b', name: 'Blair' }]
const modules: Record<string, unknown> = {
  'node:crypto': { randomUUID }, 'react/jsx-runtime': jsx, 'next/link': { default: 'a' },
  '@/features/platform/lib/search-params': { firstParam },
  '@/features/platform/lib/current-user': { requireDashboardUser: async () => ({ role: { canManageCheckIns: true } }) },
  '@/features/platform/components/platform-ui': { humanize: String, Notice: 'notice' },
  '@/features/platform/lib/currency': { formatMinorUnits: String },
  '../actions/desk': {
    sellAtDeskAction: 'sell',
    loadDesk: async (_org: string, q: string, id: string) => ({
      ok: true, client: members.find(m => m.id === id),
      data: { members: q ? members : [], classPacks: [{ id: 'pack', price: 500, kind: 'group' }], membershipTiers: [{ id: 'tier', monthlyPrice: 50 }] },
    }),
  },
}
const screen: Record<string, Function> = {}
Function('exports', 'require', outputText)(screen, (id: string) => modules[id] ?? {})
function nodes(value: any): any[] {
  if (Array.isArray(value)) return value.flatMap(nodes)
  return value?.props ? [value, ...Object.values(value.props).flatMap(nodes)] : []
}
const render = async (params: Record<string, string>) => nodes(await screen.default({ searchParams: Promise.resolve(params) }))
const fields = (form: any) => Object.fromEntries(nodes(form).filter(n => n.props.name).map(n => [n.props.name, n.props.value ?? n.props.defaultValue]))
const links = (page: any[]) => page.filter(n => n.type === 'a').map(n => Object.fromEntries(new URL(n.props.href, 'https://desk.invalid').searchParams))
const search = (page: any[]) => fields(page.find(n => n.type === 'form' && n.props.action === '/dashboard/platform/desk'))
const retry = { member: 'a', error: 'No response.', retryKey: 'desk-key-12345678', retryMethod: 'cash', retryReference: 'Till + #2 & 3%' }

for (const retryItem of ['pack', 'tier']) {
  test(`search and reselection preserve only the unanswered ${retryItem} sale`, async () => {
    const params = { ...retry, retryItem }
    const query = { ...search(await render(params)), q: 'A & B' }
    assert.deepEqual(query, { ...params, q: 'A & B' })
    const [same, other] = links(await render(query))
    assert.deepEqual(same, query)
    assert.deepEqual(other, { q: query.q, member: 'b' })
    const page = await render(same)
    assert.ok(page.some(n => n.type === 'notice' && n.props.role === 'alert' && n.props.children.includes(retry.error)))
    const sales = page.filter(n => n.props.action === 'sell')
    assert.equal(sales.length, 2)
    for (const sale of sales) {
      const { memberId, itemId, requestKey } = fields(sale)
      assert.equal(memberId, retry.member)
      assert.equal(requestKey === retry.retryKey, itemId === retryItem)
      if (itemId === retryItem) {
        const tender = nodes(sale).find(n => n.props.method)
        assert.equal(tender.props.method, retry.retryMethod)
        assert.equal(tender.props.reference, retry.retryReference)
      }
    }
  })
}

test('ordinary searches and invalid retry keys do not pin a client', async () => {
  for (const retryKey of ['', 'bad']) {
    const page = await render({ ...retry, retryKey, q: 'Alex' })
    assert.deepEqual(search(page), { q: 'Alex' })
    assert.deepEqual(links(page)[0], { q: 'Alex', member: 'a' })
  }
})
