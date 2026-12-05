// @ts-nocheck — runtime shim; types come from `graphology` package for consumers.
/**
 * Browser-safe graphology entry for the Understand dashboard.
 * ESM build + `events` polyfill via Vite alias.
 */
export {
  default,
  Graph,
  DirectedGraph,
  UndirectedGraph,
  MultiGraph,
  MultiDirectedGraph,
  MultiUndirectedGraph,
  InvalidArgumentsGraphError,
  NotFoundGraphError,
  UsageGraphError,
} from '../../node_modules/graphology/dist/graphology.esm.js'
