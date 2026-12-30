// Inspect and PRINT against a real DOM, text from pages included.
import { describe, it, before } from 'node:test'
import expect from 'expect.js'
import { JSDOM } from 'jsdom'

let api, blocks, run, tree, format, delay
before(async () => {
  global.window = new JSDOM('<body></body>').window
  window.plugins = {}
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    configurable: true,
    get() {
      return this.textContent
    },
    set(text) {
      this.textContent = text
    },
  })
  global.document = window.document
  global.location = window.location
  ;({ api, blocks, run } = await import('../src/client/blocks.js'))
  ;({ tree, format, delay } = await import('../src/client/mech.js'))
})

const markup = `"'><b title="x">bold</b>]`
const parse = html => new window.DOMParser().parseFromString(html, 'text/html')

describe('inspect', () => {
  it('finds the look it made, whatever the key', () => {
    document.body.innerHTML = '<div></div><p></p>'
    const elem = document.querySelector('p')
    for (const key of ['aspect', markup, 'back\\slash', 'aspect', markup, 'back\\slash'])
      api.inspect(elem, key, { debug: true, [key]: 1 })
    const looks = [...document.querySelectorAll('.look')]
    expect(looks.map(look => look.dataset.key)).to.eql(['aspect', markup, 'back\\slash'])
    expect(looks[1].textContent).to.be(`${markup} ⇒`)
    expect(document.querySelector('b')).to.be(null)
  })
})

