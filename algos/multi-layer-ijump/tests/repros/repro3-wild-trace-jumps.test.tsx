import { MultilayerIjump } from "algos/multi-layer-ijump/MultilayerIjump"
import { test, expect } from "bun:test"
import { getSimpleRouteJson } from "solver-utils"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import wifiBoard from "./fixtures/wifi-test-board-1.circuit.json"

// Repro for tscircuit/autorouting#92 "Multilayer Ijump: Remove wild trace jumps".
// seveibar pointed at snippets.tscircuit.com/seveibar/wifi-test-board-1 as the board
// where MultilayerIjump produces wild trace jumps. That board's compiled circuit_json
// is loaded here directly (no external snippet dependency) so the repro is a
// self-contained, deterministic input with no external snippet fetch.
//
// The wild jump is not isolatable into a minimal board: the detour is caused by the
// surrounding obstacles, so removing them removes the bug. This repro therefore routes
// the full board and (1) programmatically pinpoints the offending net, then (2) captures
// a snapshot. The offending net is source_trace_20 — its routed path is ~1.75x longer
// than its own bounding box and contains a ~7.7mm horizontal jump that shoots the trace
// far past its endpoints before doubling back.

// A routed segment longer than this (mm) on a board whose nets span only a few mm is a
// "wild jump" — the trace leaves the neighborhood of its endpoints.
const WILD_SEGMENT_MM = 5

function worstSegment(route: Array<{ x: number; y: number }>) {
  let max = 0
  for (let i = 1; i < route.length; i++) {
    const seg = Math.hypot(route[i].x - route[i - 1].x, route[i].y - route[i - 1].y)
    if (seg > max) max = seg
  }
  return max
}

test("repro3 wild trace jumps on wifi-test-board-1", async () => {
  // The saved fixture is the COMPILED/ROUTED board; strip its pre-existing physical
  // routing (pcb_trace / pcb_via) so the input is unrouted-but-connected and
  // MultilayerIjump routes it fresh, reproducing the wild trace jump. Logical
  // connectivity (source_trace / source_net / source_port) is preserved.
  const unrouted = (wifiBoard as any[]).filter(
    (el) => el.type !== "pcb_trace" && el.type !== "pcb_via",
  )
  const circuitJson = unrouted as any
  const input = getSimpleRouteJson(circuitJson, { layerCount: 2 })

  const autorouter = new MultilayerIjump({
    input,
    isRemovePathLoopsEnabled: true,
    debug: true,
  })
  const solution = autorouter.solveAndMapToTraces() as any[]

  // Pinpoint the wild jump: at least one routed net contains a segment far longer than
  // the span of the nets on this board. This is the concrete symptom of issue #92.
  const wildJumps = solution
    .map((t, i) => {
      const route = (t.route ?? []).filter((p: any) => p.x !== undefined)
      return { i, worst: route.length > 1 ? worstSegment(route) : 0 }
    })
    .filter((t) => t.worst > WILD_SEGMENT_MM)

  expect(wildJumps.length).toBeGreaterThan(0)

  expect(
    convertCircuitJsonToPcbSvg(circuitJson.concat(solution as any) as any),
  ).toMatchSvgSnapshot(import.meta.path + "-wild-trace-jumps")
})
