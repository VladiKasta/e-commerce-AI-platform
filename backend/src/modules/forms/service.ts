import { MedusaService } from "@medusajs/framework/utils"
import { StoreForm } from "./models/store-form"
import { FormSubmission } from "./models/form-submission"
class FormsModuleService extends MedusaService({ StoreForm, FormSubmission }) {}
export default FormsModuleService
