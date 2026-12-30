// The commands for discourse graphs on two sites that both have a page Claim A.
import { describe, it, before } from 'node:test'
import expect from 'expect.js'
import { JSDOM } from 'jsdom'

const [A, B] = ['a.test', 'b.test']
const markup = `"'><b title="x">bold</b>`
const fold = text => ({ type: 'pagefold', text })
const paragraph = text => ({ type: 'paragraph', text })
const reference = (site, slug) => ({ type: 'reference', site, slug })
const page = (domain, slug, title, date, story, links = {}) => ({ domain, slug, title, date, story, links })
const pages = [
  page(
    A,
    'question-q',
    'Question Q',
    400,
    [
      paragraph('[[Not Typed]]'),
      fold(' Claims! '),
      paragraph('[[Claim A]] and [[b.test/Claim A]], not [[https://example.com/x]]'),
      reference(A, 'missing'),
      fold('graph'),
      paragraph('[[Not Typed]]'),
    ],
    { 'claim-a': 1 },
  ),
  page(A, 'claim-a', 'Claim A', 100, [
    fold('support'),
    reference(B, 'evidence'),
    fold('question'),
    paragraph('[[Question Q]]'),
  ]),
  page(B, 'claim-a', 'Claim A', 300, [fold('oppose'), paragraph('[[Evidence]]')], { evidence: 1 }),
  page(B, 'evidence', 'Evidence', 200, []),
  page(B, 'broken', 'Broken', 50, 'no story'),
]

let api, blocks, run, tree, format, delay, typedEdges, isSite
before(async () => {
  global.window = new JSDOM('<body></body>', { url: `https://${A}/` }).window
  window.plugins = {}
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    get() {
      return this.textContent
    },
  })
  global.document = window.document
  global.location = window.location
  ;({ api, run } = await import('../src/client/blocks.js'))
  ;({ tree, format, delay } = await import('../src/client/mech.js'))
  ;({ blocks, typedEdges, isSite } = await import('../src/client/discourse.js'))
  global.fetch = async url => {
    const found = pages.find(({ domain, slug }) => url == `//${domain}/${slug}.json`)
    if (!found) throw new Error('unreachable')
    return { ok: true, json: async () => found }
  }
})

// runs the lines on the page Question Q of site A
async function mech(text, { sites = [A, B], extra = [], state = {} } = {}) {
  const nest = tree(text.split('\n'), [], 0)
  document.body.innerHTML = `<div class="page" data-key="k"><div class="item"><div>${format(nest)}</div></div></div>`
  const neighbors = Object.fromEntries(
    sites.map(site => [site, { sitemap: [...pages, ...extra].filter(({ domain }) => domain == site) }]),
  )
  global.wiki = {
    neighborhoodObject: { sites: neighbors },
    lineup: { atKey: () => ({ getSlug: () => 'question-q', getRemoteSite: host => host }) },
  }
  Object.assign(state, { api })
  await run(nest, state)
  await delay(20)
  return { state, text: document.body.textContent, trouble: document.querySelectorAll('.trouble').length }
}
const names = graph => graph.nodes.map(node => node.props.name)
const triples = ({ nodes, rels }) =>
  rels.map(({ type, from, to }) => `${nodes[from].props.name} ${type} ${nodes[to].props.name}`).sort()

