import { encodeFormFiles } from "#shared/utils/form-files"
import { computed, ref, toValue, watch, type MaybeRefOrGetter } from "vue"
import type { FormSubmissionInput, FormSubmissionResult } from "#shared/types/forms"
import { CommerceError } from "#shared/utils/commerce-error"
import { usePrivateAction, usePrivateCommerce, useIdentityRevision } from "~/utils/private-commerce"
import { useForm } from "./useForm"
export function useFormSubmission(slug: MaybeRefOrGetter<string>) {
  const api = usePrivateCommerce(), action = usePrivateAction("form-submission", { local: true }), identity = useIdentityRevision()
  const form = useForm(slug)
  const data = ref<FormSubmissionResult | null>(null)
  // Payload/key live in this closure only, never Nuxt payload, URL or localStorage.
  let attemptKey: string | undefined
  function reset() { data.value = null; action.error.value = null; attemptKey = undefined }
  watch([() => toValue(slug), identity], reset, { flush: "sync" })
  function submit(input: FormSubmissionInput, idempotencyKey?: string): Promise<FormSubmissionResult> {
    const target = toValue(slug), revision = identity.value
    const submission = { ...input, values: Object.fromEntries(Object.entries(input.values).map(([field, value]) => [field, value && typeof value === "object" && !(typeof File !== "undefined" && value instanceof File) ? { ...value } : value])) }
    attemptKey = idempotencyKey ?? attemptKey ?? crypto.randomUUID()
    const key = attemptKey
    return action.run(async () => {
      if (revision !== identity.value || target !== toValue(slug)) throw new CommerceError("Контекст формы изменился", { statusCode: 409, code: "context_changed" })
      const encoded = await encodeFormFiles(submission, form.data.value?.form)
      if (revision !== identity.value || target !== toValue(slug)) throw new CommerceError("Контекст формы изменился", { statusCode: 409, code: "context_changed" })
      const result = await api.request<FormSubmissionResult>(`forms/${encodeURIComponent(target)}/submissions`, { method: "POST", body: { ...encoded, idempotency_key: key } })
      if (revision !== identity.value || target !== toValue(slug) || key !== attemptKey) throw new CommerceError("Контекст формы изменился", { statusCode: 409, code: "context_changed" })
      data.value = result
      return result
    })
  }
  return { data, pending: computed(() => action.pending.value || form.pending.value), error: action.error, submit, reset, refresh: () => form.refresh() }
}
export type UseFormSubmissionReturn = ReturnType<typeof useFormSubmission>
