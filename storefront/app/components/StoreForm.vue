<script setup lang="ts">
import type { CommerceErrorData } from '#shared/types/commerce'
import type { FormField, FormSubmissionInput, FormSubmissionResult } from '#shared/types/forms'
import { computed, ref, useId, watch } from 'vue'
import { useForm } from '~/composables/useForm'
import { useFormSubmission } from '~/composables/useFormSubmission'
import { privateError, useIdentityRevision } from '~/utils/private-commerce'

const props = withDefaults(defineProps<{ slug: string; submitLabel?: string }>(), {
	submitLabel: 'Отправить',
})

const emit = defineEmits<{
	success: [result: FormSubmissionResult]
	error: [error: CommerceErrorData]
}>()
const definition = useForm(() => props.slug)
const sender = useFormSubmission(() => props.slug)
const identity = useIdentityRevision()
const id = useId()
const values = ref<FormSubmissionInput['values']>({})
const consent = ref(false),
	honeypot = ref('')
const submissionError = ref<CommerceErrorData | null>(null)
const fileErrors = ref<Record<string, string>>({})
const form = computed(() => definition.data.value?.form)
const fields = computed(() => [...(form.value?.fields ?? [])].sort((a, b) => a.order - b.order))
const pending = sender.pending
const result = sender.data
const revision = ref(0)
const inputId = (key: string) => `${id}-${key}`
function scalarValue(key: string): string | number {
	const value = values.value[key]
	return typeof value === 'string' || typeof value === 'number' ? value : ''
}
const ratingScores = (field: FormField) =>
	Array.from(
		{ length: (field.max ?? 5) - (field.min ?? 1) + 1 },
		(_, index) => (field.min ?? 1) + index
	)
function reset() {
	revision.value++
	values.value = {}
	consent.value = false
	honeypot.value = ''
	fileErrors.value = {}
	submissionError.value = null
	sender.reset()
}
watch([() => props.slug, identity], reset, { flush: 'sync' })
function changed() {
	sender.reset()
	submissionError.value = null
}
function setConsent(event: Event) {
	consent.value = (event.target as HTMLInputElement).checked
	changed()
}
function setHoneypot(event: Event) {
	honeypot.value = (event.target as HTMLInputElement).value
}
function setValue(field: FormField, event: Event) {
	const input = event.target as HTMLInputElement
	changed()
	if (field.type === 'checkbox') values.value[field.key] = input.checked
	else if (input.value === '') Reflect.deleteProperty(values.value, field.key)
	else
		values.value[field.key] =
			field.type === 'number' || field.type === 'rating' ? Number(input.value) : input.value
}
function chooseFile(field: FormField, event: Event) {
	const input = event.target as HTMLInputElement
	const file = input.files?.[0]
	changed()
	Reflect.deleteProperty(values.value, field.key)
	Reflect.deleteProperty(fileErrors.value, field.key)
	input.setCustomValidity('')
	if (!file) return
	const limit = field.max_file_size_mb ?? 5
	if (!file.size || file.size > limit * 1024 * 1024) {
		const message = `Выберите непустой файл размером до ${limit} MiB.`
		fileErrors.value[field.key] = message
		input.setCustomValidity(message)
		return
	}
	values.value[field.key] = file
}
async function submit() {
	if (pending.value || result.value || !form.value) return
	const current = revision.value
	submissionError.value = null
	try {
		const receipt = await sender.submit({
			values: { ...values.value },
			consent: consent.value,
			honeypot: honeypot.value,
		})
		if (current !== revision.value) return
		// Release personal values and File references after a successful submission.
		values.value = {}
		consent.value = false
		honeypot.value = ''
		emit('success', receipt)
	} catch (cause) {
		if (current !== revision.value) return
		submissionError.value = privateError(cause)
		emit('error', submissionError.value)
	}
}
</script>