describe('discourse', () => {
  it('EXTRACT reads the links in the folds', async () => {
    const { state, text } = await mech('NEIGHBORS\nEXTRACT', { extra: [page(B, 'gone', 'Gone', 10)] })
    expect(state.discourse.edges).to.eql([
      { fromId: 'a.test+question-q', toId: 'a.test+claim-a', role: 'claim' },
      { fromId: 'a.test+question-q', toId: 'b.test+claim-a', role: 'claim' },
      { fromId: 'a.test+question-q', toId: 'a.test+missing', role: 'claim' },
      { fromId: 'b.test+claim-a', toId: 'b.test+evidence', role: 'oppose' },
      { fromId: 'a.test+claim-a', toId: 'b.test+evidence', role: 'support' },
      { fromId: 'a.test+claim-a', toId: 'a.test+question-q', role: 'question' },
    ])
    expect(text).to.contain('EXTRACT ⇒ parsed 4/6 pages, 6 typed edges')
    expect((await mech('NEIGHBORS\nEXTRACT 1')).text).to.contain('parsed 1/1 pages, 3 typed edges')
  })
  it('EDGES lists them, by role and count', async () => {
    expect((await mech('NEIGHBORS\nEXTRACT\nEDGES')).text).to.contain('EDGES ⇒ 6/6 edges')
    expect((await mech('NEIGHBORS\nEXTRACT\nEDGES claims 2')).text).to.contain('EDGES claims 2 ⇒ 2/3 edges')
    expect(document.querySelectorAll('summary').length).to.be(1)
    expect([...document.querySelectorAll('td a')].map(a => a.getAttribute('href'))).to.eql([
      '//a.test/view/question-q',
      '//a.test/view/claim-a',
      '//a.test/view/question-q',
      '//b.test/view/claim-a',
    ])
    expect((await mech('NEIGHBORS\nEXTRACT\nEDGES words')).trouble).to.be(1)
  })
  it('EDGES shows text as text and links to sites only', async () => {
    const edges = [{ fromId: `${A}+x${markup}`, toId: `${B}/${markup}+x`, role: 'claim' }]
    await mech('EDGES', { state: { discourse: { edges } } })
    expect(document.querySelector('b')).to.be(null)
    expect(document.querySelectorAll('td a').length).to.be(1)
    for (const site of ['example.org', 'localhost:3000', '127.0.0.1:80', '[::1]:3000', 'bücher.example'])
      expect([site, isSite(site)]).to.eql([site, true])
    for (const site of ['', 'x/y', 'x?y', 'x#y', 'u@x', 'x\\y', 'x"y', "x'y", 'x><b', 'javascript:x', 'x:99999', 'x\n'])
      expect([site, isSite(site)]).to.eql([site, false])
  })
  it('WALK starts from pages with the role, twins resolve at the linking site', async () => {
    for (const sites of [
      [A, B],
      [B, A],
    ]) {
      const { state } = await mech('NEIGHBORS\nEXTRACT\nWALK 60 claims\nWALK 30 opposes', { sites })
      const [claims, opposes] = state.aspect.map(({ result }) => result)
      expect(claims.map(({ name }) => name)).to.eql(['Question Q'])
      expect(claims[0].graph.nodes.map(({ props }) => props.site)).to.eql([A, A])
      expect(opposes.map(({ graph }) => names(graph))).to.eql([['Claim\nA', 'Question\nQ', 'Evidence']])
      expect(document.querySelector('.item').aspectData().length).to.be(2)
    }
  })
  it('WALK is as before without a role', async () => {
    expect((await mech('NEIGHBORS\nWALK 2 hubs')).state.aspect.length).to.be(1)
    expect((await mech('NEIGHBORS\nWALK words')).trouble).to.be(1)
    expect((await mech('NEIGHBORS\nWALK claims')).trouble).to.be(1)
  })
  it('TRAVERSE follows links to the site they name', async () => {
    for (const sites of [
      [A, B],
      [B, A],
    ]) {
      const { state, text } = await mech('NEIGHBORS\nEXTRACT\nTRAVERSE', { sites })
      const [{ graph }] = state.aspect[0].result
      expect(triples(graph)).to.eql([
        'a.test/claim-a question a.test/question-q',
        'a.test/claim-a support b.test/evidence',
        'a.test/question-q claim a.test/claim-a',
        'a.test/question-q claim a.test/missing',
        'a.test/question-q claim b.test/claim-a',
        'b.test/claim-a oppose b.test/evidence',
      ])
      expect(text).to.contain('6 relations, 5 nodes, 1 unresolved')
    }
    const { state } = await mech('NEIGHBORS\nEXTRACT\nTRAVERSE claim')
    expect(state.aspect[0].result[0].graph.rels.length).to.be(3)
  })
  it('WALK and TRAVERSE leave no earlier graph when they find nothing', async () => {
    const lines = ['WALK 1 hubs', 'WALK claims', 'TRAVERSE']
    const { state } = await mech(`NEIGHBORS\nEXTRACT\n${lines.join('\n')}`)
    const elems = Object.fromEntries(state.aspect.map(({ id, source }) => [source, document.getElementById(id)]))
    expect(Object.keys(elems)).to.eql(lines)
    const again = line => blocks[line.split(' ')[0]].emit({ elem: elems[line], command: line, args: [], state })
    const sources = () => state.aspect.map(({ source }) => source)
    const shown = () => document.querySelector('.item').aspectData().length
    const { edges } = state.discourse
    state.discourse = { edges: [] }
    again('WALK claims')
    expect(sources()).to.eql(['WALK 1 hubs', 'TRAVERSE'])
    expect(shown()).to.be(2)
    again('TRAVERSE')
    expect(sources()).to.eql(['WALK 1 hubs'])
    expect(shown()).to.be(1)
    state.neighborhood = []
    again('WALK 1 hubs')
    expect('aspect' in state).to.be(false) // so SOLO says that it has none
    expect(shown()).to.be(0)
    state.discourse = { edges }
    again('TRAVERSE')
    expect(sources()).to.eql(['TRAVERSE'])
    expect(shown()).to.be(1)
  })
  it('asks for what it needs', async () => {
    for (const op of [
      'EXTRACT',
      'EDGES',
      'TRAVERSE',
      'NEIGHBORS\nEDGES',
      'NEIGHBORS\nTRAVERSE',
      'NEIGHBORS\nEXTRACT\nTRAVERSE x',
    ])
      expect([op, (await mech(op)).trouble]).to.eql([op, 1])
  })
  it('starts no block below it', async () => {
    let started = 0
    const { emit } = blocks.HELLO
    blocks.HELLO.emit = () => started++
    for (const op of ['EXTRACT', 'EDGES', 'WALK claims', 'TRAVERSE']) await mech(`NEIGHBORS\nEXTRACT\n${op}\n HELLO`)
    blocks.HELLO.emit = emit
    expect(started).to.be(0)
  })
  it('survives odd pages', () => {
    const story = [
      null,
      {},
      { type: 'pagefold' },
      fold('claim'),
      { type: 'paragraph' },
      paragraph('[[ ]] [[|x]] [[/x]]'),
    ]
    expect(typedEdges(story, `${A}+x`)).to.eql([{ fromId: `${A}+x`, toId: `${A}+x`, role: 'claim' }])
  })
})
