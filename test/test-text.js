// What a page or a site supplies appears as text, never as markup.
import { describe, it } from 'node:test'
import expect from 'expect.js'
import { api, blocks } from '../src/client/blocks.js'
import thing from 'universal-thing'

const markup = `<b title="x">bold</b>`
const plain = html => expect(html).not.to.contain('<b ')
const quiet =
  () =>
  ({ type, path }) =>
    type == 'call' && path[0] == 'match' ? null : undefined

describe('text from a page stays text', () => {
  it('status shows command and text', () => {
    const elem = thing()
    api.status(elem, `HELLO ${markup}`, markup)
    plain(elem.innerHTML)
    expect(elem.innerHTML).to.contain('HELLO &lt;b title=&quot;x&quot;&gt;bold')
  })
  it('report shows its command', () => {
    const elem = thing()
    api.report(elem, `REPORT ${markup}`, '<i>54</i>')
    plain(elem.innerHTML)
    expect(elem.innerHTML).to.contain('<i>54</i>')
  })
  it('trouble shows its message', () => {
    const elem = thing(quiet())
    api.trouble(elem, `Expect "${markup}" in state`)
    elem[thing.logSymbol].find(log => log.type == 'call' && log.path[0] == 'addEventListener').args[1]()
    plain(elem.outerHTML)
  })
  it('inspect shows its key', () => {
    const look = { classList: { add() {} }, dataset: {}, querySelector: () => ({ addEventListener() {} }) }
    global.document = { createElement: () => look }
    const div = { querySelectorAll: () => [], insertAdjacentElement() {} }
    api.inspect({ previousElementSibling: div }, markup, { debug: true })
    plain(look.innerHTML)
  })
  it('REPORT shows its value', () => {
    const seen = []
    const mock = { inspect() {}, report: (elem, command, html) => seen.push(html) }
    blocks.REPORT.emit({ elem: {}, command: 'REPORT', args: [], state: { api: mock, temperature: markup } })
    plain(seen[0])
  })
  it('FILE shows its command and file names', () => {
    global.window = { location: { host: 'example.com' } }
    const elem = thing()
    const assets = [{ id: '1', result: { pages: { [`//"${markup}/assets`]: [`${markup}.tsv`] } } }]
    const stuff = { command: `FILE .tsv ${markup}`, args: ['.tsv'], body: [{ command: 'HELLO' }] }
    blocks.FILE.emit({ elem, ...stuff, state: { api, assets } })
    plain(elem.innerHTML)
    expect(elem.innerHTML).to.contain('.tsv ▶')
  })
  it('POPUP shows state keys and image names', () => {
    const seen = []
    global.wiki = { dialog: (title, html) => seen.push(html) }
    const elem = { innerText: 'POPUP' }
    blocks.POPUP.emit({ elem, args: ['state'], state: { [markup]: markup } })
    blocks.POPUP.emit({ elem, args: ['images'], state: { commons: { here: { items: [markup] } } } })
    seen.forEach(plain)
    expect(seen.length).to.be(2)
  })
  it('closeTags parses where nothing loads or runs', () => {
    const made = []
    global.document = { createElement: tag => made.push(tag) && {} }
    api.closeTags(markup)
    expect(made).to.eql(['template'])
  })
})
