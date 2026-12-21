import { test } from "node:test"
import assert from "node:assert/strict"
import { attributeFields } from "../src/admin/lib/catalog-attributes"

test("numeric filters use a range even for legacy checkbox settings", () => {
  assert.deepEqual(attributeFields("number", "checkbox", true), {
    filterType: "range", chooseFilter: false, unit: true, variantOption: false, options: null,
  })
})

test("boolean and text labels only apply to active filters", () => {
  for (const type of ["boolean", "text"] as const) {
    assert.equal(attributeFields(type, "range", true).options, "labels")
    assert.equal(attributeFields(type, "range", false).options, null)
  }
  assert.equal(attributeFields("boolean", "radio", true).filterType, "boolean")
  assert.equal(attributeFields("text", "range", true).filterType, "checkbox")
})

test("choice values remain editable independently of filtering", () => {
  for (const type of ["select", "multi_select"] as const) {
    const fields = attributeFields(type, "color", false)
    assert.equal(fields.options, "choices")
    assert.equal(fields.chooseFilter, false)
    assert.equal(attributeFields(type, "color", true).filterType, "color")
  }
})
