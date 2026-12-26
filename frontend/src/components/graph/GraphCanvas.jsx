import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import cytoscape from 'cytoscape'
import { ENTITY_META, REL_SHORT } from '../../lib/format.js'

const LAYOUTS = {
  cose: { name: 'cose', animate: true, padding: 40, nodeRepulsion: 14000, idealEdgeLength: 120, gravity: 0.2, nodeDimensionsIncludeLabels: true },
  breadthfirst: { name: 'breadthfirst', animate: true, padding: 40, directed: false, spacingFactor: 1.4 },
  circle: { name: 'circle', animate: true, padding: 40, spacingFactor: 1.2 },
  concentric: { name: 'concentric', animate: true, padding: 40, concentric: (n) => n.data('degree') || 1, levelWidth: () => 1 },
  grid: { name: 'grid', animate: true, padding: 40, spacingFactor: 1.3 },
}

export const LAYOUT_LABELS = {
  cose: 'Force-directed',
  breadthfirst: 'Hierarchy',
  concentric: 'Concentric',
  circle: 'Circle',
  grid: 'Grid',
}

function baseStyle(showEdgeLabels) {
  return [
    {
      selector: 'node',
      style: {
        label: 'data(name)',
        color: '#e2e8f0',
        'font-size': 11,
        'font-family': 'Inter, system-ui, sans-serif',
        'text-valign': 'bottom',
        'text-margin-y': 5,
        'text-wrap': 'wrap',
        'text-max-width': 110,
        'background-color': 'data(color)',
        width: 'mapData(size, 1, 4, 16, 44)',
        height: 'mapData(size, 1, 4, 16, 44)',
        'border-width': 1.5,
        'border-color': '#0f1b2d',
        'min-zoomed-font-size': 4,
      },
    },
    {
      selector: 'node:selected',
      style: { 'border-width': 3, 'border-color': '#ffffff', 'overlay-opacity': 0 },
    },
    {
      selector: 'node.center',
      style: { 'border-width': 3, 'border-color': '#facc15' },
    },
    {
      selector: 'node.highlight',
      style: { 'border-width': 3, 'border-color': '#60a5fa' },
    },
    { selector: 'node.faded', style: { opacity: 0.18, 'text-opacity': 0.1 } },
    {
      selector: 'edge',
      style: {
        width: 1.4,
        'line-color': '#475569',
        'curve-style': 'bezier',
        'target-arrow-shape': 'triangle',
        'target-arrow-color': '#475569',
        'arrow-scale': 0.7,
        label: 'data(label)',
        'font-size': 7,
        color: '#94a3b8',
        'text-opacity': showEdgeLabels ? 0.9 : 0,
        'text-rotation': 'autorotate',
        'text-background-color': '#0b1220',
        'text-background-opacity': 0.85,
        'text-background-padding': 2,
        'text-events': 'yes',
      },
    },
    { selector: 'edge.highlight', style: { width: 3.5, 'line-color': '#60a5fa', 'target-arrow-color': '#60a5fa', 'text-opacity': 1, color: '#dbeafe', 'font-size': 8, zIndex: 10 } },
    { selector: 'edge.faded', style: { opacity: 0.12 } },
  ]
}

/**
 * Cytoscape.js canvas.
 * props:
 *   data        { nodes: [{id,label,name,degree}], edges: [{id,source,target,type}] }
 *   selectedId  id of the selected node
 *   onSelect    (nodeId | null)
 *   layout      one of the keys in LAYOUTS
 *   hiddenLabels / hiddenRelTypes  arrays used as display filters
 *   highlight   { nodeIds: string[], edgeIds: string[] } to emphasize a path
 *   showEdgeLabels, physics
 */