<template>
	<section
		class="store-form"
		:aria-busy="definition.pending.value || pending"
	>
		<p
			v-if="definition.pending.value"
			role="status"
		>
			Загрузка формы…
		</p>
		<div
			v-else-if="definition.error.value"
			role="alert"
		>
			<p>Не удалось загрузить форму.</p>
			<button
				type="button"
				@click="definition.refresh()"
			>
				Повторить загрузку
			</button>
		</div>
		<p
			v-else-if="!form"
			role="status"
		>
			Форма недоступна.
		</p>
		<template v-else>
			<h2 class="store-form__title">{{ form.title }}</h2>
			<p v-if="form.description">{{ form.description }}</p>
			<div
				v-if="result"
				class="store-form__success"
				role="status"
			>
				<p>{{ result.message }}</p>
				<button
					type="button"
					@click="reset"
				>
					Заполнить еще раз
				</button>
			</div>
			<form
				v-else
				:key="`${props.slug}:${revision}`"
				class="store-form__body"
				@submit.prevent="submit"
			>
				<fieldset
					:disabled="pending"
					class="store-form__fields"
				>
					<legend class="store-form__visually-hidden">{{ form.title }}</legend>
					<div
						v-for="field in fields"
						:key="field.key"
						class="store-form__field"
					>
						<fieldset
							v-if="field.type === 'radio'"
							class="store-form__choices"
						>
							<legend>{{ field.label }}{{ field.required ? ' *' : '' }}</legend>
							<label
								v-for="(option, index) in field.options"
								:key="option.value"
								:for="inputId(`${field.key}-${index}`)"
								class="store-form__choice"
							>
								<input
									:id="inputId(`${field.key}-${index}`)"
									type="radio"
									:name="inputId(field.key)"
									:value="option.value"
									:checked="values[field.key] === option.value"
									:required="field.required"
									:aria-describedby="field.hint ? inputId(`${field.key}-hint`) : undefined"
									@change="setValue(field, $event)"
								/>
								{{ option.label }}
							</label>
						</fieldset>
						<label
							v-else-if="field.type === 'checkbox'"
							:for="inputId(field.key)"
							class="store-form__choice"
						>
							<input
								:id="inputId(field.key)"
								:name="field.key"
								type="checkbox"
								:checked="values[field.key] === true"
								:required="field.required"
								:aria-describedby="field.hint ? inputId(`${field.key}-hint`) : undefined"
								@change="setValue(field, $event)"
							/>
							{{ field.label }}{{ field.required ? ' *' : '' }}
						</label>
						<template v-else>
							<label :for="inputId(field.key)">
								{{ field.label }}{{ field.required ? ' *' : '' }}
							</label>
							<textarea
								v-if="field.type === 'textarea'"
								:id="inputId(field.key)"
								:name="field.key"
								:value="scalarValue(field.key)"
								:required="field.required"
								:placeholder="field.placeholder"
								:minlength="field.min_length"
								:maxlength="field.max_length ?? 5000"
								:aria-describedby="field.hint ? inputId(`${field.key}-hint`) : undefined"
								@input="setValue(field, $event)"
							/>
							<select
								v-else-if="field.type === 'select' || field.type === 'rating'"
								:id="inputId(field.key)"
								:name="field.key"
								:value="scalarValue(field.key)"
								:required="field.required"
								:aria-describedby="field.hint ? inputId(`${field.key}-hint`) : undefined"
								@change="setValue(field, $event)"
							>
								<option value="">{{ field.placeholder || 'Выберите значение' }}</option>
								<template v-if="field.type === 'rating'">
									<option
										v-for="score in ratingScores(field)"
										:key="score"
										:value="score"
									>
										{{ score }}
									</option>
								</template>
								<option
									v-for="option in field.options"
									v-else
									:key="option.value"
									:value="option.value"
								>
									{{ option.label }}
								</option>
							</select>
							<template v-else-if="field.type === 'file'">
								<input
									:id="inputId(field.key)"
									:name="field.key"
									type="file"
									:required="field.required"
									:accept="field.accepted_extensions?.map(extension => `.${extension}`).join(',')"
									:aria-invalid="Boolean(fileErrors[field.key])"
									:aria-describedby="
										[
											inputId(`${field.key}-file-info`),
											field.hint ? inputId(`${field.key}-hint`) : '',
											fileErrors[field.key] ? inputId(`${field.key}-error`) : '',
										]
											.filter(Boolean)
											.join(' ')
									"
									@change="chooseFile(field, $event)"
								/>
								<small :id="inputId(`${field.key}-file-info`)">
									Один файл, до {{ field.max_file_size_mb ?? 5 }} MiB. Общий предел: 5 файлов / 20
									MiB.
								</small>
								<p
									v-if="fileErrors[field.key]"
									:id="inputId(`${field.key}-error`)"
									role="alert"
								>
									{{ fileErrors[field.key] }}
								</p>
							</template>
							<input
								v-else
								:id="inputId(field.key)"
								:name="field.key"
								:type="field.type"
								:value="scalarValue(field.key)"
								:required="field.required"
								:placeholder="field.placeholder"
								:min="field.min"
								:max="field.max"
								:step="field.type === 'number' ? 'any' : undefined"
								:minlength="field.min_length"
								:maxlength="field.max_length"
								:aria-describedby="field.hint ? inputId(`${field.key}-hint`) : undefined"
								@input="setValue(field, $event)"
							/>
						</template>
						<small
							v-if="field.hint"
							:id="inputId(`${field.key}-hint`)"
						>
							{{ field.hint }}
						</small>
					</div>
					<label
						v-if="form.consent.required || form.consent.text"
						:for="inputId('consent')"
						class="store-form__choice"
					>
						<input
							:id="inputId('consent')"
							:checked="consent"
							type="checkbox"
							:required="form.consent.required"
							@change="setConsent"
						/>
						{{ form.consent.text }}
					</label>
					<div
						class="store-form__visually-hidden"
						aria-hidden="true"
					>
						<label :for="inputId('website')">Оставьте это поле пустым</label>
						<input
							:id="inputId('website')"
							:value="honeypot"
							type="text"
							name="website"
							tabindex="-1"
							autocomplete="off"
							@input="setHoneypot"
						/>
					</div>
					<button type="submit">{{ pending ? 'Отправка…' : props.submitLabel }}</button>
				</fieldset>
				<p
					v-if="pending"
					role="status"
				>
					Отправляем ответ…
				</p>
				<p
					v-if="submissionError"
					role="alert"
				>
					{{ submissionError.message }}
				</p>
			</form>
		</template>
	</section>
