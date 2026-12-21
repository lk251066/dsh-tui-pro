// Test-only provider for the real DSH agent loop. Never packaged with the TUI.
export const name = 'tui-offline-model'
export const inject = ['llm']

export function apply(ctx) {
  const model = { provider: 'tui-test', id: 'local-fixture', name: 'local-fixture', context: { contextWindow: 8192 } }
  ctx.llm.registerAdapter([model.provider], {
    providerInfo: id => ({ id, name: 'Offline test' }),
    providerRetryPolicy: () => undefined,
    listModels: async () => [model],
    resolveModel: async () => model,
    imageRequestPricing: () => undefined,
    async prepareCall() {
      return {
        model,
        async *stream({ messages }) {
          if (!JSON.stringify(messages).includes('amber-713')) throw new Error('missing test prompt')
          yield { type: 'block-start', index: 0, blockType: 'text' }
          yield { type: 'text-delta', index: 0, text: 'offline-' }
          await new Promise(resolve => setTimeout(resolve, 60))
          yield { type: 'text-delta', index: 0, text: 'answer-713' }
          yield { type: 'block-end', index: 0, block: { type: 'text', text: 'offline-answer-713' } }
          yield { type: 'usage', usage: { inputTokens: 31, outputTokens: 5 } }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  })
}