const GraphCanvas = forwardRef(function GraphCanvas(
  { data, selectedId, onSelect, layout = 'cose', hiddenLabels = [], hiddenRelTypes = [], highlight,
    showEdgeLabels = false, physics = true, className = '' },
  ref,
) {
  const containerRef = useRef(null)
  const cyRef = useRef(null)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect

  // Create the Cytoscape instance once
  useEffect(() => {
    const cy = cytoscape({
      container: containerRef.current,
      style: baseStyle(showEdgeLabels),
      elements: [],
    })
    cyRef.current = cy
    containerRef.current.__cy = cy // test hook: lets automation inspect the graph
    cy.on('tap', 'node', (event) => {
      const node = event.target
      onSelectRef.current?.(node.id())
    })
    cy.on('tap', (event) => {
      if (event.target === cy) onSelectRef.current?.(null)
    })
    return () => {
      cy.destroy()
      cyRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useImperativeHandle(ref, () => ({
    fit: () => cyRef.current?.fit(undefined, 40),
    png: () => cyRef.current?.png({ full: true, scale: 2, bg: '#0b1220' }),
    runLayout: (name) => {
      const cy = cyRef.current
      if (!cy) return
      cy.layout({ ...(LAYOUTS[name] || LAYOUTS.cose), randomize: name !== 'cose' }).run()
    },
    center: (id) => cyRef.current?.getElementById(id).select(),
  }), [])

  // Load data, keeping the positions of nodes that were already on screen
  useEffect(() => {
    const cy = cyRef.current
    if (!cy || !data) return
    const previous = new Map(cy.nodes().map((n) => [n.id(), { ...n.position() }]))
    cy.elements().remove()
    const nodes = data.nodes.map((n) => ({
      group: 'nodes',
      data: {
        id: n.id,
        name: n.name?.length > 28 ? `${n.name.slice(0, 26)}…` : n.name,
        label: n.label,
        color: ENTITY_META[n.label]?.color || '#94a3b8',
        degree: n.degree ?? 1,
        size: Math.min(4, 1 + Math.log2(1 + (n.degree || 1)) / 1.6),
      },
    }))
    const edges = data.edges.map((e) => ({
      group: 'edges',
      data: { id: e.id, source: e.source, target: e.target, type: e.type, label: REL_SHORT[e.type] || e.type },
    }))
    cy.add([...nodes, ...edges])
    cy.nodes().forEach((node) => {
      const position = previous.get(node.id())
      if (position) node.position(position)
      else {
        // place brand-new nodes near a neighbour that already has a position
        const neighbour = node.neighborhood('node').filter((n) => previous.has(n.id())).first()
        const base = neighbour.nonempty() ? neighbour.position() : { x: (Math.random() - 0.5) * 200, y: (Math.random() - 0.5) * 200 }
        node.position({ x: base.x + (Math.random() - 0.5) * 80, y: base.y + (Math.random() - 0.5) * 80 })
      }
    })
    const hasPositions = previous.size > 0
    // With "auto layout" on, the force layout re-runs so new nodes settle next to their neighbours;
    // with it off, existing positions are frozen and only the view is refitted.
    if (physics || !hasPositions) {
      cy.layout({
        ...(LAYOUTS[layout] || LAYOUTS.cose),
        randomize: !hasPositions,
        animate: hasPositions,
        fit: true,
      }).run()
    } else {
      cy.fit(undefined, 40)
    }
  }, [data, layout, physics])

  // Selection
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    cy.nodes().unselect()
    cy.nodes().removeClass('center')
    if (selectedId) {
      const node = cy.getElementById(selectedId)
      node.select()
      node.addClass('center')
      if (node.nonempty() && !node.inside()) cy.animate({ center: { eles: node }, zoom: Math.max(cy.zoom(), 0.8) }, { duration: 300 })
    }
  }, [selectedId, data])

  // Display filters
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    const hiddenLabel = new Set(hiddenLabels)
    const hiddenType = new Set(hiddenRelTypes)
    cy.batch(() => {
      cy.nodes().forEach((n) => n.style('display', hiddenLabel.has(n.data('label')) ? 'none' : 'element'))
      cy.edges().forEach((e) => {
        const hidden = hiddenType.has(e.data('type')) || e.source().style('display') === 'none' || e.target().style('display') === 'none'
        e.style('display', hidden ? 'none' : 'element')
      })
    })
  }, [hiddenLabels, hiddenRelTypes, data])

  // Path highlight
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    const nodes = new Set(highlight?.nodeIds || [])
    const edges = new Set(highlight?.edgeIds || [])
    cy.batch(() => {
      cy.nodes().forEach((n) => {
        n.removeClass('highlight').removeClass('faded')
        if (highlight && !nodes.has(n.id())) n.addClass('faded')
      })
      cy.edges().forEach((e) => {
        e.removeClass('highlight').removeClass('faded')
        if (highlight && !edges.has(e.id())) e.addClass('faded')
      })
    })
  }, [highlight, data])

  // Edge labels toggle and physics toggle
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    cy.edges().style('text-opacity', (edge) => (showEdgeLabels || edge.hasClass('highlight') ? 1 : 0))
  }, [showEdgeLabels, data])

  return <div ref={containerRef} className={`h-full w-full ${className}`} data-testid="graph-canvas" />
})

export default GraphCanvas
export { LAYOUTS }
