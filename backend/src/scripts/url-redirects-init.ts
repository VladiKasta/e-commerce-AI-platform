import type { ExecArgs } from "@medusajs/framework/types"
import { initializeUrlSnapshots } from "../utils/url-redirects"
/** Run once after approved module activation/migration, before accepting URL edits. */
export default async function initialize({ container }: ExecArgs): Promise<void> {
  await initializeUrlSnapshots(container)
}
