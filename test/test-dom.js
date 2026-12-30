// Inspect and PRINT against a real DOM, text from pages included.
import { describe, it, before } from 'node:test'
import expect from 'expect.js'
import { JSDOM } from 'jsdom'

let api, blocks
before(async () => {
  global.window = new JSDOM('<body></body>').window
  window.plugins = {}
  global.document = window.document
  ;({ api, blocks } = await import('../src/client/blocks.js'))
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
