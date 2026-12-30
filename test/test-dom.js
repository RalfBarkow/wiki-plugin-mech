// Inspect and PRINT against a real DOM, text from pages included.
import { describe, it, before, after } from 'node:test'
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
      getPlugin: async () => ({ show() {} }),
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

describe('a click on ▶', () => {
  // a page whose CODE counts its runs; LATER keeps what it was given, to run its body at another time
  let story, page, ran, later, ticks
  function show(text, state) {
    const nest = tree(text.split('\n'), [], 0)
    page?.remove()
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div class="page" data-key="k"><div class="story">
        <div class="item mech"><div>${format(nest)}</div></div><div class="item code">code</div></div></div>`,
    )
    page = document.body.lastElementChild
    story = [
      { type: 'mech', id: 'i', text },
      { type: 'code', id: 'c', text: 'export default () => { globalThis.runs++ }' },
    ]
    global.runs = 0
    ran = () => global.runs
    later = []
    ticks = []
    const pageObject = { getRawPage: () => ({ story }), isRemote: () => false }
    global.wiki = { lineup: { atKey: () => pageObject } }
    const ticker = tick => ticks.push(tick) && { api: { stop() {} } }
    run(nest, { context: { itemId: 'i' }, ...state, api: { ...api, ticker } })
  }
  const click = async (nth = 0) => {
    page.querySelectorAll('button.button')[nth].click()
    await delay(20)
  }
  const tick = async () => {
    for (const each of ticks) await each()
    await delay(20)
  }
  // as the client does: the text of the page and what is seen of it
  const codeItem = () => page.querySelector('.item.code')
  const edit = text => {
    story[1] = { ...story[1], text }
    codeItem().textContent = text
  }
  const runLater = async nth => {
    later[nth]()
    await delay(20)
  }
  before(() => {
    blocks.LATER = { emit: ({ body, state, initiator }) => later.push(() => run(body, state, initiator)) }
  })
  after(() => {
    delete blocks.LATER
  })

  it('holds until all it started has ended', async () => {
    let answer
    global.fetch = () => new Promise(resolve => (answer = resolve))
    const json = async () => ({ story: [{ type: 'datalog', text: 'SENSOR a http://example.com' }] })
    show('CLICK\n FROM example.com/x\n  SENSOR a\n   CODE')
    await click()
    answer({ ok: true, json })
    await delay(20)
    expect(ran()).to.be(0)
    answer({ ok: true, json: async () => ({ a: 1 }) })
    await delay(20)
    expect(ran()).to.be(1)
  })
  it('starts nothing once that has ended', async () => {
    show('CLICK\n LATER\n  CODE')
    await click()
    await runLater(0)
    expect(ran()).to.be(0)
  })
  it('does not renew an earlier one', async () => {
    show('CLICK\n LATER\n  CODE\n SLEEP 1')
    await click()
    await delay(1100)
    await click()
    await runLater(0)
    expect(ran()).to.be(0)
    await runLater(1)
    expect(ran()).to.be(1)
    await delay(1100)
  })
  it('holds for the ticks of TICK and not after the last', async () => {
    show('TICK 2\n LATER\n  CODE\n CODE')
    await click()
    await tick()
    await runLater(0)
    expect(ran()).to.be(2)
    await tick()
    expect(ran()).to.be(3)
    await tick() // ends
    await runLater(1)
    expect(ran()).to.be(3)
  })
  it('ends with the TICK whose body fails', async () => {
    show('TICK 9\n LATER\n  CODE\n FAIL')
    blocks.FAIL = { emit: () => Promise.reject(new Error('failed')) }
    await click()
    await ticks[0]().catch(() => {})
    delete blocks.FAIL
    await runLater(0)
    expect(ran()).to.be(0)
  })
  it('ends with the TICK that UNTIL stops', async () => {
    const aspect = [{ result: [{ name: 'word', graph: { nodes: [{ type: 'word', props: { name: 'word' } }] } }] }]
    show('TICK 9\n LATER\n  CODE\n UNTIL word', { aspect })
    await click()
    await tick()
    await tick()
    await runLater(0)
    expect(later.length).to.be(1)
    expect(ran()).to.be(0)
  })
  const changes = {
    'code is changed': () => edit(''),
    'code is changed and changed back': () => {
      const { text } = story[1]
      edit('')
      edit(text)
    },
    'code is added': () => codeItem().insertAdjacentHTML('afterend', '<div class="item code"></div>'),
    'code is moved': () => page.querySelector('.story').prepend(codeItem()),
    'code is removed': () => codeItem().remove(),
    'Mech item is opened to edit': () => (page.querySelector('.item.mech').innerHTML = '<textarea></textarea>'),
    'Mech item is drawn again': () => (page.querySelector('.item.mech').innerHTML += ''),
    'page is closed': () => page.remove(),
    'page is closed and opened again': () => {
      page.remove()
      document.body.append(page)
    },
  }
  for (const [name, change] of Object.entries(changes)) {
    it(`ends for good when the ${name}`, async () => {
      show('CLICK\n SLEEP 1\n CODE')
      await click()
      change()
      await delay(1100)
      expect(ran()).to.be(0)
      show('TICK 3\n CODE')
      await click()
      await tick()
      change()
      await tick()
      expect(ran()).to.be(1)
    })
  }
  it('goes on when something else on the page changes', async () => {
    show('CLICK\n SLEEP 1\n CODE')
    await click()
    page.querySelector('.story').insertAdjacentHTML('beforeend', '<div class="item paragraph">x</div>')
    page.querySelector('.item.paragraph').textContent = 'y'
    await delay(1100)
    expect(ran()).to.be(1)
  })
  it('runs the code of that moment, whatever the page says by then', async () => {
    show('CLICK\n SLEEP 1\n CODE')
    await click()
    story[1] = { ...story[1], text: 'export default () => { globalThis.runs = 9 }' } // seen by no one
    await delay(1100)
    expect(ran()).to.be(1)
  })
  it('that has ended loads no code', async () => {
    show('CLICK\n CODE\n LATER\n  CODE')
    edit('globalThis.runs += 10; export default () => {}')
    await click()
    expect(ran()).to.be(10)
    edit(story[1].text + '// other')
    show('CLICK\n SLEEP 1\n CODE')
    edit('globalThis.runs += 100; export default () => {}')
    await click()
    edit(story[1].text)
    await delay(1100)
    expect(ran()).to.be(0)
  })
  it('that ends while code is loaded calls none of it', async () => {
    show('CLICK\n CODE')
    page.querySelector('button').click()
    edit(story[1].text)
    await delay(20)
    expect(ran()).to.be(0)
  })
  describe('goes on with the file chosen below it', () => {
    const choose = async () => {
      page.querySelector('[data-choice]').click()
      await delay(20)
    }
    before(() => {
      global.fetch = async () => ({ text: async () => 'text' })
    })
    const assets = [{ id: 'a', result: { 'pages/x': { '/assets': ['x.txt'] } } }]
    it('once', async () => {
      show('CLICK\n FILE txt\n  CODE', { assets })
      await click()
      const choice = page.querySelector('[data-choice]')
      await choose()
      expect(ran()).to.be(1)
      choice.click()
      await delay(20)
      expect(ran()).to.be(1)
      await click()
      await choose()
      expect(ran()).to.be(2)
    })
    it('unless the code was changed and changed back before', async () => {
      show('CLICK\n FILE txt\n  CODE', { assets })
      await click()
      changes['code is changed and changed back']()
      await choose()
      expect(ran()).to.be(0)
    })
  })
})

describe('SOLO', () => {
  async function solo(plugin) {
    document.body.innerHTML = '<div class="page" data-key="k"><p></p></div>'
    const elem = document.querySelector('p')
    const troubles = []
    const opened = []
    window.open = url => opened.push(url) && { location: {}, addEventListener() {} }
    global.wiki = { getPlugin: async name => (name == 'solo' ? plugin : undefined) }
    const state = {
      api: { ...api, trouble: (elem, message) => troubles.push(message) },
      aspect: [{ id: 'a', source: 'WALK', result: [{ name: 'x', graph: { nodes: [], rels: [] } }] }],
    }
    await blocks.SOLO.emit({ elem, command: 'SOLO', args: [], state })
    expect(opened).to.eql([])
    expect(window.soloListener).to.be(undefined)
    return { troubles, elem, state }
  }
  it('hands its aspects to the Solo plugin', async () => {
    const shown = []
    const { troubles, elem, state } = await solo({ show: batch => shown.push(batch) })
    expect(troubles).to.eql([])
    expect(shown).to.eql([
      { type: 'batch', pageKey: 'k', sources: [{ source: 'WALK', aspects: state.aspect[0].result }] },
    ])
    expect(elem.textContent).to.contain('1 sources, 1 aspects')
  })
  it('says so when the Solo plugin is missing or too old', async () => {
    for (const plugin of [undefined, { emit() {} }]) {
      const { troubles } = await solo(plugin)
      expect(troubles).to.eql(['SOLO expects a Solo plugin on this wiki that can show aspects from Mech.'])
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
