interface ServiceOwner {
  readonly fiber?: { readonly state: number }
  readonly ctx?: { readonly fiber: { readonly state: number } }
}

/** Cordis 4.0 exposes the owning fiber directly, while 4.2 exposes its context. */
export function serviceFiberState(implementation?: ServiceOwner): number | undefined {
  return implementation?.ctx?.fiber?.state ?? implementation?.fiber?.state
}
