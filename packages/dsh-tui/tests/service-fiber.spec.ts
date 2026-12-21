import { describe, expect, it } from 'vitest'
import { serviceFiberState } from '../src/service-fiber.ts'

describe('session query service ownership', () => {
  it('reads both Cordis layouts without losing pending or terminal states', () => {
    for (const state of [0, 1, 2, 3, 4, 5]) {
      const fiber = { state }
      expect(serviceFiberState({ fiber })).toBe(state)
      expect(serviceFiberState({ ctx: { fiber } })).toBe(state)
    }
  })

  it('keeps a missing or unrecognized owner unavailable', () => {
    expect(serviceFiberState()).toBeUndefined()
    expect(serviceFiberState({})).toBeUndefined()
  })
})