</template>

<style scoped>
.store-form,
.store-form__body,
.store-form__fields,
.store-form__choices {
	display: flex;
	flex-direction: column;
	gap: 1rem;
}
.store-form__field {
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
}
.store-form__fields,
.store-form__choices {
	border: 0;
	padding: 0;
	margin: 0;
	min-width: 0;
}
.store-form__choice {
	display: flex;
	align-items: baseline;
	gap: 0.5rem;
}
.store-form__title {
	margin: 0;
}
.store-form__field > input:not([type='checkbox']):not([type='radio']),
.store-form__field > textarea,
.store-form__field > select {
	width: 100%;
	box-sizing: border-box;
	border: 1px solid currentColor;
	border-radius: 0.25rem;
	padding: 0.5rem;
	background: transparent;
	color: inherit;
}
.store-form button {
	align-self: flex-start;
	border: 1px solid currentColor;
	border-radius: 0.25rem;
	padding: 0.5rem 1rem;
	cursor: pointer;
}
.store-form button:disabled,
.store-form__fields:disabled {
	opacity: 0.65;
}
.store-form__visually-hidden {
	position: absolute;
	width: 1px;
	height: 1px;
	padding: 0;
	margin: -1px;
	overflow: hidden;
	clip-path: inset(50%);
	white-space: nowrap;
}
</style>
