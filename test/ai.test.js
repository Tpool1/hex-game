import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame, RESOURCES, score } from '../src/engine.js'
import { stepBot } from '../src/ai.js'

for (const [setup, seed] of [['quick', 42], ['manual', 167], ['quick', 911], ['manual', 351]]) {
  test(`opponents finish a ${setup} game from seed ${seed}`, () => {
    const state = createGame({ setup, seed })
    let steps = 0
    while (state.phase !== 'finished' && steps < 5000) {
      stepBot(state)
      steps++
    }
    assert.equal(state.phase, 'finished', `Game stalled after ${steps} actions`)
    assert.ok(score(state, state.winner) >= 10)
    for (const r of RESOURCES) {
      const held = state.players.reduce((sum, p) => sum + p.resources[r], 0)
      assert.equal(held + state.bank[r], 19, `${r} supply changed`)
    }
    assert.equal(stepBot(state), null)
  })
}
