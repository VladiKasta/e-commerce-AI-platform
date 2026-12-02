import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { FORMS_MODULE, type FormsModuleService } from "../../../modules/forms"
import { publicForm, submissionSchema } from "../../../modules/forms/utils/validation"
import { submitFormWorkflow } from "../../../workflows/forms/submit-form"
async function form(req: MedusaStoreRequest) {
  const row = (await req.scope.resolve<FormsModuleService>(FORMS_MODULE).listStoreForms({ slug: req.params.slug }, { take: 1 }))[0]
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Форма не найдена")
  return row
}
export async function readForm(req: MedusaStoreRequest, res: MedusaResponse) {
  const row = await form(req)
  if (!row.active) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Форма не найдена")
  res.json({ form: publicForm(row) })
}
export async function sendSubmission(req: MedusaStoreRequest, res: MedusaResponse) {
  const input = submissionSchema.safeParse(req.body)
  if (!input.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректный ответ формы")
  const row = await form(req)
  if (!row.active) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Форма не найдена")
  const key = req.get("Idempotency-Key")
  if (!key || !/^[a-zA-Z0-9_-]{16,100}$/.test(key)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Нужен Idempotency-Key (16–100 символов)")
  if (input.data.honeypot) { res.status(202).json({ success: true, message: row.success_message }); return }
  const { result } = await submitFormWorkflow(req.scope).run({ input: { form_id: row.id, key, body: input.data } })
  res.status(202).json(result)
}
