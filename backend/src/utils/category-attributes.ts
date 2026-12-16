/** Medusa stores the category path from root to self, separated by dots. */
export function categoryPath(category: { id: string; mpath?: string | null }): string[] {
  return category.mpath?.split(".") ?? [category.id]
}

type Binding = { category_id: string; attribute_id: string; position: number }

/** A closer binding overrides the position without duplicating the attribute. */
export function categoryPositions(path: string[], bindings: Binding[]) {
  const positions = new Map<string, number>()
  for (const id of path) {
    for (const binding of bindings) {
      if (binding.category_id === id) {
        positions.set(binding.attribute_id, binding.position)
      }
    }
  }
  return positions
}
