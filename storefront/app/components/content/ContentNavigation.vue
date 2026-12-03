<script setup lang="ts">
const navigation = await useNavigation('footer')
</script>
<template>
  <nav v-if="navigation.data.value?.navigation?.items.length" aria-label="Информационные страницы" class="border-t border-neutral-200 pt-6">
    <ul class="flex flex-wrap gap-4"><li v-for="item in navigation.data.value.navigation.items" :key="item.url"><NuxtLink :to="item.url" class="underline">{{ item.label }}</NuxtLink>
      <ul v-if="item.children?.length" class="mt-2 space-y-1"><li v-for="child in item.children" :key="child.url"><NuxtLink :to="child.url" class="text-sm underline">{{ child.label }}</NuxtLink></li></ul>
    </li></ul>
  </nav>
</template>
