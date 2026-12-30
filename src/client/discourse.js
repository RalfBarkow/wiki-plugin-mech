// Mech with commands for discourse graphs: pages whose folds "question", "claim", "support" and "oppose"
// hold links to other pages. A bundle of its own, for the sites that want them; mech.js stays without.
//
//   EXTRACT [count]                      typed links of the neighborhood's pages, the newest first
//   EDGES [role] [count]                 lists them
//   WALK [count] questions               graphs around the pages with such links, also claims, supports, opposes
//   TRAVERSE [role ...]                  follows them from this page
//
// Ported from RalfBarkow/wiki, integrations/mech at 1dbedae. None of them runs the blocks indented below it.
import { blocks } from './blocks.js'
import { asSlug, expand as asText } from './mech.js'
import { Graph } from './graph/graph.js'
import { walks } from './library.js'

const ROLES = ['question', 'claim', 'support', 'oppose']
const DEPTH = 4
const asRole = word => ROLES.find(role => [role, `${role}s`].includes(word.trim().toLowerCase()))
const asId = info => `${info.domain}+${info.slug}`
const fromId = id => ({ site: id.slice(0, id.indexOf('+')), slug: id.slice(id.indexOf('+') + 1) })
const isCount = arg => /^[1-9][0-9]*$/.test(arg)

// E X T R A C T

function links(item, site) {
  if (item?.type == 'reference' && item.slug) return [{ site: item.site || site, slug: item.slug }]
  if (item?.type != 'paragraph' || typeof item.text != 'string') return []
  return [...item.text.matchAll(/\[\[([^\]]+)\]\]/g)]
    .map(match => match[1].split('|')[0].trim())
    .filter(target => !target.includes('://'))
    .map(target => (target.includes('/') ? target.split('/') : [site, target]))
    .map(([where, title]) => ({ site: where || site, slug: asSlug(title) }))
    .filter(link => link.slug)
}

export function typedEdges(story, id) {
  const { site } = fromId(id)
  const edges = []
  let role
  for (const item of story)
    if (item?.type == 'pagefold') role = asRole(String(item.text ?? '').replace(/[^\w\s]/g, ''))
    else if (role)
      for (const link of links(item, site)) edges.push({ fromId: id, toId: `${link.site}+${link.slug}`, role })
  return edges
}

async function extract_emit({ elem, command, args, state }) {
  if (!state.neighborhood) return state.api.trouble(elem, `EXTRACT expects state.neighborhood, like from NEIGHBORS.`)
  const scope = state.neighborhood.toSorted((a, b) => b.date - a.date).slice(0, args.find(isCount))
  const edges = []
  let parsed = 0
  for (const info of scope) {
    const page = await state.api.jfetch(`//${info.domain}/${info.slug}.json`).catch(() => null)
    if (!Array.isArray(page?.story)) continue
    parsed++
    edges.push(...typedEdges(page.story, asId(info)))
  }
  state.discourse = { edges }
  state.api.status(elem, command, ` ⇒ parsed ${parsed}/${scope.length} pages, ${edges.length} typed edges`)
}

// E D G E S