describe('CODE', () => {
  // runs the lines on a page of the lineup, answers what came of it
  async function code(text, { state = {}, isOwner = false, remote = false, ghost = false, click = false } = {}) {
    const nest = tree(text.split('\n'), [], 0)
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div class="page ${ghost ? 'ghost' : ''}" data-key="k"><div class="item"><div>${format(nest)}</div></div></div>`,
    )
    const page = document.body.lastElementChild
    const story = [{ type: 'code', text: 'export default () => { globalThis.ran = true }' }]
    const pageObject = { getRawPage: () => ({ story }), isRemote: () => remote, getRemoteSite: () => 'example.com' }
    global.wiki = {
      lineup: { atKey: () => pageObject },
      neighborhoodObject: { sites: {} },
      dialog() {},
      doInternalLink() {},
    }
    window.isOwner = isOwner
    global.ran = false
    const ticks = []
    const ticker = tick => ticks.push(tick) && { api: { stop() {} } }
    const context = { site: 'example.com', slug: 'x', itemId: 'i', title: 'x', page: { journal: [] } }
    run(nest, { context, ...state, api: { ...api, ticker, sourceData: () => [], showResult() {} } })
    if (click) page.querySelector('button').click()
    await delay(20)
    page.querySelector('[data-choice]')?.click()
    await delay(20)
    for (const tick of ticks) await tick()
    await delay(20)
    return global.ran
  }
  it('waits for a click, on a page of the logged in owner too', async () => {
    for (const place of [{}, { remote: true }, { ghost: true }]) {
      expect(await code('CODE', { ...place, isOwner: true })).to.be(false)
      expect(await code('CODE', place)).to.be(false)
      expect(await code('CLICK\n CODE', { ...place, isOwner: true })).to.be(false)
      expect(await code('CLICK\n CODE', { ...place, click: true })).to.be(true)
    }
  })
  it('runs in TICK once clicked', async () => {
    expect(await code('TICK 2\n CODE')).to.be(false)
    expect(await code('TICK 2\n CODE', { click: true })).to.be(true)
    expect(await code('CLICK\n TICK 2\n  CODE', { state: { tick: 1 }, click: true })).to.be(true)
  })
  it('is not started by any other block', async () => {
    const aspect = [{ result: [{ graph: { nodes: [{ type: 'word', props: { name: 'word' } }] } }] }]
    const state = { tick: 1, aspect, page: { title: 'x', story: [] }, items: [], assets: [], tsv: '' }
    window.open = () => ({ location: { pathname: '/plugins/solo/dialog/' }, postMessage() {} })
    global.$ = () => ({ on() {}, data: () => state.page })
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ mech: [], state, story: [], journal: [{ type: 'create', date: 1 }] }),
    })
    const args = { TICK: '2', SLEEP: '1', FROM: 'example.com/x', GET: 'example.com', PREVIEW: 'page' }
    for (const op of Object.keys(blocks)) {
      const line = `${op} ${args[op] || 'word'}`
      for (const text of [`${line}\n CODE`, `${line}\nCODE`, `${line}\nTICK 2\n CODE`, `TICK 2\n ${line}\n  CODE`])
        expect([text, await code(text, { state: { ...state }, isOwner: true })]).to.eql([text, false])
    }
    await delay(1100) // what waited in SLEEP
    expect(global.ran).to.be(false)
  })
  it('runs below any other block once clicked above it', async () => {
    const aspect = [{ result: [{ name: 'word', graph: { nodes: [{ type: 'word', props: { name: 'word' } }] } }] }]
    const datalog = { type: 'datalog', text: 'SENSOR word http://example.com' }
    const assets = [{ id: 'i', result: { 'pages/x': { '/assets': ['x.txt'] } } }]
    const state = { tick: 1, aspect, page: { title: 'x', story: [datalog] }, assets }
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ story: [datalog], journal: [{ type: 'create', date: 1 }], a: 1 }),
      text: async () => 'text',
    })
    for (const line of [
      'FROM example.com/x',
      'SENSOR word',
      'SOURCE word',
      'UNTIL word',
      'FILE txt',
      'SLEEP 1',
      'TOGETHER',
    ]) {
      const text = `${line}\n  CODE`
      expect([text, await code(` ${text}`.trim(), { state: { ...state } })]).to.eql([text, false])
      expect([text, await code(`CLICK\n ${text}`, { state: { ...state } })]).to.eql([text, false])
      expect([text, await code(`CLICK\n ${text}`, { state: { ...state }, click: true })]).to.eql([text, true])
    }
  })
})

describe('PRINT', () => {
  async function print(way, info, page) {
    const node = name => ({ props: { name } })
    const clicks = {
      source: 'WALK 1 clicks',
      result: [{ name: info.slug, graph: { nodes: [node(info.title), node('Not Here')] } }],
    }
    const files = []
    const troubles = []
    const mock = {
      ...api,
      inspect() {},
      status() {},
      trouble: (elem, message) => troubles.push(message),
      jfetch: async () => page,
      download: text => files.push(text),
    }
    const state = { api: mock, aspect: [clicks], neighborhood: [info] }
    await blocks.PRINT.emit({ elem: {}, command: 'PRINT', args: [way], state })
    expect(troubles).to.eql([])
    return { doc: parse(files[0]), items: state.items }
  }
  const info = { slug: 'some-page', domain: 'example.com', title: 'Some Page', synopsis: 'See [[Other Page]].' }
  const odd = {
    slug: `some-page${markup}`,
    domain: `example.com${markup}`,
    title: `Some Page${markup}`,
    synopsis: `${markup} [[Q & A ${markup}]] [http://example.com ${markup}`,
  }

  it('outline shows text as text', async () => {
    const { doc } = await print('outline', odd, {})
    expect(doc.querySelectorAll('b').length).to.be(1)
    expect(doc.querySelector('b').textContent).to.be(odd.title)
    expect(doc.querySelector('b').title).to.be(odd.domain)
    expect(doc.querySelector('p').id).to.be(odd.slug)
  })
  it('outline keeps links', async () => {
    const synopsis = 'See [[Q & A]] and [http://example.com there].'
    const { doc } = await print('outline', { ...info, synopsis }, {})
    expect(doc.querySelector('p').innerHTML).to.contain('See <a href="#q--a">Q &amp; A</a> and <i>there</i>.')
  })
  it('draft shows titles, paragraphs and item types as text', async () => {
    const story = [
      { type: 'paragraph', text: `${markup} [[Other ${markup}]]` },
      { type: markup, text: '' },
    ]
    const { doc } = await print('draft', odd, { story, journal: [] })
    expect(doc.querySelector('b')).to.be(null)
    expect(doc.querySelector('section').id).to.be(odd.slug)
    expect(doc.querySelector('h3').textContent).to.be(odd.title)
    expect(doc.querySelectorAll('section p')[1].textContent).to.be(`Item type "${markup}" omitted.`)
  })
  it('draft keeps html and markdown, cleaned', async () => {
    const html = `<b title="kept">bold</b> [[Other Page]] <i onfocus="0">it</i><script>0</script><style>p{}</style>`
    const story = [
      { type: 'html', text: html },
      { type: 'markdown', text: `**strong** ${html}` },
    ]
    const { doc } = await print('draft', info, { story, journal: [] })
    expect(doc.querySelectorAll('b[title="kept"]').length).to.be(2)
    expect(doc.querySelectorAll('a[href="#other-page"]').length).to.be(2)
    expect(doc.querySelectorAll('strong').length).to.be(1)
    expect(doc.querySelectorAll('i').length).to.be(2)
    expect(doc.querySelectorAll('script, style, [onfocus]').length).to.be(0)
  })
  it('html items for the page show text as text', async () => {
    const story = [{ type: markup, text: '' }]
    const journal = [{ type: 'fork', site: markup }]
    const { items } = await print('draft', odd, { story, journal })
    const doc = parse(
      items
        .filter(item => item.type == 'html')
        .map(item => item.text)
        .join(''),
    )
    expect(doc.querySelectorAll('details').length).to.be.greaterThan(3)
    expect(doc.querySelector('b')).to.be(null)
    expect(doc.body.textContent).to.contain(markup)
  })
})
