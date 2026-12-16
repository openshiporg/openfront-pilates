const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const read = file => require('node:fs').readFileSync(file, 'utf8')
function compile(fragment, bindings = {}) {
  const out = ts.transpileModule(fragment, {
    fileName: 'view.tsx', reportDiagnostics: true,
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX},
  })
  assert.deepEqual(out.diagnostics, [])
  const api = {}
  Function('exports','require', ...Object.keys(bindings), out.outputText)(api, require, ...Object.values(bindings))
  return api.render
}

// Only the catalog read and its empty/error branch, not any purchase controls.
const source = read('features/storefront/screens/PricingPage.tsx')
const load = source.match(/  const \[(?:packs|catalog), config, user\][\s\S]*?(?=  const currencyCode)/)[0]
const state = source.match(/\{!(?:packs\.length|catalog) \? \([\s\S]*?\) : null\}/)[0]
const render = compile('export async function render(getClassPacks) {\n' + load + '\nreturn (' + state.slice(1,-1) + ')\n}', {
  getStorefrontConfig:async()=>null, getUser:async()=>null,
  Banner:'banner', EmptyState:'empty-state', ArrowLink:'arrow-link',
})
test('a failed read offers retry instead of claiming an empty catalog', async()=>{
  const el = await render(async()=>{throw Error('offline')})
  assert.equal(el.type,'banner')
  assert.equal(el.props.action.props.href,'/pricing')
  assert.equal(el.props.action.props.children,'Retry')
})
test('an empty result still shows the empty state',async()=>{
  assert.equal((await render(async()=>[])).type,'empty-state')
})
test('a nonempty list shows neither fallback',async()=>{
  assert.equal(await render(async()=>[{}]),null)
})
