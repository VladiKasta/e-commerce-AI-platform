<script setup lang="ts">
// html is exclusively bodyHtml from the existing Nitro renderMarkdown pipeline.
defineProps<{ html: string }>()
</script>
<template><div class="content-markdown" v-html="html" /></template>
<style scoped>
.content-markdown { overflow-wrap: anywhere; line-height: 1.75; }
.content-markdown :deep(p), .content-markdown :deep(ul), .content-markdown :deep(ol), .content-markdown :deep(blockquote), .content-markdown :deep(pre), .content-markdown :deep(table) { margin-block: 1rem; }
.content-markdown :deep(h1), .content-markdown :deep(h2), .content-markdown :deep(h3) { margin-block: 1.5rem 0.75rem; font-weight: 600; }
.content-markdown :deep(h2) { font-size: 1.5rem; }
.content-markdown :deep(h3) { font-size: 1.25rem; }
.content-markdown :deep(ul) { list-style: disc; padding-left: 1.5rem; }
.content-markdown :deep(ol) { list-style: decimal; padding-left: 1.5rem; }
.content-markdown :deep(a) { text-decoration: underline; }
.content-markdown :deep(img) { max-width: 100%; height: auto; }
.content-markdown :deep(pre), .content-markdown :deep(table) { display: block; max-width: 100%; overflow-x: auto; }
.content-markdown :deep(th), .content-markdown :deep(td) { padding: 0.5rem; border: 1px solid #d4d4d4; }
</style>
