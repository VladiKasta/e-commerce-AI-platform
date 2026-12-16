import { test } from "node:test"
import assert from "node:assert/strict"
import { categoryPath, categoryPositions } from "../src/utils/category-attributes"
import { computeAvailableAttributes, type AttributeDTO } from "../src/admin/lib/catalog-attributes"

const child = { id: "hoodies", mpath: "wear.tops.hoodies" }
const bindings = [
  { category_id: "hoodies", attribute_id: "brand", position: 1 },
  { category_id: "tops", attribute_id: "fabric", position: 2 },
  { category_id: "wear", attribute_id: "brand", position: 9 },
  { category_id: "wear", attribute_id: "size", position: 3 },
  { category_id: "cars", attribute_id: "power", position: 4 },
]
const attributes: AttributeDTO[] = ["brand", "fabric", "size", "power", "other"].map((id, position) => ({
  id, code: id, name: id, position, data_type: "select", filter_type: "checkbox",
  unit: null, filterable: true, searchable: false, option_title: null, options: [],
  categories: bindings.filter(b => b.attribute_id === id).map(b => ({ ...b, id: b.category_id + id })),
}))
const available = (
  categories: Parameters<typeof computeAvailableAttributes>[1],
  assigned: Parameters<typeof computeAvailableAttributes>[2] = new Map()
) =>
  computeAvailableAttributes(attributes, categories, assigned).map(a => a.id)

test("nearest position wins across three levels without siblings", () => {
  assert.deepEqual(Object.fromEntries(categoryPositions(categoryPath(child), bindings)),
    { brand: 1, fabric: 2, size: 3 })
})
test("a leaf without bindings inherits and moving it changes scope", () => {
  assert.deepEqual(available([{ id: "new", mpath: "wear.tops.new" }]), ["brand", "fabric", "size"])
  assert.deepEqual(available([{ id: "new", mpath: "cars.new" }]), ["power"])
})
test("widget merges branches and retains assigned values", () => {
  assert.deepEqual(available([child, { id: "cars" }]), ["brand", "fabric", "size", "power"])
  assert.deepEqual(available([child], new Map([["other", [false]]])), ["brand", "fabric", "size", "other"])
})
test("only an unrestricted branch or no categories opens the dictionary", () => {
  assert.deepEqual(available([child, { id: "empty" }]), attributes.map(a => a.id))
  assert.deepEqual(available([]), attributes.map(a => a.id))
})