// a site is a host, perhaps with a port; anything else would lead a link astray
export function isSite(site) {
  return !/[\s/\\?#@%+"'<>`]/.test(site) && URL.canParse(`https://${site}/`)
}

function edges_emit({ elem, command, args, state }) {
  if (!state.discourse) return state.api.trouble(elem, `EDGES expects state.discourse, like from EXTRACT.`)
  const words = args.filter(arg => !isCount(arg))
  const want = words.map(asRole)
  if (want.includes(undefined)) return state.api.trouble(elem, `EDGES expects a role from ${ROLES.join(', ')}.`)
  const all = state.discourse.edges.filter(edge => !want.length || want.includes(edge.role))
  const edges = all.slice(0, args.find(isCount))
  const titles = new Map(state.neighborhood?.map(info => [asId(info), info.title]))
  const show = id => {
    const { site, slug } = fromId(id)
    const title = asText(titles.get(id) || slug)
    if (!isSite(site)) return `${title} (no such site)`
    return `<a href="//${asText(site)}/view/${encodeURIComponent(slug)}" title="${asText(site)}">${title}</a>`
  }
  const sections = ROLES.map(role => {
    const rows = edges
      .filter(edge => edge.role == role)
      .map(edge => `<tr><td>${show(edge.fromId)}</td><td>${show(edge.toId)}</td></tr>`)
    if (!rows.length) return ''
    return `<details><summary>${role} (${rows.length})</summary><table><tr><th>from</th><th>to</th></tr>${rows.join('')}</table></details>`
  })
  state.api.status(elem, command, ` ⇒ ${edges.length}/${all.length} edges`)
  state.api.response(elem, sections.join(''))
}

// W A L K   A N D   T R A V E R S E

function publish({ elem, command, state }, aspects) {
  state.aspect ||= []
  const obj = state.aspect.find(obj => obj.id == elem.id)
  if (obj) obj.result = aspects
  else state.aspect.push({ id: elem.id, result: aspects, source: command })
  state.api.publishSourceData(elem, 'aspect', state.aspect.map(obj => obj.result).flat())
}

// api.host has no answer, so the host is asked here
const pageId = pageObject => `${pageObject.getRemoteSite(location.host) || location.host}+${pageObject.getSlug()}`
const thisPage = ({ elem, state }) => state.api.lineupAtKey(state.api.thisLineupKey(elem))

const walk = blocks.WALK.emit
function walk_emit(stuff) {
  const { elem, command, state } = stuff
  const [, count = 5, word] = command.match(/^WALK +(?:(\d+) +)?(\w+)$/) || []
  const role = word && asRole(word)
  if (!role) return walk(stuff)
  if (!state.neighborhood) return state.api.trouble(elem, `WALK expects state.neighborhood, like from NEIGHBORS.`)
  if (!state.discourse) return state.api.trouble(elem, `WALK ${word} expects state.discourse, like from EXTRACT.`)
  const having = new Set(state.discourse.edges.filter(edge => edge.role == role).map(edge => edge.fromId))
  const lineup = new Set([...state.api.lineupPages(elem), thisPage(stuff)].map(pageId))
  const near = [...having].filter(id => lineup.has(id))
  const from = new Set(near.length ? near : having) // with none in the lineup, those of the whole neighborhood
  const recent = state.neighborhood.toSorted((a, b) => b.date - a.date)
  const aspects = recent
    .filter(info => from.has(asId(info)))
    .slice(0, count)
    .flatMap(info => {
      // where sites have pages of the same name, that of the linking site comes first, then the newest
      const own = recent.filter(other => other.domain == info.domain)
      const others = recent.filter(other => other.domain != info.domain)
      const { title, domain: site, slug } = info
      return walks(1, 'references', [...own, ...others], { references: () => [{ title, site, slug }] })
    })
  const nodes = aspects.map(({ graph }) => graph.nodes).flat()
  state.api.status(elem, command, ` ⇒ ${aspects.length} aspects, ${nodes.length} nodes`)
  if (aspects.length) publish(stuff, aspects)
}

// breadth-first; a page is found at the site its link names or nowhere, twins elsewhere are only mentioned
export function traverse(edges, neighborhood, root, roles) {
  const infos = new Map(neighborhood.map(info => [asId(info), info]))
  const graph = new Graph()
  const node = id => {
    const { site, slug } = fromId(id)
    const name = `${site}/${slug}`
    const info = infos.get(id)
    if (info) return graph.addUniqNode('WikiPage', { name, site, slug, title: info.title })
    const twins = neighborhood.filter(info => info.slug == slug).map(info => info.domain)
    return graph.addUniqNode('UnresolvedLink', { name, slug, twins: twins.join(' ') })
  }
  const seen = new Set([root])
  const done = new Set()
  let here = [root]
  for (let depth = 0; depth < DEPTH && here.length; depth++) {
    const next = []
    for (const { fromId, toId, role } of edges.filter(
      edge => roles.includes(edge.role) && here.includes(edge.fromId),
    )) {
      const key = `${fromId} ${role} ${toId}`
      if (done.has(key)) continue
      done.add(key)
      graph.addRel(role, node(fromId), node(toId))
      if (!infos.has(toId) || seen.has(toId)) continue
      seen.add(toId)
      next.push(toId)
    }
    here = next
  }
  return graph
}

function traverse_emit(stuff) {
  const { elem, command, args, state } = stuff
  if (!state.neighborhood) return state.api.trouble(elem, `TRAVERSE expects state.neighborhood, like from NEIGHBORS.`)
  if (!state.discourse) return state.api.trouble(elem, `TRAVERSE expects state.discourse, like from EXTRACT.`)
  const roles = args.length ? args.map(asRole) : ROLES
  if (roles.includes(undefined)) return state.api.trouble(elem, `TRAVERSE expects roles from ${ROLES.join(', ')}.`)
  const root = pageId(thisPage(stuff))
  const graph = traverse(state.discourse.edges, state.neighborhood, root, roles)
  if (!graph.rels.length) return state.api.trouble(elem, `TRAVERSE found no ${roles.join('/')} links from this page.`)
  const missing = graph.nodes.filter(node => node.type == 'UnresolvedLink').length
  state.api.status(
    elem,
    command,
    ` ⇒ ${graph.rels.length} relations, ${graph.nodes.length} nodes, ${missing} unresolved`,
  )
  publish(stuff, [{ name: command, graph }])
}

Object.assign(blocks, {
  EXTRACT: { emit: extract_emit },
  EDGES: { emit: edges_emit },
  WALK: { emit: walk_emit },
  TRAVERSE: { emit: traverse_emit },
})

export { blocks }
