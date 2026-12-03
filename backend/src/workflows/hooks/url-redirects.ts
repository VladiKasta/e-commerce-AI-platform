import { createProductCategoriesWorkflow, updateProductCategoriesWorkflow, createCollectionsWorkflow, updateCollectionsWorkflow } from "@medusajs/medusa/core-flows"
import { syncEntityUrls } from "../../utils/url-redirects"
createProductCategoriesWorkflow.hooks.categoriesCreated(async ({ categories }, { container }) => { await syncEntityUrls(container, "category", categories) })
updateProductCategoriesWorkflow.hooks.categoriesUpdated(async ({ categories }, { container }) => { await syncEntityUrls(container, "category", categories) })
createCollectionsWorkflow.hooks.collectionsCreated(async ({ collections }, { container }) => { await syncEntityUrls(container, "collection", collections) })
updateCollectionsWorkflow.hooks.collectionsUpdated(async ({ collections }, { container }) => { await syncEntityUrls(container, "collection", collections) })
