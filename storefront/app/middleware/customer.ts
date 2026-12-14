export default defineNuxtRouteMiddleware(async to => {
  const auth = useAuth()
  await auth.refresh()
  if (!auth.loggedIn.value) {
    if (auth.error.value && auth.error.value.statusCode !== 401) throw createError({ statusCode: 503, message: 'Не удалось проверить сессию. Попробуйте позже.' })
    return navigateTo({ path: '/login', query: { return: to.fullPath } })
  }
})
